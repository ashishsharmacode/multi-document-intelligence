import { PDFParse } from 'pdf-parse'
import { ChunkCollector, hasPdfSignature, ProcessingError } from './processor.js'
import type { DocumentProcessor } from './processor.js'

const maxPdfPages = 250

export const pdfProcessor: DocumentProcessor = {
  async extract(bytes) {
    if (!hasPdfSignature(bytes)) {
      throw new ProcessingError('Invalid PDF signature. The file must start with a PDF header.')
    }
    const parser = new PDFParse({ data: new Uint8Array(bytes), stopAtErrors: true })
    const collector = new ChunkCollector()
    const blankPages: number[] = []
    try {
      const first = await parser.getText({ first: 1 })
      if (first.total > maxPdfPages) {
        throw new ProcessingError(`The PDF exceeds the ${maxPdfPages}-page extraction limit.`)
      }
      for (let number = 1; number <= first.total; number++) {
        const result = number === 1 ? first : await parser.getText({ partial: [number] })
        const [page] = result.pages
        if (!page) throw new ProcessingError(`PDF page ${number} could not be read.`)
        if (!page.text.trim()) blankPages.push(page.num)
        collector.add(page.text, { kind: 'page', number: page.num })
      }
      if (!collector.chunks.length) {
        throw new ProcessingError('The PDF has no extractable text. Scanned PDFs require OCR.')
      }
    } catch (error) {
      if (error instanceof ProcessingError) throw error
      throw new ProcessingError('The PDF could not be read. It may be corrupt or password-protected.')
    } finally {
      await parser.destroy().catch(() => undefined)
    }
    return {
      chunks: collector.chunks,
      warnings: blankPages.length
        ? [`PDF pages ${blankPages.join(', ')} have no extractable text. Image text requires OCR.`]
        : [],
    }
  },
}
