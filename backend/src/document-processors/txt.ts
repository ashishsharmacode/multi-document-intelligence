import { ChunkCollector, decodeText } from './processor.js'
import type { DocumentProcessor } from './processor.js'

export const txtProcessor: DocumentProcessor = {
  async extract(bytes) {
    const collector = new ChunkCollector()
    let number = 0
    for (const match of decodeText(bytes).matchAll(/[^\r\n]*(?:\r\n|\r|\n|$)/g)) {
      number++
      collector.add(match[0].replace(/(?:\r\n|\r|\n)$/, ''), { kind: 'line', number })
    }
    return { chunks: collector.chunks, warnings: [] }
  },
}
