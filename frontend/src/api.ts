import type { AnalysisRequest, AnalysisResult, DocumentSummary, HealthResponse, UploadResponse } from '@workbench/shared'

async function response(path: string, options?: RequestInit): Promise<Response> {
  const result = await fetch(`/api/${path}`, options)
  if (!result.ok) {
    const body: unknown = await result.json().catch(() => null)
    const message = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
      ? body.error
      : `Request failed (HTTP ${result.status}).`
    throw new Error(message)
  }
  return result
}

async function json<T>(path: string, options?: RequestInit): Promise<T> {
  return (await response(path, options)).json() as Promise<T>
}

export const api = {
  health: (signal: AbortSignal) => json<HealthResponse>('health', { signal }),
  documents: (signal: AbortSignal) => json<DocumentSummary[]>('documents', { signal }),
  upload(files: File[]) {
    const body = new FormData()
    for (const file of files) body.append('files', file)
    return json<UploadResponse>('documents/upload', { method: 'POST', body })
  },
  async removeDocument(id: number) {
    await response(`documents/${id}`, { method: 'DELETE' })
  },
  analyze(data: AnalysisRequest) {
    return json<AnalysisResult>('analyses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
  },
}

export function errorMessage(error: unknown, fallback: string) {
  if (error instanceof TypeError) return 'Could not connect to the workbench API. Check that the server is running and try again.'
  return error instanceof Error ? error.message : fallback
}
