import type { AnalysisRequest, AnalysisResult, DocumentSummary, HealthResponse, UploadResponse } from '@workbench/shared'

async function response(path: string, options?: RequestInit, timeout = 10_000): Promise<Response> {
  const deadline = AbortSignal.timeout(timeout)
  const signal = options?.signal ? AbortSignal.any([options.signal, deadline]) : deadline
  const result = await fetch(`/api/${path}`, { ...options, signal })
  if (!result.ok) {
    const body: unknown = await result.json().catch(() => null)
    const message = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
      ? body.error
      : `Request failed (HTTP ${result.status}).`
    throw new Error(message)
  }
  return result
}

async function json<T>(path: string, options?: RequestInit, timeout?: number): Promise<T> {
  const result = await response(path, options, timeout)
  try {
    return await result.json() as T
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('The workbench API returned an invalid response.')
    throw error
  }
}

export const api = {
  health: (signal: AbortSignal) => json<HealthResponse>('health', { signal }),
  documents: (signal: AbortSignal) => json<DocumentSummary[]>('documents', { signal }),
  upload(files: File[]) {
    const body = new FormData()
    for (const file of files) body.append('files', file)
    return json<UploadResponse>('documents/upload', { method: 'POST', body }, 125_000)
  },
  async removeDocument(id: number) {
    await response(`documents/${id}`, { method: 'DELETE' })
  },
  analyze(data: AnalysisRequest) {
    return json<AnalysisResult>('analyses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }, 65_000)
  },
}

export function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.name === 'TimeoutError') return 'The request timed out. Try again shortly.'
  if (error instanceof TypeError) return 'Could not connect to the workbench API. Check that the server is running and try again.'
  return error instanceof Error ? error.message : fallback
}
