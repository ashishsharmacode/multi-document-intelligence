import type { AnalysisResult, ComparisonRow, EvidenceReference, ExtractedFinding, NarrativeFinding } from '@workbench/shared'
import { searchTerms } from '../ai-providers/mock.js'
import { comparisonSchema, extractionSchema } from '../ai-providers/provider.js'
import type { AiProvider, AnalysisDocument, Extraction } from '../ai-providers/provider.js'

const maxContextCharacters = 6_000
const maxContextChunks = 24

export class AnalysisProviderError extends Error {
  constructor(readonly status: 502 | 504, cause: unknown) {
    super(status === 504 ? 'The AI analysis timed out. Try fewer documents or try again.'
      : 'The AI provider could not complete the analysis. Try again.', { cause })
  }
}

function selectContext(document: AnalysisDocument, terms: string[]) {
  let remaining = maxContextCharacters
  const ranked = document.chunks.map((chunk, index) => {
    const content = chunk.content.toLowerCase()
    return { chunk, index, score: terms.filter(term => content.includes(term)).length }
  }).sort((left, right) => right.score - left.score || left.index - right.index)

  const selected = []
  for (const { chunk, index } of ranked) {
    if (!remaining || selected.length === maxContextChunks) break
    let length = Math.min(remaining, chunk.content.length)
    if (length < chunk.content.length && /[\uDC00-\uDFFF]/u.test(chunk.content[length])) length--
    if (!length) break
    selected.push({ chunk: { ...chunk, content: chunk.content.slice(0, length) }, index })
    remaining -= length
  }
  return {
    ...document,
    chunks: selected.sort((left, right) => left.index - right.index).map(item => item.chunk),
  }
}

function normalizedValue(value: string) {
  return value.toLowerCase().replace(/\s+/g, ' ').trim()
}

function distinctEvidence(references: EvidenceReference[]) {
  return [...new Map(references.map(ref => [JSON.stringify([ref.chunkId, ref.quote]), ref])).values()]
}

function verifyCitations(document: AnalysisDocument, citations: Extraction['summary']['citations']) {
  const chunks = new Map(document.chunks.map(chunk => [chunk.id, chunk]))
  const evidence: EvidenceReference[] = []
  for (const citation of citations) {
    const chunk = chunks.get(citation.chunkId)
    if (citation.documentId === document.id && chunk?.content.includes(citation.quote)) {
      evidence.push({ ...citation, filename: document.filename, reference: chunk.reference })
    }
  }
  return {
    evidence: distinctEvidence(evidence),
    supported: evidence.length > 0 && evidence.length === citations.length,
  }
}

type InputDocument = AnalysisDocument & { legacy: boolean }

export async function analyzeDocuments(
  provider: AiProvider, instruction: string, documents: InputDocument[],
): Promise<Omit<AnalysisResult, 'id'>> {
  const deadline = AbortSignal.timeout(60_000)
  const cancellation = new AbortController()
  const signal = AbortSignal.any([deadline, cancellation.signal])
  const terms = searchTerms(instruction)
  const warnings: string[] = []
  if (provider.mode === 'mock') {
    warnings.push('Mock mode uses keyword matching and simple field patterns. It can miss implicit facts, synonyms, and nuanced comparisons.')
  }
  const contexts = documents.map(document => {
    const context = selectContext(document, terms)
    if (document.legacy) warnings.push(`Document #${document.id} predates source locations. Its citations have no page, row, or line reference.`)
    if (context.chunks.length !== document.chunks.length
      || context.chunks.reduce((sum, chunk) => sum + chunk.content.length, 0)
        !== document.chunks.reduce((sum, chunk) => sum + chunk.content.length, 0)) {
      warnings.push(`Document #${document.id} was reviewed using selected chunks within the context limit. Other content may contain relevant evidence.`)
    }
    // Strip internal flags before sending the source to a provider.
    return { id: context.id, filename: context.filename, chunks: context.chunks }
  })

  async function invoke<T>(operation: () => Promise<T>): Promise<T> {
    try {
      signal.throwIfAborted()
      const result = await operation()
      signal.throwIfAborted()
      return result
    } catch (error) {
      const timedOut = deadline.aborted || (error instanceof Error && error.name === 'TimeoutError')
      cancellation.abort()
      throw new AnalysisProviderError(timedOut ? 504 : 502, error)
    }
  }

  const extracts: Extraction[] = []
  for (let start = 0; start < contexts.length; start += 4) {
    extracts.push(...await invoke(async () => {
      const batch = contexts.slice(start, start + 4)
      return Promise.all(batch.map(async document =>
        extractionSchema.parse(await provider.extract(instruction, document, signal)),
      ))
    }))
  }

  const keyValueExtraction: ExtractedFinding[] = []
  const missingInformation: AnalysisResult['missingInformation'] = []
  let incompleteCitations = false
  const documentSummaries = extracts.map((extraction, index) => {
    const document = contexts[index]
    const summary = verifyCitations(document, extraction.summary.citations)
    incompleteCitations ||= extraction.summary.citations.length > 0 && !summary.supported
    for (const [factIndex, fact] of extraction.facts.entries()) {
      const { supported, evidence } = verifyCitations(document, fact.citations)
      const match = fact.classification === 'interpretation' || evidence.some(ref => ref.quote.includes(fact.value))
      incompleteCitations ||= !supported || !match
      keyValueExtraction.push({
        id: `${document.id}:fact:${factIndex}`, documentId: document.id,
        category: fact.category, key: fact.key, value: fact.value, classification: fact.classification,
        verification: supported && match ? 'verified' : 'unverified', evidence,
      })
    }
    for (const item of extraction.missingInformation) {
      const source = verifyCitations(document, item.citations)
      incompleteCitations ||= item.citations.length > 0 && !source.supported
      missingInformation.push({ documentId: document.id, text: item.text, classification: 'interpretation',
        verification: 'unverified', evidence: source.evidence })
    }
    return {
      documentId: document.id, filename: document.filename,
      summary: {
        text: extraction.summary.text, classification: 'interpretation' as const,
        verification: summary.supported ? 'verified' as const : 'unverified' as const, evidence: summary.evidence,
      },
    }
  })

  const verifiedFacts = keyValueExtraction.filter(fact =>
    fact.verification === 'verified' && fact.classification === 'extracted_fact')
  const knownFacts = new Map(verifiedFacts.map(fact => [fact.id, fact]))
  const comparison = await invoke(async () => comparisonSchema.parse(await provider.compare(instruction, {
    documents: contexts.map(({ id, filename }) => ({ id, filename })),
    facts: verifiedFacts.map(({ id, documentId, category, key, value }) => ({ id, documentId, category, key, value })),
  }, signal)))
  const knownDocuments = new Set(contexts.map(document => document.id))

  function resolve(ids: string[]) {
    const facts = [...new Set(ids)].flatMap(id => knownFacts.get(id) ?? [])
    const complete = ids.every(id => knownFacts.has(id))
    incompleteCitations ||= !complete
    return {
      facts, supported: complete && facts.length > 0,
      evidence: distinctEvidence(facts.flatMap(fact => fact.evidence)),
    }
  }

  function narrative(item: { text: string; factIds: string[] }, discrepancy = false): NarrativeFinding {
    const { facts, supported, evidence } = resolve(item.factIds)
    const hasDifference = new Set(facts.map(fact => fact.documentId)).size >= 2
      && new Set(facts.map(fact => normalizedValue(fact.value))).size >= 2
    return { text: item.text, classification: 'interpretation', evidence,
      verification: supported && (!discrepancy || hasDifference) ? 'verified' : 'unverified' }
  }

  const consolidatedSummary = narrative(comparison.summary)
  const comparisonTable: ComparisonRow[] = comparison.rows.map(row => {
    const { facts, supported, evidence } = resolve(row.factIds)
    const distinctDocs = new Set(facts.map(fact => fact.documentId)).size
    const distinctValues = new Set(facts.map(fact => normalizedValue(fact.value))).size
    const comparisonSupported = distinctDocs >= 2 && (
      (row.relationship === 'difference' && distinctValues >= 2)
      || (row.relationship === 'similarity' && distinctValues === 1)
    )
    return {
      field: row.field, relationship: row.relationship, classification: 'interpretation',
      verification: supported && comparisonSupported ? 'verified' : 'unverified', evidence,
      values: facts.map(fact => ({ documentId: fact.documentId, findingId: fact.id, value: fact.value })),
    }
  })
  const discrepancies = comparison.discrepancies.map(item => narrative(item, true))
  const insights = comparison.insights.map(item => narrative(item))
  for (const item of comparison.missingInformation) {
    const documentId = item.documentId && knownDocuments.has(item.documentId) ? item.documentId : undefined
    incompleteCitations ||= Boolean(item.documentId && !documentId)
    missingInformation.push({ ...narrative(item), documentId, verification: 'unverified' })
  }

  if (incompleteCitations) warnings.push('Some findings had invalid or incomplete citations and are marked unverified.')
  if (missingInformation.length) warnings.push('Missing-information observations apply only to reviewed evidence and are unverified.')
  warnings.push('Verified means a source quotation or referenced fact was matched. Interpretations still require review.')

  const sources = distinctEvidence([
    consolidatedSummary, ...documentSummaries.map(item => item.summary), ...keyValueExtraction,
    ...comparisonTable, ...discrepancies, ...missingInformation, ...insights,
  ].flatMap(item => item.evidence))
  return {
    mode: provider.mode, consolidatedSummary, documentSummaries, comparisonTable, discrepancies,
    missingInformation, insights, keyValueExtraction, sources, warnings,
  }
}
