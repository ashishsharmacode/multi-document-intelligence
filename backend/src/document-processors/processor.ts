import type { DocumentChunk, SourceReference } from '@workbench/shared'

export const maxExtractedCharacters = 500_000
export const maxDocumentChunks = 2_000
export const maxChunkCharacters = 1_800

export class ProcessingError extends Error {}

export interface Extraction {
  chunks: DocumentChunk[]
  warnings: string[]
}

export interface DocumentProcessor {
  extract(bytes: Buffer): Promise<Extraction>
}

export function decodeText(bytes: Buffer): string {
  if (hasPdfSignature(bytes)) {
    throw new ProcessingError('The file contains PDF data. Use the .pdf extension.')
  }
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new ProcessingError('The file is not valid UTF-8 text.')
  }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) {
    throw new ProcessingError('The file contains binary control characters.')
  }
  return text
}

export function hasPdfSignature(bytes: Buffer): boolean {
  return /^%PDF-[0-9]\.[0-9]/.test(bytes.subarray(0, 8).toString('ascii'))
}

export class ChunkCollector {
  readonly chunks: DocumentChunk[] = []
  private characters = 0

  add(content: string, reference: SourceReference) {
    if (!content.trim()) return
    this.characters += content.length
    if (this.characters > maxExtractedCharacters) {
      throw new ProcessingError('Extracted content exceeds the 500,000-character limit.')
    }

    let start = 0
    while (start < content.length) {
      if (this.chunks.length >= maxDocumentChunks) {
        throw new ProcessingError('The document exceeds the 2,000-chunk limit.')
      }
      let end = Math.min(start + maxChunkCharacters, content.length)
      // Keep UTF-16 surrogate pairs together when splitting a source segment.
      if (end < content.length && /[\uDC00-\uDFFF]/u.test(content[end])) end--
      this.chunks.push({ content: content.slice(start, end), reference })
      start = end
    }
  }
}
