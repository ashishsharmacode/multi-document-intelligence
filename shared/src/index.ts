import { z } from 'zod'

export const documentType = z.enum(['pdf', 'txt', 'csv'])
export type DocumentType = z.infer<typeof documentType>

export const maxUploadBytes = 10 * 1024 * 1024
export const maxUploadFiles = 10
export const maxSelectedDocuments = 10

export interface DocumentSummary {
  id: number
  name: string
  type: DocumentType
  mimeType: string
  sizeBytes: number | null
  chunkCount: number
}

export type SourceReference =
  | { kind: 'page' | 'row'; number: number }
  | { kind: 'line'; number: number }

export interface DocumentChunk {
  content: string
  reference: SourceReference
}

export type UploadResult =
  | { name: string; status: 'processed'; document: DocumentSummary; warnings: string[] }
  | { name: string; status: 'failed'; error: string }

export interface UploadResponse {
  results: UploadResult[]
}

export const analysisRequest = z.object({
  documentIds: z.array(z.number().int().positive().max(Number.MAX_SAFE_INTEGER))
    .min(1).max(maxSelectedDocuments),
  question: z.string().trim().min(1).max(1000),
})

export interface AnalysisResult {
  answer: string
  mode: 'mock' | 'openai'
}
