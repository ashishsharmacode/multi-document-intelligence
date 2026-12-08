import { z } from 'zod'

export const documentType = z.enum(['pdf', 'txt', 'csv'])
export type DocumentType = z.infer<typeof documentType>

export const maxUploadBytes = 10 * 1024 * 1024
export const maxUploadFiles = 10
export const maxSelectedDocuments = 10
export const maxInstructionLength = 1_000
export const maxFilenameLength = 255

export const documentMimeTypes = {
  pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv',
} satisfies Record<DocumentType, string>

export function uploadMetadata(name: string, mime: string, size: number): { type: DocumentType }
  | { status: 400 | 413 | 415 | 422; error: string } {
  if (!name.trim() || name.length > maxFilenameLength) {
    return { status: 400, error: 'Use a filename between 1 and 255 characters.' }
  }
  const dot = name.lastIndexOf('.')
  const type = documentType.safeParse(dot > 0 ? name.slice(dot + 1).toLowerCase() : '')
  if (!type.success) return { status: 415, error: 'Unsupported file extension. Choose PDF, TXT or CSV.' }
  const mimeType = mime.toLowerCase() || 'application/octet-stream'
  const csvAlias = type.data === 'csv' && ['text/plain', 'application/vnd.ms-excel'].includes(mimeType)
  if (mimeType !== documentMimeTypes[type.data] && mimeType !== 'application/octet-stream' && !csvAlias) {
    return { status: 415, error: 'The declared MIME type does not match the file extension.' }
  }
  if (size > maxUploadBytes) return { status: 413, error: 'The file exceeds the 10 MiB size limit.' }
  if (!Number.isSafeInteger(size) || size < 1) return { status: 422, error: 'The file is empty.' }
  return { type: type.data }
}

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
const analysisInstruction = z.string().trim().min(1).max(maxInstructionLength)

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
