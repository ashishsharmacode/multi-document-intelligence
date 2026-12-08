import { z } from 'zod'

export const documentType = z.enum(['pdf', 'txt', 'csv'])
export type DocumentType = z.infer<typeof documentType>

export const maxUploadBytes = 5 * 1024 * 1024
export const maxSelectedDocuments = 10

export interface DocumentSummary {
  id: number
  name: string
  type: DocumentType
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
