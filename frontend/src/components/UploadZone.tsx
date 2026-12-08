import { useRef, useState } from 'react'
import type { DragEvent } from 'react'
import { maxUploadFiles } from '@workbench/shared'
import { Spinner } from './Status.js'

export function UploadZone({ disabled, processing, onFiles }: {
  disabled: boolean
  processing: boolean
  onFiles: (files: File[]) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const [isDragging, setDragging] = useState(false)

  function onDragEnter(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    dragDepth.current++
    if (!disabled) setDragging(true)
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    if (!disabled && event.dataTransfer.files.length) onFiles(Array.from(event.dataTransfer.files))
  }

  return (
    <div
      className={`mt-5 flex min-h-39 flex-col items-center justify-center rounded-xl border border-dashed px-4 py-5 text-center transition-colors ${isDragging && !disabled ? 'border-indigo-500 bg-indigo-100' : 'border-indigo-200 bg-indigo-50/55'}`}
      onDragEnter={onDragEnter}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (!dragDepth.current) setDragging(false)
      }}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = disabled ? 'none' : 'copy'
      }}
      onDrop={onDrop}
    >
      <span aria-hidden="true" className="mb-2 grid size-8 place-items-center rounded-lg bg-white text-lg font-semibold text-indigo-700 shadow-sm ring-1 ring-indigo-100">↑</span>
      <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        {processing && <Spinner />}
        {processing ? 'Processing files…' : 'Drag and drop documents here'}
      </p>
      <p id="upload-limits" className="mt-1 text-xs text-slate-600">PDF, TXT or CSV · Up to {maxUploadFiles} files, 10 MiB each</p>
      <input
        ref={input}
        type="file"
        accept=".pdf,.txt,.csv"
        multiple
        hidden
        disabled={disabled}
        onChange={event => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          if (files.length) onFiles(files)
        }}
      />
      <button type="button" className="button-secondary mt-3 min-h-9 py-1.5" disabled={disabled}
        aria-describedby="upload-limits" onClick={() => input.current?.click()}>
        Browse files
      </button>
    </div>
  )
}
