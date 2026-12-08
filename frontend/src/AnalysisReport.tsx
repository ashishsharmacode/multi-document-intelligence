import { useId, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import type { AnalysisResult, EvidenceReference, Finding, NarrativeFinding } from '@workbench/shared'
import { Badge, Spinner } from './components/Status.js'

function sourceLabel(source: EvidenceReference) {
  const location = source.reference
  return `${source.filename} · ${location ? location.kind[0].toUpperCase() + location.kind.slice(1) + ' ' + location.number : 'Location unavailable'}`
}

function Evidence({ finding, documentName }: { finding: Finding; documentName?: string }) {
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={finding.classification === 'extracted_fact' ? 'success' : 'info'}>
          {finding.classification === 'extracted_fact' ? 'Extracted fact' : 'AI interpretation'}
        </Badge>
        <Badge tone={finding.verification === 'verified' ? 'neutral' : 'pending'}>
          {finding.verification === 'verified' ? 'Citation matched' : 'Unverified'}
        </Badge>
      </div>
      {finding.evidence.length ? (
        <ul className="space-y-1.5">
          {finding.evidence.map(source => (
            <li key={JSON.stringify([source.chunkId, source.quote])}>
              <details className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <summary className="cursor-pointer text-xs font-semibold text-indigo-900 wrap-anywhere">{sourceLabel(source)}</summary>
                <blockquote className="mt-2 border-l-2 border-indigo-200 pl-2 text-xs leading-relaxed whitespace-pre-wrap text-slate-700 wrap-anywhere">{source.quote}</blockquote>
              </details>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-slate-600">{documentName ? `${documentName} · ` : ''}No supporting quotation reported.</p>}
    </div>
  )
}

function Narrative({ finding, documentName }: { finding: NarrativeFinding; documentName?: string }) {
  return <>
    <p className="leading-relaxed whitespace-pre-wrap wrap-anywhere">{finding.text}</p>
    <Evidence finding={finding} documentName={documentName} />
  </>
}

function Findings({ items, empty, names }: {
  items: (NarrativeFinding & { documentId?: number })[]
  empty: string
  names: Map<number, string>
}) {
  if (!items.length) return <EmptyTab>{empty}</EmptyTab>
  return (
    <ul className="grid gap-3 lg:grid-cols-2">
      {items.map((item, index) => (
        <li key={index} className="min-w-0 rounded-xl border border-slate-200 p-4">
          <Narrative finding={item} documentName={item.documentId === undefined ? undefined : names.get(item.documentId)} />
        </li>
      ))}
    </ul>
  )
}

function EmptyTab({ children }: { children: ReactNode }) {
  return <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-5 text-sm text-slate-600">{children}</p>
}

const tabs = ['Overview', 'Comparison Table', 'Discrepancies', 'Missing Information', 'Key Facts', 'Document Sources'] as const

export function AnalysisReport({ result }: { result: AnalysisResult }) {
  const [active, setActive] = useState(0)
  const [copyStatus, setCopyStatus] = useState('')
  const tabId = useId()
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const names = new Map(result.documentSummaries.map(document => [document.documentId, document.filename]))
  const sourceGroups = new Map<number, EvidenceReference[]>()
  for (const source of result.sources) {
    const group = sourceGroups.get(source.documentId) ?? []
    group.push(source)
    sourceGroups.set(source.documentId, group)
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    setActive(next)
    tabRefs.current[next]?.focus()
  }

  async function copy() {
    setCopyStatus('')
    try {
      await navigator.clipboard.writeText(JSON.stringify(result, null, 2))
      setCopyStatus('Results copied.')
    } catch {
      setCopyStatus('Could not copy results. Check your browser’s clipboard permissions and try again.')
    }
  }

  const panels: ReactNode[] = [
    <div className="space-y-5">
      <section>
        <h3 className="mb-2 font-semibold">Consolidated summary</h3>
        <Narrative finding={result.consolidatedSummary} />
      </section>
      <section>
        <h3 className="mb-2 font-semibold">Document summaries</h3>
        <div className="grid gap-3 lg:grid-cols-2">
          {result.documentSummaries.map(document => (
            <article className="min-w-0 rounded-xl border border-slate-200 p-4" key={document.documentId}>
              <h4 className="mb-1 font-semibold wrap-anywhere">{document.filename}</h4>
              <Narrative finding={document.summary} documentName={document.filename} />
            </article>
          ))}
        </div>
      </section>
      {result.insights.length > 0 && <section>
        <h3 className="mb-2 font-semibold">Insights</h3>
        <Findings items={result.insights} empty="No insights reported." names={names} />
      </section>}
      {result.warnings.length > 0 && <section className="rounded-xl border border-amber-100 bg-amber-50/70 p-4">
        <h3 className="font-semibold text-amber-950">Warnings and limitations</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-amber-950">
          {result.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
        </ul>
      </section>}
    </div>,
    result.comparisonTable.length ? (
      <div className="overflow-x-auto rounded-xl border border-slate-200" tabIndex={0} role="region" aria-label="Scrollable comparison table">
        <table className="w-full min-w-sm border-collapse text-left">
          <thead className="bg-slate-50 text-slate-700">
            <tr>
              <th scope="col" className="px-4 py-3">Field</th>
              <th scope="col" className="px-4 py-3">Relationship</th>
              <th scope="col" className="px-4 py-3">Document values and evidence</th>
            </tr>
          </thead>
          <tbody>
            {result.comparisonTable.map((row, index) => (
              <tr key={index} className="border-t border-slate-200 align-top">
                <th scope="row" className="max-w-38 px-4 py-3 font-semibold wrap-anywhere">{row.field}</th>
                <td className="px-4 py-3 capitalize">{row.relationship}</td>
                <td className="min-w-42 px-4 py-3">
                  {row.values.map(value => (
                    <p className="mb-1 wrap-anywhere" key={value.findingId}>
                      <strong>{names.get(value.documentId) ?? `Document #${value.documentId}`}</strong> · {value.value}
                    </p>
                  ))}
                  <Evidence finding={row} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : <EmptyTab>No comparable fields were reported.</EmptyTab>,
    <Findings items={result.discrepancies} empty="No discrepancies were reported in the reviewed evidence." names={names} />,
    <Findings items={result.missingInformation} empty="No missing information was reported in the reviewed evidence." names={names} />,
    result.keyValueExtraction.length ? (
      <ul className="grid gap-3 lg:grid-cols-2">
        {result.keyValueExtraction.map(fact => (
          <li key={fact.id} className="min-w-0 rounded-xl border border-slate-200 p-4">
            <p className="text-xs text-slate-600 wrap-anywhere">{names.get(fact.documentId) ?? `Document #${fact.documentId}`}</p>
            <p className="mt-1 font-semibold wrap-anywhere">{fact.key}</p>
            <p className="mt-1 whitespace-pre-wrap wrap-anywhere">{fact.value}</p>
            <Evidence finding={fact} documentName={names.get(fact.documentId)} />
          </li>
        ))}
      </ul>
    ) : <EmptyTab>No key facts were extracted.</EmptyTab>,
    sourceGroups.size ? (
      <div className="grid gap-3 lg:grid-cols-2">
        {[...sourceGroups].map(([id, sources]) => (
          <section key={id} className="min-w-0 rounded-xl border border-slate-200 p-4">
            <h3 className="font-semibold wrap-anywhere">{names.get(id) ?? `Document #${id}`}</h3>
            <ul className="mt-2 space-y-2">
              {sources.map(source => (
                <li key={JSON.stringify([source.chunkId, source.quote])}>
                  <details className="rounded-lg bg-slate-50 px-3 py-2">
                    <summary className="cursor-pointer text-xs font-semibold text-indigo-900 wrap-anywhere">{sourceLabel(source)}</summary>
                    <p className="mt-2 text-xs text-slate-600">Chunk {source.chunkId}</p>
                    <blockquote className="mt-1 text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere">{source.quote}</blockquote>
                  </details>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    ) : <EmptyTab>No source quotations were reported.</EmptyTab>,
  ]

  return (
    <section className="panel" aria-labelledby="results-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="results-heading" className="section-title">Analysis results</h2>
          <p className="mt-1 text-sm text-slate-600">Report #{result.id} · {result.mode === 'mock' ? 'Mock AI' : 'OpenAI'}</p>
        </div>
        <button className="button-secondary" type="button" onClick={() => void copy()}>Copy Results</button>
      </div>
      <p role="status" className={copyStatus ? 'mt-2 text-sm text-slate-700' : 'sr-only'}>{copyStatus}</p>
      <div className="mt-4 flex flex-wrap gap-1 border-b border-slate-200" role="tablist" aria-label="Analysis results">
        {tabs.map((tab, index) => (
          <button
            key={tab} ref={element => { tabRefs.current[index] = element }}
            id={`${tabId}-tab-${index}`} type="button" role="tab" aria-controls={`${tabId}-panel-${index}`}
            aria-selected={active === index} tabIndex={active === index ? 0 : -1}
            onClick={() => setActive(index)} onKeyDown={event => navigate(event, index)}
            className={`border-b-2 px-3 py-2.5 text-xs font-semibold sm:text-sm ${active === index ? 'border-indigo-600 text-indigo-800' : 'border-transparent text-slate-600 hover:text-indigo-800'}`}
          >{tab}</button>
        ))}
      </div>
      {panels.map((panel, index) => (
        <div key={tabs[index]} id={`${tabId}-panel-${index}`} aria-labelledby={`${tabId}-tab-${index}`} role="tabpanel"
          hidden={active !== index} tabIndex={0} className="pt-4 text-sm">
          {active === index && panel}
        </div>
      ))}
    </section>
  )
}

export function ReportPlaceholder({ analyzing }: { analyzing: boolean }) {
  return (
    <section className="panel" aria-labelledby="results-heading" aria-busy={analyzing}>
      <h2 id="results-heading" className="section-title">Analysis results</h2>
      <p role="status" className="mt-4 flex min-h-22 items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-sm text-slate-600">
        {analyzing && <Spinner />}
        {analyzing ? 'Reviewing sources and preparing your report…' : 'Run an analysis to see the report and supporting sources here.'}
      </p>
    </section>
  )
}
