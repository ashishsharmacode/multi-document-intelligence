import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { maxUploadBytes } from '@workbench/shared'
import { createApp } from './app.js'

let database: DatabaseSync
let app: ReturnType<typeof createApp>

beforeEach(() => {
  database = new DatabaseSync(':memory:')
  app = createApp(database)
})

afterEach(() => database.close())

function upload(name: string, body: Buffer) {
  return request(app).post('/api/documents').query({ name })
    .set('Content-Type', 'application/octet-stream').send(body)
}

describe('document analysis API', () => {
  it('uploads and analyzes PDF, TXT and CSV using repeatable mock results', async () => {
    const names = ['project-brief.txt', 'milestones.csv', 'review.pdf']
    const batch = request(app).post('/api/documents/upload')
    for (const name of names) {
      const sample = await readFile(new URL(`../../sample-documents/${name}`, import.meta.url))
      batch.attach('files', sample, name)
    }
    const response = await batch.expect(200)
    expect(response.body.results.map((result: { status: string }) => result.status)).toEqual(
      ['processed', 'processed', 'processed'],
    )
    const documents = response.body.results.map((result: { document: { id: number } }) => result.document)
    const references = database.prepare(`
      SELECT DISTINCT reference_kind, reference_number
      FROM document_chunks ORDER BY reference_kind, reference_number
    `).all()
    expect(references).toEqual([
      ...[1, 2, 3].map(number => ({ reference_kind: 'line', reference_number: number })),
      { reference_kind: 'page', reference_number: 1 },
      ...[1, 2, 3].map(number => ({ reference_kind: 'row', reference_number: number })),
    ])
    const list = await request(app).get('/api/documents').expect(200)
    expect(list.body).toEqual([...documents].reverse())

    const query = { documentIds: documents.map((document: { id: number }) => document.id), instruction: 'When is the review milestone?' }
    const first = await request(app).post('/api/analyses').send(query).expect(201)
    const second = await request(app).post('/api/analyses').send(query).expect(201)
    expect(second.body).toEqual({ ...first.body, id: second.body.id })
    expect(first.body.id).not.toBe(second.body.id)
    expect(first.body).toMatchObject({ mode: 'mock', documentSummaries: [
      { summary: { text: 'The pilot milestone is scheduled for February 9.' } },
      { summary: { text: '["Review","February 16","Noah"]' } },
      { summary: { text: 'The review milestone is February 16.' } },
    ] })
    expect(first.body.sources).toEqual(expect.arrayContaining([
      expect.objectContaining({ filename: 'review.pdf', reference: { kind: 'page', number: 1 } }),
      expect.objectContaining({ filename: 'milestones.csv', reference: { kind: 'row', number: 3 } }),
    ]))
    await request(createApp(database)).get(`/api/analyses/${first.body.id}`).expect(200, first.body)
    expect(database.prepare('SELECT count(*) AS links FROM analysis_documents').get()?.links).toBe(6)
  })

  it('rejects unsupported, corrupt, and oversized files without storing them', async () => {
    await upload('test.exe', Buffer.from('unsupported')).expect(415)
    await upload('test.pdf', Buffer.from('invalid PDF')).expect(422)
    await upload('test.txt', Buffer.alloc(maxUploadBytes + 1)).expect(413)
    await request(app).get('/api/documents').expect(200, [])
  })

  it('reports failures independently and stores only successful files', async () => {
    const sample = await readFile(new URL('../../sample-documents/review.pdf', import.meta.url))
    const scanned = Buffer.from(sample)
    const streamStart = scanned.indexOf('stream\n') + 'stream\n'.length
    scanned.fill(0x20, streamStart, scanned.indexOf('\nendstream', streamStart))
    const response = await request(app).post('/api/documents/upload')
      .attach('files', Buffer.alloc(maxUploadBytes + 1), 'oversized.txt')
      .attach('files', Buffer.from('ok'), { filename: 'mismatch.txt', contentType: 'application/pdf' })
      .attach('files', Buffer.from('abc'), 'unsupported.exe')
      .attach('files', Buffer.from('%PDF-1.4'), 'corrupt.pdf')
      .attach('files', scanned, 'scanned.pdf')
      .attach('files', Buffer.from('a,b\n"invalid'), 'broken.csv')
      .attach('files', Buffer.from([0xff]), 'binary.txt')
      .attach('files', Buffer.alloc(0), 'empty.txt')
      .attach('files', Buffer.from('a,b\n"within\nfield",valid'), 'valid.csv')
      .attach('files', sample, 'disguised.txt')
      .expect(200)

    expect(response.body.results).toMatchObject([
      { name: 'oversized.txt', status: 'failed', error: expect.stringContaining('10 MiB') },
      { name: 'mismatch.txt', status: 'failed', error: expect.stringContaining('MIME type') },
      { name: 'unsupported.exe', status: 'failed', error: expect.stringContaining('extension') },
      { name: 'corrupt.pdf', status: 'failed', error: expect.stringContaining('corrupt') },
      { name: 'scanned.pdf', status: 'failed', error: expect.stringContaining('OCR') },
      { name: 'broken.csv', status: 'failed', error: expect.stringContaining('Invalid CSV') },
      { name: 'binary.txt', status: 'failed', error: expect.stringContaining('UTF-8') },
      { name: 'empty.txt', status: 'failed', error: expect.stringContaining('empty') },
      { name: 'valid.csv', status: 'processed', document: { mimeType: 'text/csv', chunkCount: 2 } },
      { name: 'disguised.txt', status: 'failed', error: expect.stringContaining('contains PDF data') },
    ])
    await request(app).get('/api/documents').expect(200, [response.body.results[8].document])
  })

  it('splits long lines without losing content and explicitly rejects extraction limits', async () => {
    const line = 'a'.repeat(1799) + '🌱' + 'b'.repeat(1000)
    const response = await request(app).post('/api/documents/upload')
      .attach('files', Buffer.from(`first\r\n\r\n${line}`), 'long.txt')
      .attach('files', Buffer.from('a'.repeat(500_001)), 'too-long.txt')
      .attach('files', Buffer.from('a\n'.repeat(2001)), 'too-many-chunks.txt')
      .expect(200)

    expect(response.body.results).toMatchObject([
      { status: 'processed', document: { chunkCount: 3 } },
      { status: 'failed', error: expect.stringContaining('500,000-character') },
      { status: 'failed', error: expect.stringContaining('2,000-chunk') },
    ])
    const chunks = database.prepare(`
      SELECT content FROM document_chunks WHERE reference_number = 3 ORDER BY chunk_index
    `).all()
    expect(chunks.map(chunk => chunk.content)).toEqual([line.slice(0, 1799), line.slice(1799)])
  })

  it('rejects batches of more than ten files before processing any', async () => {
    const batch = request(app).post('/api/documents/upload')
    for (let i = 0; i < 11; i++) batch.attach('files', Buffer.from('text'), `${i}.txt`)
    await batch.expect(413)
    await request(app).get('/api/documents').expect(200, [])
  })

  it('preserves analysis of documents from the original database schema', async () => {
    const legacy = new DatabaseSync(':memory:')
    try {
      legacy.exec(`
        CREATE TABLE documents (id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, text TEXT NOT NULL);
        INSERT INTO documents VALUES (1, 'existing.txt', 'txt', 'The existing text.');
      `)
      const original = request(createApp(legacy))
      const list = await original.get('/api/documents').expect(200)
      expect(list.body[0]).toMatchObject({ mimeType: 'text/plain', sizeBytes: null, chunkCount: 0 })
      const response = await original.post('/api/analysis')
        .send({ documentIds: [1], question: 'What text exists?' }).expect(200)
      expect(response.body.answer).toContain('The existing text.')
    } finally {
      legacy.close()
    }
  })

  it('removes a document, its chunks and reports that used it', async () => {
    const uploaded = await upload('document.txt', Buffer.from('Owner: Casey')).expect(201)
    const id: number = uploaded.body.id
    const analysis = await request(app).post('/api/analyses')
      .send({ documentIds: [id], instruction: 'Extract the owner.' }).expect(201)

    await request(app).delete('/api/documents/invalid').expect(400)
    await request(app).delete(`/api/documents/${id}`).expect(204)
    await request(app).delete(`/api/documents/${id}`).expect(404)
    await request(app).get('/api/documents').expect(200, [])
    await request(app).post('/api/analyses')
      .send({ documentIds: [id], instruction: 'Extract the owner.' }).expect(404)
    expect(database.prepare('SELECT count(*) AS chunks FROM document_chunks WHERE document_id = ?').get(id)?.chunks).toBe(0)
    await request(app).get(`/api/analyses/${analysis.body.id}`).expect(404)
    expect(database.prepare('SELECT count(*) AS links FROM analysis_documents WHERE analysis_id = ?').get(analysis.body.id)?.links).toBe(0)
    const next = await upload('replacement.txt', Buffer.from('Owner: Jordan')).expect(201)
    expect(next.body.id).not.toBe(id)
  })

  it('distinguishes invalid questions from missing documents', async () => {
    await request(app).post('/api/analysis').send({ documentIds: [], question: '' }).expect(400)
    await request(app).post('/api/analysis').send({ documentIds: [2], question: 'What changed?' }).expect(404)
  })
})
