import { DatabaseSync } from 'node:sqlite'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { mockProvider } from '../ai-providers/mock.js'
import { createApp } from '../app.js'

describe('API integration safeguards', () => {
  it('uses Helmet headers and allows only configured browser origins', async () => {
    const db = new DatabaseSync(':memory:')
    try {
      const origin = 'http://localhost:5173'
      const app = request(createApp(db))
      const health = await app.get('/api/health').set('Origin', origin).expect(200, { status: 'ok', mode: 'mock' })
      expect(health.headers['access-control-allow-origin']).toBe(origin)
      expect(health.headers['x-content-type-options']).toBe('nosniff')
      expect(health.headers['x-powered-by']).toBeUndefined()
      expect(health.headers['cache-control']).toBe('no-store')
      await app.options('/api/analyses').set('Origin', origin)
        .set('Access-Control-Request-Method', 'POST').set('Access-Control-Request-Headers', 'content-type')
        .expect('Access-Control-Allow-Origin', origin).expect(204)
      await app.options('/api/documents').set('Origin', origin).set('Access-Control-Request-Method', 'PUT').expect(403)
      await app.get('/api/documents').set('Origin', 'https://untrusted.example').expect(403)
      await app.get('/api/documents').set('Host', 'untrusted.example').expect(403)
      await app.get('/api/documents').set('Sec-Fetch-Site', 'cross-site').expect(403)
      await app.get('/api/health').expect(200)
      await app.get('/api/unknown').expect(404, { error: 'API endpoint was not found.' })
    } finally {
      db.close()
    }
  })

  it('returns a JSON error and retry interval when a client exceeds a limit', async () => {
    const db = new DatabaseSync(':memory:')
    try {
      const app = request(createApp(db, mockProvider, { requestLimit: 3, analysisLimit: 1 }))
      await app.post('/api/analyses').send({}).expect(400)
      const analysis = await app.post('/api/analysis').send({}).expect(429)
      expect(Number(analysis.headers['retry-after'])).toBeGreaterThan(0)
      expect(analysis.body.error).toContain('Too many requests')
      await app.get('/api/documents').expect(200)
      await app.get('/api/health').expect(429)
    } finally {
      db.close()
    }
  })

  it('rejects an equivalent concurrent analysis and prevents a removed source from being saved later', async () => {
    const db = new DatabaseSync(':memory:')
    let release = () => {}
    let signalStarted = () => {}
    const pending = new Promise<void>(resolve => { release = resolve })
    const started = new Promise<void>(resolve => { signalStarted = resolve })
    try {
      const app = request(createApp(db, {
        ...mockProvider,
        async extract(...args) {
          signalStarted()
          await pending
          return mockProvider.extract(...args)
        },
      }))
      const uploaded = await app.post('/api/documents/upload')
        .attach('files', Buffer.from('Fee: $100'), 'a.txt')
        .attach('files', Buffer.from('Fee: $200'), 'b.txt').expect(200)
      const ids: number[] = uploaded.body.results.map((item: { document: { id: number } }) => item.document.id)
      const original = app.post('/api/analyses').send({ documentIds: ids, instruction: 'Compare fees.' })
        .then(response => response)
      try {
        await started
        await app.post('/api/analysis').send({ documentIds: [...ids].reverse(), question: ' Compare fees. ' })
          .expect(409, { error: 'This analysis is already running.' })
        await app.delete(`/api/documents/${ids[0]}`).expect(204)
      } finally {
        release()
        const result = await original
        expect(result.status).toBe(409)
        expect(result.body.error).toContain('was removed')
      }
      await app.get('/api/analyses/1').expect(404)
    } finally {
      release()
      db.close()
    }
  })
})
