import type { AnalysisResult, Finding, NarrativeFinding } from '@workbench/shared'

function Evidence({ finding }: { finding: Finding }) {
  const classification = finding.classification === 'extracted_fact' ? 'Extracted fact' : 'Interpretation'
  return (
    <div className="mt-1 text-xs text-stone-600">
      <span>{classification} · {finding.verification === 'verified' ? 'Citation matched' : 'Unverified'}</span>
      {finding.evidence.length > 0 && (
        <details className="mt-1">
          <summary className="cursor-pointer">Sources ({finding.evidence.length})</summary>
          {finding.evidence.map(source => (
            <blockquote key={JSON.stringify([source.chunkId, source.quote])} className="my-2 border-l-2 border-teal-200 pl-2">
              <p className="font-semibold">
                {source.filename} · #{source.documentId} · {source.reference
                  ? `${source.reference.kind} ${source.reference.number}` : 'Location unavailable'}
              </p>
              <p className="whitespace-pre-wrap wrap-anywhere">{source.quote}</p>
            </blockquote>
          ))}
        </details>
      )}
    </div>
  )
}

function Findings({ title, items }: { title: string; items: NarrativeFinding[] }) {
  return (
    <section>
      <h4 className="font-semibold">{title}</h4>
      {items.length ? (
        <ul className="mt-1 divide-y divide-stone-200">
          {items.map((item, index) => (
            <li className="py-2" key={index}>
              <p>{item.text}</p>
              <Evidence finding={item} />
            </li>
          ))}
        </ul>
      ) : <p className="mt-1 text-stone-600">None reported.</p>}
    </section>
  )
}

export function AnalysisReport({ result }: { result: AnalysisResult }) {
  const names = new Map(result.documentSummaries.map(document => [document.documentId, document.filename]))
  return (
    <article className="mt-4 space-y-5 border-t border-stone-200 pt-4 text-sm wrap-anywhere">
      <header>
        <h3 className="text-base font-semibold">Consolidated summary</h3>
        <p className="text-xs text-stone-600">{result.mode === 'mock' ? 'Mock mode' : 'OpenAI'} · Analysis #{result.id}</p>
        <p className="mt-2 whitespace-pre-wrap">{result.consolidatedSummary.text}</p>
        <Evidence finding={result.consolidatedSummary} />
      </header>
      <section>
        <h4 className="font-semibold">Document summaries</h4>
        <ul className="divide-y divide-stone-200">
          {result.documentSummaries.map(document => (
            <li className="py-2" key={document.documentId}>
              <p className="font-medium">{document.filename} · #{document.documentId}</p>
              <p className="mt-1">{document.summary.text}</p>
              <Evidence finding={document.summary} />
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h4 className="font-semibold">Comparison</h4>
        {result.comparisonTable.length ? (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left">
              <thead><tr className="border-b border-stone-200"><th scope="col" className="py-2 pr-2">Field</th><th scope="col">Document values</th></tr></thead>
              <tbody>
                {result.comparisonTable.map((row, index) => (
                  <tr key={index} className="border-b border-stone-200 align-top">
                    <th scope="row" className="py-2 pr-2 font-medium">{row.field}</th>
                    <td className="py-2">
                      <p className="capitalize">{row.relationship}</p>
                      {row.values.map(value => (
                        <p key={value.findingId}>{names.get(value.documentId)} (#{value.documentId}) · {value.value}</p>
                      ))}
                      <Evidence finding={row} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="mt-1 text-stone-600">No comparable fields reported.</p>}
      </section>
      <Findings title="Discrepancies" items={result.discrepancies} />
      <Findings title="Missing information" items={result.missingInformation} />
      <Findings title="Insights" items={result.insights} />
      <section>
        <h4 className="font-semibold">Key-value extraction</h4>
        {result.keyValueExtraction.length ? (
          <ul className="divide-y divide-stone-200">
            {result.keyValueExtraction.map(fact => (
              <li className="py-2" key={fact.id}>
                <p><strong>{fact.key}</strong> · {fact.value}</p>
                <p className="text-xs text-stone-600">{names.get(fact.documentId)} · #{fact.documentId}</p>
                <Evidence finding={fact} />
              </li>
            ))}
          </ul>
        ) : <p className="mt-1 text-stone-600">No fields extracted.</p>}
      </section>
      <section>
        <h4 className="font-semibold">Warnings and limitations</h4>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-stone-600">
          {result.warnings.map(warning => <li key={warning}>{warning}</li>)}
        </ul>
      </section>
    </article>
  )
}
