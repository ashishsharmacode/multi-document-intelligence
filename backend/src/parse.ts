import { parse } from 'csv-parse/sync'
import { PDFParse } from 'pdf-parse'
import type { DocumentType } from '@workbench/shared'

export async function extractText(type: DocumentType, bytes: Buffer): Promise<string> {
  if (type === 'pdf') {
    const parser = new PDFParse({ data: new Uint8Array(bytes) })
    try {
      const result = await parser.getText({ pageJoiner: '\n' })
      return result.pages.map(page => page.text).join('\n').trim()
    } finally {
      await parser.destroy()
    }
  }

  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim()
  if (type === 'txt') return text

  const rows = parse(text, { skip_empty_lines: true }) as string[][]
  return rows.map(row => JSON.stringify(row)).join('\n')
}
