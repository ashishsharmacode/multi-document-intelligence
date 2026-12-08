import type { DatabaseSync } from 'node:sqlite'
import express from 'express'
import type { ErrorRequestHandler } from 'express'
import { analysisRequest, maxUploadBytes } from '@workbench/shared'
import type { AnalysisResult } from '@workbench/shared'
import { mockAnswer } from './ai.js'
import type { Answer, Source } from './ai.js'
import { ProcessingError } from './document-processors/processor.js'
import { uploadDocuments } from './middleware/document-upload.js'
import { createDocumentRepository } from './repositories/documents.js'
import { processDocument, sanitizeFilename, UploadError } from './services/documents.js'

export function createApp(
  db: DatabaseSync,
  answer: Answer = mockAnswer,
  mode: AnalysisResult['mode'] = 'mock',
) {
  const repository = createDocumentRepository(db)
  const app = express()

  app.get('/api/health', (_req, res) => { res.json({ status: 'ok', mode }) })
  app.get('/api/documents', (_req, res) => { res.json(repository.list()) })
  app.post('/api/documents/upload', uploadDocuments(repository))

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

  app.post('/api/analysis', express.json({ limit: '16kb' }), async (req, res) => {
    const parsed = analysisRequest.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'Select 1–10 documents and enter a question of up to 1,000 characters.' })
      return
    }

    const { documentIds, question } = parsed.data
    const documents: Source[] = []
    for (const id of new Set(documentIds)) {
      const document = repository.findSource(id)
      if (!document) {
        res.status(404).json({ error: `Document ${id} was not found.` })
        return
      }
      documents.push(document)
    }

    try {
      const result: AnalysisResult = { answer: await answer(question, documents), mode }
      res.json(result)
    } catch {
      res.status(502).json({ error: 'The AI provider could not answer. Try again.' })
    }
  })

  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error)
    if (error instanceof ProcessingError) {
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
