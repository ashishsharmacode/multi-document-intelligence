import { posix } from 'node:path'
import { documentType, maxUploadBytes } from '@workbench/shared'
import type { DocumentType } from '@workbench/shared'
import { csvProcessor } from '../document-processors/csv.js'
import { pdfProcessor } from '../document-processors/pdf.js'
import { ProcessingError } from '../document-processors/processor.js'
import type { DocumentProcessor } from '../document-processors/processor.js'
import { txtProcessor } from '../document-processors/txt.js'
import { mimeTypes } from '../repositories/documents.js'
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
  if (!name || name.length > 255) throw new UploadError('Use a filename between 1 and 255 characters.', 400)
  const type = documentType.safeParse(posix.extname(name).slice(1).toLowerCase())
  if (!type.success) throw new UploadError('Unsupported file extension. Choose PDF, TXT or CSV.', 415)
  const mimeType = mime.toLowerCase()
  const csvAlias = type.data === 'csv' && ['text/plain', 'application/vnd.ms-excel'].includes(mimeType)
  if (mimeType !== mimeTypes[type.data] && mimeType !== 'application/octet-stream' && !csvAlias) {
    throw new UploadError('The declared MIME type does not match the file extension.', 415)
  }
  if (size > maxUploadBytes) throw new UploadError('The file exceeds the 10 MiB size limit.', 413)
  if (!size) throw new UploadError('The file is empty.')

  let bytes: Buffer
  try {
    bytes = await readBytes()
  } catch {
    throw new UploadError('The uploaded file could not be read.')
  }
  const { chunks, warnings } = await processors[type.data].extract(bytes)
  if (!chunks.length) throw new UploadError('The file contains no extractable content.')

  const document = repository.save(name, type.data, size, chunks)
  return { document, warnings }
}
