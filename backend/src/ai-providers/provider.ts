import { z } from 'zod'
import { factCategories } from '@workbench/shared'
import type { AiMode, FactCategory, SourceReference } from '@workbench/shared'

export interface AnalysisChunk {
  id: string
  reference: SourceReference | null
  content: string
}

export interface AnalysisDocument {
  id: number
  filename: string
  chunks: AnalysisChunk[]
}

const label = z.string().trim().min(1).max(100)
const text = z.string().trim().min(1).max(1_200)
const classification = z.enum(['extracted_fact', 'interpretation'])
const citation = z.object({
  documentId: z.number().int().positive(),
  chunkId: z.string().min(1).max(64),
  quote: z.string().min(1).max(500).refine(quote => Boolean(quote.trim())),
})
const citedText = z.object({ text, citations: z.array(citation).max(6) })
const factIds = z.array(z.string().min(1).max(64)).max(10)
const comparisonText = z.object({ text, factIds })

export const extractionSchema = z.object({
  summary: citedText,
  facts: z.array(z.object({
    category: z.enum(factCategories),
    classification,
    key: label,
    value: z.string().trim().min(1).max(300),
    citations: z.array(citation).max(6),
  })).max(8),
  missingInformation: z.array(citedText).max(5),
})

export const comparisonSchema = z.object({
  summary: comparisonText,
  rows: z.array(z.object({
    field: label,
    relationship: z.enum(['similarity', 'difference', 'missing', 'inconclusive']),
    factIds,
  })).max(12),
  discrepancies: z.array(comparisonText).max(12),
  missingInformation: z.array(comparisonText.extend({ documentId: z.number().int().positive().optional() })).max(12),
  insights: z.array(comparisonText).max(12),
})

export type Extraction = z.infer<typeof extractionSchema>
export type Comparison = z.infer<typeof comparisonSchema>

export interface ComparisonInput {
  documents: { id: number; filename: string }[]
  facts: { id: string; documentId: number; category: FactCategory; key: string; value: string }[]
}

export interface AiProvider {
  mode: AiMode
  extract(instruction: string, document: AnalysisDocument, signal: AbortSignal): Promise<unknown>
  compare(instruction: string, input: ComparisonInput, signal: AbortSignal): Promise<unknown>
}
