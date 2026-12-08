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

const selectedDocumentIds = z.array(z.number().int().positive().max(Number.MAX_SAFE_INTEGER))
  .min(1).max(maxSelectedDocuments)
const analysisInstruction = z.string().trim().min(1).max(1000)

export const analysisRequest = z.object({
  documentIds: selectedDocumentIds,
  instruction: analysisInstruction,
})

export type AnalysisRequest = z.infer<typeof analysisRequest>

export const legacyAnalysisRequest = z.object({
  documentIds: selectedDocumentIds,
  question: analysisInstruction,
}).transform(({ documentIds, question }) => ({ documentIds, instruction: question }))

export type AiMode = 'mock' | 'openai'

export interface HealthResponse {
  status: 'ok'
  mode: AiMode
}

export interface EvidenceReference {
  documentId: number
  chunkId: string
  filename: string
  reference: SourceReference | null
  quote: string
}

export interface Finding {
  classification: 'extracted_fact' | 'interpretation'
  verification: 'verified' | 'unverified'
  evidence: EvidenceReference[]
}

export interface NarrativeFinding extends Finding {
  text: string
}

export const factCategories = ['name', 'address', 'date', 'licence', 'financial', 'obligation', 'other'] as const
export type FactCategory = typeof factCategories[number]

export interface ExtractedFinding extends Finding {
  id: string
  documentId: number
  category: FactCategory
  key: string
  value: string
}

export interface ComparisonRow extends Finding {
  field: string
  relationship: 'similarity' | 'difference' | 'missing' | 'inconclusive'
  values: { documentId: number; findingId: string; value: string }[]
}

export interface AnalysisResult {
  id: number
  mode: AiMode
  consolidatedSummary: NarrativeFinding
  documentSummaries: { documentId: number; filename: string; summary: NarrativeFinding }[]
  comparisonTable: ComparisonRow[]
  discrepancies: NarrativeFinding[]
  missingInformation: (NarrativeFinding & { documentId?: number })[]
  insights: NarrativeFinding[]
  keyValueExtraction: ExtractedFinding[]
  sources: EvidenceReference[]
  warnings: string[]
}
