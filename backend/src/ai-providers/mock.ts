import type { FactCategory } from '@workbench/shared'
import type { AiProvider, Comparison, Extraction } from './provider.js'

const patterns: { category: FactCategory; key: string; pattern: RegExp }[] = [
  { category: 'date', key: 'Date mentioned', pattern: /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:,?\s+\d{4})?)\b/i },
  { category: 'financial', key: 'Amount mentioned', pattern: /(?:[$€£₹]\s*\d[\d,.]*|\b(?:USD|EUR|GBP|INR)\s+\d[\d,.]*)/i },
  { category: 'licence', key: 'Licence identifier', pattern: /\blicen[cs]e\s+(?:no\.?|number|id|#)\s*[:#]?\s*[\w-]+/i },
  { category: 'obligation', key: 'Obligation mentioned', pattern: /\b(?:must|shall|required to|agrees to)\b[^.!?\r\n]*/i },
  { category: 'address', key: 'Address mentioned', pattern: /\b\d+\s+(?:[\w.-]+\s+){1,5}(?:street|st\.?|avenue|ave\.?|road|rd\.?|lane|ln\.?|boulevard|blvd\.?)\b/i },
]

function csvFields(content: string): string[] {
  if (!content.startsWith('["')) return []
  try {
    const row: unknown = JSON.parse(content)
    return Array.isArray(row) && row.every((field): field is string => typeof field === 'string') ? row : []
  } catch {
    return []
  }
}

function classify(key: string): FactCategory {
  if (/licen[cs]e|permit/i.test(key)) return 'licence'
  if (/address|location/i.test(key)) return 'address'
  if (/date|deadline|expiry|expiration/i.test(key)) return 'date'
  if (/price|amount|fee|cost|payment|salary|total|deposit/i.test(key)) return 'financial'
  if (/obligation|requirement|duty/i.test(key)) return 'obligation'
  if (/name|party|customer|owner|tenant|vendor|supplier|licensee|licence holder/i.test(key)) return 'name'
  return 'other'
}

export function searchTerms(instruction: string) {
  const ignored = new Set(['the', 'and', 'for', 'what', 'which', 'when', 'this', 'these', 'from', 'with', 'documents', 'compare', 'extract', 'identify', 'find', 'across', 'each', 'list', 'are', 'any'])
  return [...new Set(instruction.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])]
    .filter(term => !ignored.has(term))
}

export const mockProvider: AiProvider = {
  mode: 'mock',
  async extract(instruction, document, signal): Promise<Extraction> {
    signal.throwIfAborted()
    const terms = searchTerms(instruction)
    const csvHeader = document.chunks.find(chunk => chunk.reference?.kind === 'row' && chunk.reference.number === 1)
    const headers = csvFields(csvHeader?.content ?? '')
    const passages = document.chunks.flatMap(chunk => chunk.content.split(/\n+|(?<=[.!?])\s+/)
      .map(text => ({ chunk, text: text.trim().slice(0, 450) }))
      .filter(passage => passage.text))
      .map(passage => ({
        ...passage,
        score: terms.filter(term => passage.text.toLowerCase().includes(term)).length,
      }))
      .sort((left, right) => right.score - left.score
        || Number(left.chunk === csvHeader) - Number(right.chunk === csvHeader))
    const best = passages[0]
    const facts: Extraction['facts'] = []
    const seen = new Set<string>()
    for (const { chunk, text } of passages) {
      const labelled = /^([\p{L}][\p{L}\p{N} /()-]{1,75})\s*:\s*(.+)$/u.exec(text)
      const fields = chunk.reference?.kind === 'row' && chunk !== csvHeader ? csvFields(text) : []
      const values = fields.length === headers.length ? fields.flatMap((field, index) => {
        const key = headers[index].trim()
        const value = field.trim()
        return key && key.length <= 100 && value && text.includes(value) ? [{ key, value, category: classify(key) }] : []
      }) : []
      const candidates = labelled
        ? [{ key: labelled[1].trim(), value: labelled[2].trim(), category: classify(labelled[1]) }]
        : values.length ? values : patterns.flatMap(({ key, category, pattern }) => {
          const match = pattern.exec(text)
          return match ? [{ key, value: match[0], category }] : []
        })
      for (const { key, value, category } of candidates) {
        const identity = `${key.toLowerCase()}:${value.toLowerCase()}`
        if (facts.length < 8 && value.length <= 300 && !seen.has(identity)) {
          seen.add(identity)
          facts.push({ key, value, category, classification: 'extracted_fact',
            citations: [{ documentId: document.id, chunkId: chunk.id, quote: text }] })
        }
      }
      if (facts.length === 8) break
    }
    if (!facts.length && best) {
      facts.push({
        key: 'Relevant passage mentioned', category: 'other', classification: 'extracted_fact',
        value: best.text.slice(0, 300).trimEnd(),
        citations: [{ documentId: document.id, chunkId: best.chunk.id, quote: best.text }],
      })
    }
    return {
      summary: best
        ? { text: best.text, citations: [{ documentId: document.id, chunkId: best.chunk.id, quote: best.text }] }
        : { text: 'No text was available in the reviewed context.', citations: [] },
      facts,
      missingInformation: [],
    }
  },
  async compare(instruction, { documents, facts }, signal): Promise<Comparison> {
    signal.throwIfAborted()
    const byField = new Map<string, typeof facts>()
    for (const fact of facts) {
      const key = fact.key.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
      if (!key || key.endsWith('mentioned')) continue
      const matches = byField.get(key) ?? []
      matches.push(fact)
      byField.set(key, matches)
    }

    const rows: Comparison['rows'] = []
    const discrepancies: Comparison['discrepancies'] = []
    const missingInformation: Comparison['missingInformation'] = []
    const insights: Comparison['insights'] = []
    const terms = searchTerms(instruction)
    for (const matches of byField.values()) {
      if (rows.length === 12) break
      const field = matches[0].key
      const factIds = matches.slice(0, 10).map(fact => fact.id)
      const present = new Set(matches.map(fact => fact.documentId))
      const values = new Set(matches.map(fact => fact.value.toLowerCase().replace(/\s+/g, ' ').trim()))
      const absent = documents.filter(document => !present.has(document.id))
      if (documents.length < 2) continue
      const relationship = present.size < matches.length ? 'inconclusive'
        : present.size > 1 && values.size > 1 ? 'difference'
        : absent.length ? 'missing' : 'similarity'
      rows.push({ field, relationship, factIds })
      if (relationship === 'difference') {
        discrepancies.push({ text: `${field} has different recorded values across documents.`, factIds })
      } else if (relationship === 'similarity') {
        insights.push({ text: `${field} has the same recorded value across documents.`, factIds })
      }
      for (const document of absent) {
        if (missingInformation.length === 12) break
        missingInformation.push({
          documentId: document.id,
          text: `${field} was not found in the reviewed evidence for document #${document.id}.`,
          factIds,
        })
      }
    }
    const requestedKeys = [
      { category: 'name', pattern: /\b(?:names?|parties)\b/i },
      { category: 'address', pattern: /\baddress(?:es)?\b/i },
      { category: 'date', pattern: /\b(?:dates?|deadlines?)\b/i },
      { category: 'licence', pattern: /\blicen[cs]e(?:s)?\b/i },
      { category: 'financial', pattern: /\b(?:amounts?|financial|prices?|fees?)\b/i },
      { category: 'obligation', pattern: /\b(?:obligations?|requirements?)\b/i },
    ]
    for (const { category, pattern } of requestedKeys) {
      if (!pattern.test(instruction)) continue
      for (const document of documents) {
        if (missingInformation.length === 12) break
        if (!facts.some(fact => fact.documentId === document.id && fact.category === category)) {
          missingInformation.push({
            documentId: document.id, text: `No ${category} field was detected in the reviewed evidence for document #${document.id}.`,
            factIds: [],
          })
        }
      }
    }
    const relevant = [...facts].sort((left, right) => {
      const score = (key: string) => terms.filter(term => key.toLowerCase().includes(term)).length
      return score(right.key) - score(left.key)
    }).slice(0, 6)
    const details = relevant.map(fact => `#${fact.documentId} ${fact.key}: ${fact.value}`)
    return {
      summary: {
        text: details.length ? details.join('\n').slice(0, 1_200) : 'No structured facts matched the mock extraction rules.',
        factIds: relevant.map(fact => fact.id),
      },
      rows, discrepancies, missingInformation, insights,
    }
  },
}
