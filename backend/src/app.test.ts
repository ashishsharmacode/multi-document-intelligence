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
    const documents = []
    for (const name of names) {
      const sample = await readFile(new URL(`../../sample-documents/${name}`, import.meta.url))
      const response = await upload(name, sample).expect(201)
      documents.push(response.body)
    }
    const list = await request(app).get('/api/documents').expect(200)
    expect(list.body).toEqual([...documents].reverse())

    const query = { documentIds: documents.map(document => document.id), question: 'When is the review milestone?' }
    const first = await request(app).post('/api/analysis').send(query).expect(200)
    const second = await request(app).post('/api/analysis').send(query).expect(200)
    expect(first.body).toEqual(second.body)
    expect(first.body).toMatchObject({ mode: 'mock' })
    expect(first.body.answer).toContain('The pilot milestone is scheduled for February 9.')
    expect(first.body.answer).toContain('["Review","February 16","Noah"]')
    expect(first.body.answer).toContain('The review milestone is February 16.')
  })

  it('rejects unsupported, corrupt, and oversized files without storing them', async () => {
    await upload('test.exe', Buffer.from('unsupported')).expect(415)
    await upload('test.pdf', Buffer.from('invalid PDF')).expect(422)
    await upload('test.txt', Buffer.alloc(maxUploadBytes + 1)).expect(413)
    await request(app).get('/api/documents').expect(200, [])
  })

  it('distinguishes invalid questions from missing documents', async () => {
    await request(app).post('/api/analysis').send({ documentIds: [], question: '' }).expect(400)
    await request(app).post('/api/analysis').send({ documentIds: [2], question: 'What changed?' }).expect(404)
  })
})
