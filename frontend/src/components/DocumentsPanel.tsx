import { useState } from 'react'
import { maxSelectedDocuments } from '@workbench/shared'
import type { DocumentSummary } from '@workbench/shared'
import { Badge, ErrorNotice, Spinner } from './Status.js'
import { UploadZone } from './UploadZone.js'

export interface UploadItem {
  key: string
  name: string
  size: number
  error?: string
}

export interface DocumentsPanelProps {
  documents: DocumentSummary[]
  selected: number[]
  uploads: UploadItem[]
  warnings: Record<number, string[]>
  loading: boolean
  uploading: boolean
  disabled: boolean
  removing: number | null
  loadError: string
  uploadError: string
  removeError: string
  onRetry: () => void
  onFiles: (files: File[]) => void
  onSelect: (id: number, selected: boolean) => void
  onRemove: (id: number) => void
  onDismiss: (key: string) => void
}

function fileSize(bytes: number | null) {
  if (bytes === null) return 'Size unavailable'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / 1024 ** 2).toFixed(1)} MiB`
}

export function DocumentsPanel({
  documents, selected, uploads, warnings, loading, uploading, disabled, removing, loadError, uploadError, removeError,
  onRetry, onFiles, onSelect, onRemove, onDismiss,
}: DocumentsPanelProps) {
  const [confirming, setConfirming] = useState<number | null>(null)

  return (
    <section className="panel" aria-labelledby="documents-heading">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="documents-heading" className="section-title">Documents</h2>
          <p className="mt-1 text-sm text-slate-600">Upload and select sources for analysis.</p>
        </div>
        <Badge tone="info">{selected.length} of {maxSelectedDocuments} selected</Badge>
      </div>
      <UploadZone disabled={disabled || Boolean(loadError)} processing={uploading} onFiles={onFiles} />
      <div className="mt-4 space-y-2">
        {uploadError && <ErrorNotice>{uploadError}</ErrorNotice>}
        {removeError && <ErrorNotice>{removeError}</ErrorNotice>}
        {loadError && <div className="space-y-2"><ErrorNotice>{loadError}</ErrorNotice>
          <button type="button" className="button-secondary" onClick={onRetry}>Retry loading documents</button></div>}
        {loading && <p role="status" className="flex items-center gap-2 text-sm text-slate-600"><Spinner /> Loading documents…</p>}
      </div>
      {!loading && !loadError && !documents.length && !uploads.length && (
        <p className="mt-5 text-sm text-slate-600">No documents uploaded yet.</p>
      )}
      {(documents.length > 0 || uploads.length > 0) && (
        <ul className="mt-4 divide-y divide-slate-100" aria-label="Uploaded documents">
          {uploads.map(item => (
            <li key={item.key} className="py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 max-w-full">
                  <p className="text-sm font-semibold wrap-anywhere">{item.name}</p>
                  <p className="mt-1 text-xs text-slate-600">{item.name.includes('.') ? `${item.name.split('.').pop()?.toUpperCase()} · ` : ''}{fileSize(item.size)}</p>
                </div>
                <Badge tone={item.error ? 'error' : 'pending'}>{item.error ? 'Failed' : 'Processing'}</Badge>
              </div>
              {item.error && (
                <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <p className="text-xs text-rose-800 wrap-anywhere">{item.error}</p>
                  <button type="button" className="text-button" aria-label={`Dismiss error for ${item.name}`} onClick={() => onDismiss(item.key)}>Dismiss</button>
                </div>
              )}
            </li>
          ))}
          {documents.map(document => {
            const checked = selected.includes(document.id)
            return (
              <li className="py-3" key={document.id}>
                <div className="flex items-start gap-3">
                  <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      className="mt-0.5 size-4 shrink-0 accent-indigo-700"
                      disabled={disabled || (!checked && selected.length >= maxSelectedDocuments)}
                      onChange={event => onSelect(document.id, event.currentTarget.checked)}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold wrap-anywhere">{document.name}</span>
                      <span className="mt-1 block text-xs text-slate-600">{document.type.toUpperCase()} · {fileSize(document.sizeBytes)}</span>
                    </span>
                  </label>
                  <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
                    <Badge tone={removing === document.id ? 'pending' : 'success'}>{removing === document.id ? 'Removing' : 'Ready'}</Badge>
                    <button
                      type="button" className="text-button px-1.5 py-1"
                      aria-label={`Remove ${document.name}`}
                      aria-expanded={confirming === document.id}
                      disabled={disabled}
                      onClick={() => setConfirming(confirming === document.id ? null : document.id)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
                {confirming === document.id && (
                  <div className="mt-2 rounded-lg bg-slate-50 p-2.5">
                    <p className="text-xs text-slate-700">Remove this document from the workspace? Reports that used it will also be removed.</p>
                    <div className="mt-1 flex gap-3">
                      <button className="text-button min-h-8 text-rose-800" type="button" disabled={disabled} onClick={() => {
                        setConfirming(null)
                        onRemove(document.id)
                      }}>Confirm removal</button>
                      <button className="text-button min-h-8" type="button" onClick={() => setConfirming(null)}>Cancel</button>
                    </div>
                  </div>
                )}
                {warnings[document.id]?.map((warning, index) => (
                  <p key={index} className="mt-2 pl-6 text-xs text-amber-900 wrap-anywhere">{warning}</p>
                ))}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
