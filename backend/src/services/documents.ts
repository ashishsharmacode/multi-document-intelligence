import { posix } from 'node:path'
import { uploadMetadata } from '@workbench/shared'
import type { DocumentType } from '@workbench/shared'
import { csvProcessor } from '../document-processors/csv.js'
import { pdfProcessor } from '../document-processors/pdf.js'
import { ProcessingError } from '../document-processors/processor.js'
import type { DocumentProcessor } from '../document-processors/processor.js'
import { txtProcessor } from '../document-processors/txt.js'
import type { DocumentRepository } from '../repositories/documents.js'

const processors: Record<DocumentType, DocumentProcessor> = {
  csv: csvProcessor, pdf: pdfProcessor, txt: txtProcessor,
}

export class UploadError extends ProcessingError {
  constructor(message: string, readonly status = 422) {
    super(message)
  }
}

export function sanitizeFilename(originalName: string): string {
  return posix.basename(originalName.replaceAll('\\', '/'))
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim()
}

export async function processDocument(
  repository: DocumentRepository,
  name: string,
  mime: string,
  size: number,
  readBytes: () => Promise<Buffer>,
) {
  const metadata = uploadMetadata(name, mime, size)
  if ('error' in metadata) throw new UploadError(metadata.error, metadata.status)
  const { type } = metadata

  let bytes: Buffer
  try {
    bytes = await readBytes()
  } catch {
    throw new UploadError('The uploaded file could not be read.')
  }
  const { chunks, warnings } = await processors[type].extract(bytes)
  if (!chunks.length) throw new UploadError('The file contains no extractable content.')

  const document = repository.save(name, type, size, chunks)
  return { document, warnings }
}
