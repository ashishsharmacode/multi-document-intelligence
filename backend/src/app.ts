import { extname } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import express from 'express'
import type { ErrorRequestHandler } from 'express'
import { z } from 'zod'
import { analysisRequest, documentType, maxUploadBytes } from '@workbench/shared'
import type { AnalysisResult } from '@workbench/shared'
import { mockAnswer } from './ai.js'
import type { Answer, Source } from './ai.js'
import { extractText } from './parse.js'

const fileName = z.string().trim().min(1).max(255).regex(/^[^/\\\u0000-\u001f\u007f]+$/u)

export function createApp(
  db: DatabaseSync,
  answer: Answer = mockAnswer,
  mode: AnalysisResult['mode'] = 'mock',
) {
  db.exec(`CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    text TEXT NOT NULL
  )`)

  const insert = db.prepare('INSERT INTO documents (name, type, text) VALUES (?, ?, ?)')
  const list = db.prepare('SELECT id, name, type FROM documents ORDER BY id DESC')
  const find = db.prepare('SELECT id, name, type, text FROM documents WHERE id = ?')
  const app = express()

  app.get('/api/health', (_req, res) => { res.json({ status: 'ok', mode }) })
  app.get('/api/documents', (_req, res) => { res.json(list.all()) })

  app.post('/api/documents', express.raw({ type: 'application/octet-stream', limit: maxUploadBytes }), async (req, res) => {
    const name = fileName.safeParse(req.query.name)
    if (!name.success || !Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ error: 'Provide a filename and a nonempty file.' })
      return
    }

    const type = documentType.safeParse(extname(name.data).slice(1).toLowerCase())
    if (!type.success) {
      res.status(415).json({ error: 'Choose a PDF, TXT, or CSV file.' })
      return
    }

    let text: string
    try {
      text = await extractText(type.data, req.body)
    } catch {
      res.status(422).json({ error: 'Could not read the file. Check its format and encoding.' })
      return
    }
    if (!text) {
      res.status(422).json({ error: 'The file has no extractable text.' })
      return
    }

    const result = insert.run(name.data, type.data, text)
    res.status(201).json({ id: Number(result.lastInsertRowid), name: name.data, type: type.data })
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
      const document = find.get(id) as Source | undefined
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
    if (error.status === 413) {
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
