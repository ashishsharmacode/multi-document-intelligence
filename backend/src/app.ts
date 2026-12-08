import type { DatabaseSync } from 'node:sqlite'
import express from 'express'
import helmet from 'helmet'
import type { ErrorRequestHandler } from 'express'
import { analysisRequest, legacyAnalysisRequest, maxUploadBytes } from '@workbench/shared'
import { mockProvider } from './ai-providers/mock.js'
import type { AiProvider } from './ai-providers/provider.js'
import { createAnalysisRepository, RemovedAnalysisDocumentError } from './repositories/analyses.js'
import { AnalysisProviderError, analyzeDocuments } from './services/analysis.js'
import { ProcessingError } from './document-processors/processor.js'
import { apiRateLimit, localOrigins, logInternalError, restrictOrigins } from './middleware/api-security.js'
import { uploadDocuments } from './middleware/document-upload.js'
import { createDocumentRepository } from './repositories/documents.js'
import { processDocument, sanitizeFilename, UploadError } from './services/documents.js'

export function createApp(
  db: DatabaseSync, provider: AiProvider = mockProvider,
  { origins = localOrigins, requestLimit = 120, analysisLimit = 12 } = {},
) {
  const repository = createDocumentRepository(db)
  const analyses = createAnalysisRepository(db)
  const app = express()
  app.disable('x-powered-by')
  app.use(helmet({ strictTransportSecurity: false }))
  app.use('/api', restrictOrigins(origins), apiRateLimit(requestLimit))
  const limitAnalyses = apiRateLimit(analysisLimit)
  const activeAnalyses = new Set<string>()

  app.get('/api/health', (_req, res) => { res.json({ status: 'ok', mode: provider.mode }) })
  app.get('/api/documents', (_req, res) => { res.json(repository.list()) })
  app.post('/api/documents/upload', uploadDocuments(repository))

  app.delete('/api/documents/:id', (req, res) => {
    const id = Number(req.params.id)
    if (!/^[1-9]\d*$/.test(req.params.id) || !Number.isSafeInteger(id)) {
      res.status(400).json({ error: 'Use a valid document ID.' })
      return
    }
    if (!repository.remove(id, analyses.removeForDocument)) {
      res.status(404).json({ error: 'Document was not found.' })
      return
    }
    res.sendStatus(204)
  })

  app.post('/api/documents', express.raw({ type: 'application/octet-stream', limit: maxUploadBytes, inflate: false }), async (req, res) => {
    if (typeof req.query.name !== 'string' || !Buffer.isBuffer(req.body)) {
      throw new UploadError('Provide a filename and a file.', 400)
    }
    const bytes: Buffer = req.body
    const { document } = await processDocument(
      repository, sanitizeFilename(req.query.name), 'application/octet-stream', bytes.length, async () => bytes,
    )
    res.status(201).json(document)
  })

  app.post(['/api/analysis', '/api/analyses'], limitAnalyses, express.json({ limit: '16kb', inflate: false }), async (req, res) => {
    const legacy = req.path === '/api/analysis'
    const parsed = (legacy ? legacyAnalysisRequest : analysisRequest).safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'Select 1–10 documents and enter an analysis instruction of up to 1,000 characters.' })
      return
    }

    const { documentIds, instruction } = parsed.data
    const ids = [...new Set(documentIds)]
    const key = JSON.stringify([[...ids].sort((left, right) => left - right), instruction])
    if (activeAnalyses.has(key)) {
      res.status(409).json({ error: 'This analysis is already running.' })
      return
    }
    activeAnalyses.add(key)
    try {
      const documents = []
      for (const id of ids) {
        const document = repository.findForAnalysis(id)
        if (!document) {
          res.status(404).json({ error: `Document ${id} was not found.` })
          return
        }
        documents.push(document)
      }

      const result = await analyzeDocuments(provider, instruction, documents)
      const saved = analyses.save(instruction, ids, result)
      if (legacy) {
        const answer = saved.documentSummaries.map(document =>
          `[${document.documentId}] ${document.filename}\n${document.summary.text}`,
        ).join('\n\n')
        res.json({ ...saved, answer })
        return
      }
      res.status(201).json(saved)
    } finally {
      activeAnalyses.delete(key)
    }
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

  app.use('/api', (_req, res) => { res.status(404).json({ error: 'API endpoint was not found.' }) })

  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error)
    if (error instanceof AnalysisProviderError) {
      res.status(error.status).json({ error: error.message })
    } else if (error instanceof RemovedAnalysisDocumentError) {
      res.status(409).json({ error: 'A selected document was removed while analysis was running. Select your documents and try again.' })
    } else if (error instanceof ProcessingError) {
      res.status(error instanceof UploadError ? error.status : 422).json({ error: error.message })
    } else if (error.status === 413) {
      res.status(413).json({ error: 'Request exceeds the size limit.' })
    } else if (error.status === 415) {
      res.status(415).json({ error: 'Unsupported request format or encoding.' })
    } else if (typeof error.errcode === 'number' && [5, 6].includes(error.errcode & 255)) {
      res.status(503).json({ error: 'The database is busy. Try again shortly.' })
    } else if (error.status === 400) {
      res.status(400).json({ error: 'Malformed request.' })
    } else {
      logInternalError(error)
      res.status(500).json({ error: 'An unexpected server error occurred.' })
    }
  }
  app.use(handleError)

  return app
}
