import { maxInstructionLength } from '@workbench/shared'
import type { FormEvent } from 'react'
import { ErrorNotice, Spinner } from './Status.js'

const examples = [
  { label: 'Compare dates and fees', instruction: 'Compare the effective dates, renewal dates, fees, and payment terms. Flag any discrepancies.' },
  { label: 'Find obligations', instruction: 'Summarise each document’s obligations and deadlines. Identify where the requirements differ.' },
  { label: 'Check for missing details', instruction: 'Extract names, addresses, and licence details. Flag missing or inconsistent values by document.' },
]

export function AnalysisComposer({ instruction, selectedCount, disabled, analyzing, error, onChange, onSubmit }: {
  instruction: string
  selectedCount: number
  disabled: boolean
  analyzing: boolean
  error: string
  onChange: (value: string) => void
  onSubmit: () => void
}) {
  const canSubmit = !disabled && selectedCount > 0 && Boolean(instruction.trim())

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (canSubmit) onSubmit()
  }

  return (
    <section className="panel" aria-labelledby="analysis-heading">
      <h2 id="analysis-heading" className="section-title">Analysis</h2>
      <p className="mt-1 text-sm text-slate-600">Tell the workbench what to extract or compare.</p>
      <form onSubmit={submit} className="mt-5">
        <div className="flex items-baseline justify-between gap-2">
          <label htmlFor="instruction" className="text-sm font-semibold">Analysis instruction</label>
          <span id="instruction-limit" className="text-xs tabular-nums text-slate-600">{instruction.length} / {maxInstructionLength.toLocaleString('en-US')}</span>
        </div>
        <textarea
          id="instruction" rows={5} maxLength={maxInstructionLength} required value={instruction}
          disabled={analyzing} aria-describedby="instruction-limit"
          onChange={event => onChange(event.currentTarget.value)}
          className="mt-2 block min-h-35 w-full resize-y rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3 text-sm leading-relaxed placeholder:text-slate-500"
          placeholder="For example, compare renewal dates and flag any missing fees."
        />
        <p className="mt-4 text-xs font-semibold text-slate-700">Example prompts</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {examples.map(example => (
            <button type="button" key={example.label} disabled={analyzing}
              className="rounded-full border border-indigo-100 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 enabled:hover:bg-indigo-100 disabled:opacity-60"
              onClick={() => onChange(example.instruction)}>{example.label}</button>
          ))}
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
          <button type="submit" disabled={!canSubmit} className="button-primary">
            {analyzing && <Spinner />}
            {analyzing ? 'Analysing documents…' : 'Analyse Documents'}
          </button>
          <span className="text-xs text-slate-600">{selectedCount ? `${selectedCount} document${selectedCount === 1 ? '' : 's'} selected` : 'Select at least one document.'}</span>
        </div>
      </form>
      {error && <div className="mt-4"><ErrorNotice>{error}</ErrorNotice></div>}
    </section>
  )
}
