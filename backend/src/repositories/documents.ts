import type { DatabaseSync } from 'node:sqlite'
import { documentMimeTypes } from '@workbench/shared'
import type { DocumentChunk, DocumentSummary, DocumentType } from '@workbench/shared'
import type { AnalysisChunk } from '../ai-providers/provider.js'

const summaryColumns = `
  id, name, type, mime_type AS mimeType, size_bytes AS sizeBytes,
  (SELECT COUNT(*) FROM document_chunks WHERE document_id = documents.id) AS chunkCount
`

export function createDocumentRepository(db: DatabaseSync) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA secure_delete = ON;
    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, text TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS document_chunks (
      document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
      content TEXT NOT NULL,
      reference_kind TEXT NOT NULL CHECK (reference_kind IN ('page', 'row', 'line')),
      reference_number INTEGER NOT NULL CHECK (reference_number > 0),
      PRIMARY KEY (document_id, chunk_index)
    );
  `)
  const columns = db.prepare('PRAGMA table_info(documents)').all().map(column => column.name)
  if (!columns.includes('mime_type')) {
    db.exec(`ALTER TABLE documents ADD COLUMN mime_type TEXT NOT NULL DEFAULT 'application/octet-stream'`)
    const update = db.prepare('UPDATE documents SET mime_type = ? WHERE type = ?')
    for (const [type, mime] of Object.entries(documentMimeTypes)) update.run(mime, type)
  }
  if (!columns.includes('size_bytes')) db.exec('ALTER TABLE documents ADD COLUMN size_bytes INTEGER')

  if (!columns.includes('removed_at')) db.exec('ALTER TABLE documents ADD COLUMN removed_at TEXT')

  const remove = db.prepare(`UPDATE documents SET removed_at = CURRENT_TIMESTAMP,
    name = '', text = '', mime_type = 'application/octet-stream', size_bytes = NULL
    WHERE id = ? AND removed_at IS NULL`)
  const removeChunks = db.prepare('DELETE FROM document_chunks WHERE document_id = ?')
  const insert = db.prepare("INSERT INTO documents (name, type, text, mime_type, size_bytes) VALUES (?, ?, '', ?, ?)")
  const insertChunk = db.prepare(`
    INSERT INTO document_chunks (document_id, chunk_index, content, reference_kind, reference_number)
    VALUES (?, ?, ?, ?, ?)
  `)
  const list = db.prepare(`SELECT ${summaryColumns} FROM documents WHERE removed_at IS NULL ORDER BY id DESC`)
  const find = db.prepare(`SELECT ${summaryColumns}, text FROM documents WHERE id = ? AND removed_at IS NULL`)
  const readChunks = db.prepare('SELECT chunk_index, content, reference_kind, reference_number FROM document_chunks WHERE document_id = ? ORDER BY chunk_index')

  return {
    list: () => list.all() as unknown as DocumentSummary[],
    remove(id: number, removeReports: (documentId: number) => void): boolean {
      db.exec('BEGIN')
      try {
        const { changes } = remove.run(id)
        if (changes) {
          removeChunks.run(id)
          removeReports(id)
        }
        db.exec('COMMIT')
        return Boolean(changes)
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    findForAnalysis(id: number) {
      const row = find.get(id) as unknown as (DocumentSummary & { text: string }) | undefined
      if (!row) return undefined
      const chunks = readChunks.all(id).map(chunk => ({
        id: `${id}:${chunk.chunk_index}`,
        content: String(chunk.content),
        reference: {
          kind: chunk.reference_kind as DocumentChunk['reference']['kind'],
          number: Number(chunk.reference_number),
        },
      })) as AnalysisChunk[]
      if (row.text && !chunks.length) {
        // The first schema stored a single extracted-text value per document.
        for (let index = 0; index < row.text.length; index += 1_800) {
          chunks.push({ id: `${id}:legacy:${index / 1_800}`, content: row.text.slice(index, index + 1_800), reference: null })
        }
      }
      return { id, filename: row.name, chunks, legacy: Boolean(row.text && !row.chunkCount) }
    },
    save(name: string, type: DocumentType, sizeBytes: number, chunks: DocumentChunk[]): DocumentSummary {
      const mimeType = documentMimeTypes[type]
      db.exec('BEGIN')
      try {
        const id = Number(insert.run(name, type, mimeType, sizeBytes).lastInsertRowid)
        for (const [index, chunk] of chunks.entries()) {
          insertChunk.run(id, index, chunk.content, chunk.reference.kind, chunk.reference.number)
        }
        db.exec('COMMIT')
        return { id, name, type, mimeType, sizeBytes, chunkCount: chunks.length }
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  }
}

export type DocumentRepository = ReturnType<typeof createDocumentRepository>
