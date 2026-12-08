import { StrictMode, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { maxSelectedDocuments, maxUploadFiles } from '@workbench/shared'
import type { AnalysisResult, DocumentSummary, UploadResponse } from '@workbench/shared'
import './style.css'

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/${path}`, options)
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new Error(payload?.error ?? `Request failed (HTTP ${response.status}).`)
  }
  return response.json() as Promise<T>
}

function Workbench() {
  const [documents, setDocuments] = useState<DocumentSummary[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [question, setQuestion] = useState('')
  const [result, setResult] = useState<AnalysisResult>()
  const [error, setError] = useState('')
  const [uploadNotice, setUploadNotice] = useState('')
  const [busy, setBusy] = useState<'loading' | 'uploading' | 'analyzing' | null>('loading')

  useEffect(() => {
    const controller = new AbortController()
    api<DocumentSummary[]>('documents', { signal: controller.signal })
      .then(setDocuments)
      .catch(error => {
        if (!controller.signal.aborted) setError(error.message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(null)
      })
    return () => controller.abort()
  }, [])

  async function upload(files: File[]) {
    setError('')
    setUploadNotice('')
    if (files.length > maxUploadFiles) {
      setError(`Choose at most ${maxUploadFiles} files per upload.`)
      return
    }

    setBusy('uploading')
    const body = new FormData()
    for (const file of files) body.append('files', file)
    try {
      const { results } = await api<UploadResponse>('documents/upload', { method: 'POST', body })
      const processed = results.filter(result => result.status === 'processed')
      const failed = results.filter(result => result.status === 'failed')
      const documents = processed.map(result => result.document)
      const warnings = processed.flatMap(result => result.warnings.map(warning => `${result.name} — ${warning}`))
      setDocuments(current => [...documents].reverse().concat(current))
      setSelected(current => [...current, ...documents.map(document => document.id)].slice(0, maxSelectedDocuments))
      setError(failed.map(result => `${result.name || 'Unnamed file'} — ${result.error}`).join('\n'))
      setUploadNotice([`Processed ${processed.length} of ${results.length} files.`, ...warnings].join('\n'))
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Upload failed.')
    } finally {
      setBusy(null)
    }
  }

  async function analyze(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy('analyzing')
    setError('')
    setResult(undefined)
    try {
      setResult(await api<AnalysisResult>('analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentIds: selected, question }),
      }))
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Analysis failed.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-5 py-12 sm:px-10">
      <header className="mb-10 border-b border-stone-300 pb-8">
        <h1 className="max-w-3xl font-serif text-4xl leading-tight tracking-tight sm:text-5xl">
          Multi-Document Intelligence Workbench
        </h1>
        <p className="mt-3 text-stone-600">Ask a question across your selected documents.</p>
      </header>
      {error && <p role="alert" className="mb-5 whitespace-pre-line rounded-lg bg-red-50 p-4 text-red-900">{error}</p>}
      <div className="grid items-start gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.65fr)]">
        <section aria-labelledby="documents-heading" className="panel">
          <h2 id="documents-heading" className="text-lg font-semibold">Documents</h2>
          <label htmlFor="files" className="mt-4 block text-sm font-semibold">Upload files</label>
          <input
            id="files"
            className="mt-2 block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-teal-50 file:px-3 file:py-2 file:font-semibold file:text-teal-900 disabled:opacity-50"
            type="file"
            accept=".pdf,.txt,.csv"
            multiple
            disabled={busy !== null}
            aria-describedby="file-limits"
            onChange={event => {
              const files = Array.from(event.currentTarget.files ?? [])
              event.currentTarget.value = ''
              if (files.length) void upload(files)
            }}
          />
          <p id="file-limits" className="mt-2 text-sm text-stone-600">PDF, TXT or CSV · Up to 10 files, 10 MiB each</p>
          {uploadNotice && <p role="status" className="mt-3 whitespace-pre-line text-sm text-stone-700">{uploadNotice}</p>}
          <p className="mt-6 text-sm font-semibold">{selected.length} of {maxSelectedDocuments} selected</p>
          {documents.length === 0 && busy === null && <p className="mt-2 text-sm text-stone-600">No documents uploaded yet.</p>}
          <ul className="mt-2 divide-y divide-stone-200">
            {documents.map(document => (
              <li key={document.id}>
                <label className="flex items-start gap-3 py-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 shrink-0 accent-teal-800"
                    checked={selected.includes(document.id)}
                    disabled={busy !== null || (!selected.includes(document.id) && selected.length >= maxSelectedDocuments)}
                    onChange={event => {
                      const checked = event.currentTarget.checked
                      setSelected(current => checked ? [...current, document.id] : current.filter(id => id !== document.id))
                    }}
                  />
                  <span className="min-w-0 flex-1 wrap-anywhere">{document.name}</span>
                  <span className="text-xs text-stone-600">{document.type.toUpperCase()} · #{document.id}</span>
                </label>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="analysis-heading" className="panel">
          <h2 id="analysis-heading" className="text-lg font-semibold">Analysis</h2>
          <form onSubmit={analyze} className="mt-4">
            <label htmlFor="question" className="block text-sm font-semibold">Question</label>
            <textarea
              id="question"
              rows={4}
              maxLength={1000}
              required
              value={question}
              onChange={event => setQuestion(event.currentTarget.value)}
              className="mt-2 block w-full rounded-lg border border-stone-300 bg-white px-3 py-2"
              placeholder="What milestones do these documents mention?"
            />
            <button
              type="submit"
              disabled={busy !== null || selected.length === 0 || !question.trim()}
              className="mt-4 rounded-lg bg-teal-900 px-4 py-2 font-semibold text-white enabled:hover:bg-teal-800 disabled:opacity-50"
            >
              Analyze documents
            </button>
          </form>
          <div role="status" className="mt-4 text-sm text-stone-600">
            {busy === 'loading' && 'Loading documents…'}
            {busy === 'uploading' && 'Uploading documents…'}
            {busy === 'analyzing' && 'Analyzing documents…'}
            {result && (
              <div className="border-t border-stone-200 pt-4">
                <h3 className="font-semibold text-stone-900">{result.mode === 'mock' ? 'Mock result' : 'OpenAI answer'}</h3>
                <p className="mt-2 whitespace-pre-wrap wrap-anywhere text-stone-800">{result.answer}</p>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Workbench /></StrictMode>)
