import { parse } from 'csv-parse/sync'
import { ChunkCollector, decodeText, maxExtractedCharacters, ProcessingError } from './processor.js'
import type { DocumentProcessor } from './processor.js'

export const csvProcessor: DocumentProcessor = {
  async extract(bytes) {
    const source = decodeText(bytes)
    const collector = new ChunkCollector()
    let number = 0
    try {
      parse(source, {
        skip_empty_lines: true,
        max_record_size: maxExtractedCharacters,
        on_record(record: string[]) {
          number++
          if (record.some(value => value.trim())) {
            collector.add(JSON.stringify(record), { kind: 'row', number })
          }
          return null
        },
      })
    } catch (error) {
      if (error instanceof ProcessingError) throw error
      if (typeof error === 'object' && error && 'code' in error && error.code === 'CSV_MAX_RECORD_SIZE') {
        throw new ProcessingError('A CSV record exceeds the extraction size limit.')
      }
      throw new ProcessingError('Invalid CSV. Check quoted values and column counts.')
    }
    return { chunks: collector.chunks, warnings: [] }
  },
}
