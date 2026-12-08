import type { DatabaseSync } from 'node:sqlite'
import type { AnalysisResult } from '@workbench/shared'

export class RemovedAnalysisDocumentError extends Error {}

export function createAnalysisRepository(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS analyses (
      id INTEGER PRIMARY KEY,
      instruction TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('mock', 'openai')),
      result TEXT NOT NULL CHECK (json_valid(result)),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS analysis_documents (
      analysis_id INTEGER NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
      document_id INTEGER NOT NULL REFERENCES documents(id),
      PRIMARY KEY (analysis_id, document_id)
    );
  `)
  const removeReports = db.prepare('DELETE FROM analyses WHERE id IN (SELECT analysis_id FROM analysis_documents WHERE document_id = ?)')
  db.exec('CREATE INDEX IF NOT EXISTS analysis_documents_by_document ON analysis_documents(document_id)')
  const activeDocument = db.prepare('SELECT 1 FROM documents WHERE id = ? AND removed_at IS NULL')
  const insert = db.prepare('INSERT INTO analyses (instruction, mode, result) VALUES (?, ?, ?)')
  const insertDocument = db.prepare('INSERT INTO analysis_documents (analysis_id, document_id) VALUES (?, ?)')
  const find = db.prepare('SELECT result FROM analyses WHERE id = ?')
  return {
    save(instruction: string, documentIds: number[], result: Omit<AnalysisResult, 'id'>): AnalysisResult {
      db.exec('BEGIN')
      try {
        if (documentIds.some(id => !activeDocument.get(id))) throw new RemovedAnalysisDocumentError()
        const id = Number(insert.run(instruction, result.mode, JSON.stringify(result)).lastInsertRowid)
        for (const documentId of documentIds) insertDocument.run(id, documentId)
        db.exec('COMMIT')
        return { id, ...result }
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    removeForDocument: (documentId: number) => { removeReports.run(documentId) },
    find(id: number): AnalysisResult | undefined {
      const row = find.get(id)
      return row ? { ...JSON.parse(String(row.result)) as Omit<AnalysisResult, 'id'>, id } : undefined
    },
  }
}
