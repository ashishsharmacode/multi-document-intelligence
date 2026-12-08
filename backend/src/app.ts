import type { DatabaseSync } from 'node:sqlite'
import express from 'express'
import type { ErrorRequestHandler } from 'express'
import { analysisRequest, legacyAnalysisRequest, maxUploadBytes } from '@workbench/shared'
import { mockProvider } from './ai-providers/mock.js'
import type { AiProvider } from './ai-providers/provider.js'
import { createAnalysisRepository } from './repositories/analyses.js'
import { AnalysisProviderError, analyzeDocuments } from './services/analysis.js'
import { ProcessingError } from './document-processors/processor.js'
import { uploadDocuments } from './middleware/document-upload.js'
import { createDocumentRepository } from './repositories/documents.js'
import { processDocument, sanitizeFilename, UploadError } from './services/documents.js'

export function createApp(db: DatabaseSync, provider: AiProvider = mockProvider) {
  const repository = createDocumentRepository(db)
  const analyses = createAnalysisRepository(db)
  const app = express()

  app.get('/api/health', (_req, res) => { res.json({ status: 'ok', mode: provider.mode }) })
  app.get('/api/documents', (_req, res) => { res.json(repository.list()) })
  app.post('/api/documents/upload', uploadDocuments(repository))

  app.delete('/api/documents/:id', (req, res) => {
    const id = Number(req.params.id)
    if (!/^[1-9]\d*$/.test(req.params.id) || !Number.isSafeInteger(id)) {
      res.status(400).json({ error: 'Use a valid document ID.' })
      return
    }
    if (!repository.remove(id)) {
      res.status(404).json({ error: 'Document was not found.' })
      return
    }
    res.sendStatus(204)
  })

  app.post('/api/documents', express.raw({ type: 'application/octet-stream', limit: maxUploadBytes }), async (req, res) => {
    if (typeof req.query.name !== 'string' || !Buffer.isBuffer(req.body)) {
      throw new UploadError('Provide a filename and a file.', 400)
    }
    const bytes: Buffer = req.body
    const { document } = await processDocument(
      repository, sanitizeFilename(req.query.name), 'application/octet-stream', bytes.length, async () => bytes,
    )
    res.status(201).json(document)
  })

  app.post(['/api/analysis', '/api/analyses'], express.json({ limit: '16kb' }), async (req, res) => {
    const legacy = req.path === '/api/analysis'
    const parsed = (legacy ? legacyAnalysisRequest : analysisRequest).safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'Select 1–10 documents and enter an analysis instruction of up to 1,000 characters.' })
      return
    }

    const { documentIds, instruction } = parsed.data
    const documents = []
    for (const id of new Set(documentIds)) {
      const document = repository.findForAnalysis(id)
      if (!document) {
        res.status(404).json({ error: `Document ${id} was not found.` })
        return
      }
      documents.push(document)
    }

    const result = await analyzeDocuments(provider, instruction, documents)
    const saved = analyses.save(instruction, documents.map(document => document.id), result)
    if (legacy) {
      const answer = saved.documentSummaries.map(document =>
        `[${document.documentId}] ${document.filename}\n${document.summary.text}`,
      ).join('\n\n')
      res.json({ ...saved, answer })
      return
    }
    res.status(201).json(saved)
  })

  app.get('/api/analyses/:id', (req, res) => {
    const id = Number(req.params.id)
    if (!/^[1-9]\d*$/.test(req.params.id) || !Number.isSafeInteger(id)) {
      res.status(400).json({ error: 'Use a valid analysis ID.' })
      return
    }
    const result = analyses.find(id)
    if (!result) {
      res.status(404).json({ error: 'Analysis was not found.' })
      return
    }
    res.json(result)
  })

  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error)
    if (error instanceof AnalysisProviderError) {
      res.status(error.status).json({ error: error.message })
    } else if (error instanceof ProcessingError) {
      res.status(error instanceof UploadError ? error.status : 422).json({ error: error.message })
    } else if (error.status === 413) {
      res.status(413).json({ error: 'Request exceeds the size limit.' })
    } else if (error.status === 400) {
      res.status(400).json({ error: 'Malformed request.' })
    } else {
      console.error(error)
      res.status(500).json({ error: 'An unexpected server error occurred.' })
    }
  }
  app.use(handleError)

  return app
}
