import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { analysisRequest, maxSelectedDocuments, maxUploadFiles, uploadMetadata } from '@workbench/shared'
import type { AiMode, AnalysisResult, DocumentSummary } from '@workbench/shared'
import { api, errorMessage } from './api.js'
import { AnalysisReport, ReportPlaceholder } from './AnalysisReport.js'
import { AnalysisComposer } from './components/AnalysisComposer.js'
import { DocumentsPanel } from './components/DocumentsPanel.js'
import type { UploadItem } from './components/DocumentsPanel.js'
import { Badge, Spinner } from './components/Status.js'
import './style.css'

function Workbench() {
  const [mode, setMode] = useState<AiMode | 'loading' | 'unavailable'>('loading')
  const [documents, setDocuments] = useState<DocumentSummary[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [uploads, setUploads] = useState<UploadItem[]>([])
  const [warnings, setWarnings] = useState<Record<number, string[]>>({})
  const [instruction, setInstruction] = useState('')
  const [report, setReport] = useState<AnalysisResult>()
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [removing, setRemoving] = useState<number | null>(null)
  const [loadError, setLoadError] = useState('')
  const [uploadError, setUploadError] = useState('')
  const [removeError, setRemoveError] = useState('')
  const [analysisError, setAnalysisError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [notice, setNotice] = useState('')
  const analysisPending = useRef(false)
  const busy = loading || uploading || analyzing || removing !== null

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    api.health(signal).then(result => setMode(result.mode))
      .catch(() => { if (!signal.aborted) setMode('unavailable') })
    api.documents(signal).then(setDocuments)
      .catch(error => { if (!signal.aborted) setLoadError(errorMessage(error, 'Could not load documents.')) })
      .finally(() => { if (!signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [loadAttempt])

  function retry() {
    setLoading(true)
    setMode('loading')
    setLoadError('')
    setLoadAttempt(attempt => attempt + 1)
  }

  async function upload(files: File[]) {
    setUploadError('')
    setNotice('')
    if (busy || !files.length) return
    if (files.length > maxUploadFiles) {
      setUploadError(`Choose at most ${maxUploadFiles} files per upload.`)
      return
    }
    const pending: UploadItem[] = files.map((file, index) => {
      const validation = uploadMetadata(file.name.trim(), file.type, file.size)
      return { key: `${index}:${file.name}`, name: file.name, size: file.size,
        error: 'error' in validation ? validation.error : undefined }
    })
    const accepted = files.filter((_file, index) => !pending[index].error)
    setUploads(pending)
    if (!accepted.length) return
    setUploading(true)
    try {
      const { results } = await api.upload(accepted)
      const ready = results.filter(item => item.status === 'processed')
      const ids = ready.map(item => item.document.id)
      setDocuments(current => [...ready.map(item => item.document).reverse(), ...current])
      setSelected(current => [...current, ...ids].slice(0, maxSelectedDocuments))
      setWarnings(current => ({ ...current, ...Object.fromEntries(ready.map(item => [item.document.id, item.warnings])) }))
      const returned = results.values()
      setUploads(pending.flatMap(item => {
        if (item.error) return [item]
        const result = returned.next().value
        if (result?.status === 'processed') return []
        return [{ ...item, name: result?.name || item.name, error: result?.error ?? 'No processing result was returned.' }]
      }))
      setNotice(`Processed ${ready.length} of ${files.length} files.`)
    } catch (error) {
      setUploads(pending.filter(item => item.error))
      setUploadError(errorMessage(error, 'Upload failed.'))
    } finally {
      setUploading(false)
    }
  }

  async function remove(id: number) {
    if (busy) return
    setRemoving(id)
    setRemoveError('')
    setNotice('')
    try {
      await api.removeDocument(id)
      setDocuments(current => current.filter(document => document.id !== id))
      setSelected(current => current.filter(documentId => documentId !== id))
      setWarnings(current => {
        const next = { ...current }
        delete next[id]
        return next
      })
      setReport(current => current?.documentSummaries.some(document => document.documentId === id) ? undefined : current)
      setNotice('Document and associated reports removed.')
    } catch (error) {
      setRemoveError(errorMessage(error, 'Could not remove the document.'))
    } finally {
      setRemoving(null)
    }
  }

  async function analyze() {
    if (busy || analysisPending.current) return
    const parsed = analysisRequest.safeParse({ documentIds: selected, instruction })
    if (!parsed.success) {
      setAnalysisError('Select 1–10 documents and enter an instruction of up to 1,000 characters.')
      return
    }
    analysisPending.current = true
    setAnalysisError('')
    setAnalyzing(true)
    setNotice('')
    try {
      const result = await api.analyze(parsed.data)
      setReport(result)
      setMode(result.mode)
      setNotice('Analysis complete. Your report is ready.')
    } catch (error) {
      setAnalysisError(errorMessage(error, 'Analysis failed.'))
    } finally {
      analysisPending.current = false
      setAnalyzing(false)
    }
  }

  return (
    <div
      onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault() }}
      onDrop={event => { if (event.dataTransfer.files.length) event.preventDefault() }}
    >
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-5 gap-y-4 px-4 py-5 sm:px-8 lg:px-10">
          <div className="flex min-w-0 items-center gap-3">
            <div aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-indigo-700 shadow-sm">
              <span className="relative h-5 w-4 rounded-sm border-2 border-white before:absolute before:inset-x-0.5 before:top-1 before:h-0.5 before:bg-white after:absolute after:inset-x-0.5 after:top-2.5 after:h-0.5 after:bg-white" />
            </div>
            <h1 className="max-w-3xl text-lg leading-tight font-bold tracking-tight text-slate-950 sm:text-2xl lg:text-[1.65rem]">Multi-Document Intelligence Workbench</h1>
          </div>
          <div className="flex items-center gap-2 text-sm text-slate-600" role="status">
            <span>AI provider</span>
            <Badge tone={mode === 'unavailable' ? 'error' : mode === 'mock' ? 'info' : mode === 'openai' ? 'success' : 'neutral'}>
              {mode === 'loading' ? <><Spinner /> Checking…</> : mode === 'unavailable' ? 'Unavailable' : mode === 'mock' ? 'Mock AI' : 'OpenAI'}
            </Badge>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-8 sm:py-8 lg:px-10">
        <p role="status" className={notice ? 'rounded-lg border border-indigo-100 bg-indigo-50 px-3.5 py-2 text-sm text-indigo-900' : 'sr-only'}>{notice}</p>
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <DocumentsPanel
            documents={documents} selected={selected} uploads={uploads} warnings={warnings}
            loading={loading} uploading={uploading} disabled={busy} removing={removing}
            loadError={loadError} uploadError={uploadError} removeError={removeError}
            onRetry={retry} onFiles={files => void upload(files)} onRemove={id => void remove(id)}
            onDismiss={key => setUploads(current => current.filter(item => item.key !== key))}
            onSelect={(id, checked) => setSelected(current => checked
              ? current.includes(id) || current.length >= maxSelectedDocuments ? current : [...current, id]
              : current.filter(value => value !== id))}
          />
          <AnalysisComposer instruction={instruction} selectedCount={selected.length} disabled={busy}
            analyzing={analyzing} error={analysisError} onChange={setInstruction} onSubmit={() => void analyze()} />
        </div>
        {report && !analyzing ? <AnalysisReport key={report.id} result={report} /> : <ReportPlaceholder analyzing={analyzing} />}
      </main>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><Workbench /></StrictMode>)
