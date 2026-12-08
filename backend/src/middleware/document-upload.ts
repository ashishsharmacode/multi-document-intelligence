import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import type { Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Request, RequestHandler } from 'express'
import multer from 'multer'
import { maxUploadBytes, maxUploadFiles } from '@workbench/shared'
import type { UploadResult } from '@workbench/shared'
import { ProcessingError } from '../document-processors/processor.js'
import type { DocumentRepository } from '../repositories/documents.js'
import { logInternalError } from './api-security.js'
import { processDocument, sanitizeFilename, UploadError } from '../services/documents.js'

// Allow multipart framing and a modest overflow so normal mixed batches can
// report oversized files individually while keeping a hard cap per request.
const maxUploadBodyBytes = maxUploadBytes * maxUploadFiles + 2 * 1024 * 1024

function streamUpload(req: Request, parser: Writable) {
  let received = 0
  function count(chunk: Buffer) {
    received += chunk.length
    if (received > maxUploadBodyBytes) parser.destroy(new UploadError('The upload batch exceeds the request size limit.', 413))
  }
  req.on('data', count)
  parser.once('close', () => req.off('data', count))
  req.pipe(parser)
}

function temporaryStorage(directory: string): multer.StorageEngine {
  return {
    _handleFile(_req, file, callback) {
      const path = join(directory, randomUUID())
      let size = 0
      const cap = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          size += chunk.length
          // A Multer fileSize limit aborts the whole batch. Drain excess bytes
          // without storing them so the remaining file parts can still succeed.
          done(null, size <= maxUploadBytes ? chunk : undefined)
        },
      })
      pipeline(file.stream, cap, createWriteStream(path, { flags: 'wx', mode: 0o600 }))
        .then(() => callback(null, { path, size }), callback)
    },
    _removeFile(_req, file, callback) {
      rm(file.path, { force: true }).then(() => callback(null), callback)
    },
  }
}

export function uploadDocuments(repository: DocumentRepository): RequestHandler {
  return async (req, res) => {
    if (!req.is('multipart/form-data')) {
      throw new UploadError('Send multipart/form-data with files in the files field.', 415)
    }
    if (Number(req.get('Content-Length')) > maxUploadBodyBytes) {
      throw new UploadError('The upload batch exceeds the request size limit.', 413)
    }
    const directory = await mkdtemp(join(tmpdir(), 'workbench-upload-'))
    const results: UploadResult[] = []
    try {
      const storage = temporaryStorage(directory)
      const options = {
        storage,
        streamHandler: streamUpload,
        defParamCharset: 'utf8',
        limits: { files: maxUploadFiles, fields: 0, parts: maxUploadFiles },
      }
      const upload = multer(options).array('files', maxUploadFiles)
      await new Promise<void>((resolve, reject) => {
        upload(req, res, error => {
          if (!error) return resolve()
          if (error instanceof UploadError) return reject(error)
          const tooMany = error instanceof multer.MulterError
            && ['LIMIT_FILE_COUNT', 'LIMIT_PART_COUNT'].includes(error.code)
          if (tooMany) return reject(new UploadError('Upload at most 10 files per batch.', 413))
          reject(new UploadError('Invalid multipart upload. Use the files field for each document.', 400))
        })
      })

      const files = Array.isArray(req.files) ? req.files : []
      if (!files.length) throw new UploadError('Choose at least one file.', 400)
      for (const file of files) {
        if (req.aborted || res.destroyed) return
        const name = sanitizeFilename(file.originalname)
        try {
          const result = await processDocument(
            repository, name, file.mimetype, file.size, () => readFile(file.path),
          )
          results.push({ name, status: 'processed', ...result })
        } catch (error) {
          if (!(error instanceof ProcessingError)) logInternalError(error)
          results.push({
            name,
            status: 'failed',
            error: error instanceof ProcessingError ? error.message : 'The document could not be stored.',
          })
        }
      }
    } finally {
      await rm(directory, { recursive: true, force: true, maxRetries: 2 }).catch(logInternalError)
    }
    res.status(200).json({ results })
  }
}
