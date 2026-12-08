# Multi-Document Intelligence Workbench

A local assessment app for comparing uploaded PDF, TXT, and CSV documents. Upload a batch, select documents, and enter an instruction. The workbench extracts facts, compares them across sources, and produces a report with inspectable citations. Default mock mode runs without an API key.

## Technology stack

| Layer | Technology |
| --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS |
| API and ingestion | Node.js 24, Express, Multer, Zod, `pdf-parse`, `csv-parse` |
| Persistence | SQLite via `node:sqlite` |
| Analysis | Deterministic mock provider or optional OpenAI Chat Completions provider |
| Tooling | npm workspaces, ESLint, Vitest, Supertest |

## Setup and execution

Use Node.js 24 and npm. If you use nvm, run `nvm use` at the repository root after installing Node 24. Create the local `.env` from the example on first setup.

```sh
npm ci
cp .env.example .env
npm run dev
```

Open the URL printed by Vite, normally `http://localhost:5173`. The backend binds to `127.0.0.1:3001` by default. Vite proxies `/api` to the backend. The default configuration creates the SQLite database on first start. If port 5173 is busy, run `WEB_PORT=4173 npm run dev` with preview stopped. For another port, add the matching origin to `CORS_ALLOWED_ORIGINS`.

To check the compiled app, build it and run the backend and frontend preview in separate terminals.

```sh
npm run build
npm run start -w backend
```

```sh
npm exec -w frontend -- vite preview
```

The preview normally listens on port 4173 and uses the same API proxy. Vite preview is intended for local verification.

### Environment variables

Copy [.env.example](.env.example) to the repository root as `.env`. Shell environment variables can override file values. Keep the key in the backend configuration environment.

| Variable | Default | Purpose |
| --- | --- | --- |
| `API_PORT` | `3001` | Express loopback port and Vite proxy target |
| `WEB_PORT` | `5173` | Vite development server port |
| `DATABASE_PATH` | `./data/workbench.sqlite` | SQLite path relative to the repository root, an absolute path, or `:memory:` for ephemeral data |
| `AI_MODE` | `mock` | `mock` for local deterministic analysis or `openai` for the external provider |
| `OPENAI_API_KEY` | Empty | Required only with `AI_MODE=openai` |
| `OPENAI_MODEL` | `gpt-4.1-mini` | Model used in OpenAI mode |
| `CORS_ALLOWED_ORIGINS` | HTTP origins on `localhost`, `127.0.0.1`, and `[::1]` at ports 5173 and 4173 | Comma-separated exact origins, with scheme and port and without paths or wildcards |

## Architecture and data flow

```mermaid
flowchart LR
    UI[React dashboard] --> API[Express API]
    API --> Upload[Validate and parse each upload]
    Upload --> DB[(SQLite chunks and reports)]
    API --> Select[Select relevant chunks per document]
    DB --> Select
    Select --> Extract[Provider extracts facts per document]
    Extract --> Check[Validate output and verify quotations]
    Check --> Compare[Provider compares verified facts]
    Compare --> Report[Validate and assemble report]
    Report --> DB
    Report --> UI
```

1. Multer receives files under the multipart field `files`. The backend validates upload metadata and the selected parser reads each file from a private temporary location. An individual file failure can leave the rest of the valid batch usable.
2. Each successful file produces ordered chunks with a one-based PDF page, CSV record, or TXT line reference. SQLite stores document metadata and extracted chunks. Temporary copies are removed after processing.
3. The analysis service selects up to 24 chunks and 6,000 characters per document using instruction keywords. The provider extracts facts separately for each source. Zod validates provider responses. For an extracted fact to be verified, the value must match a quotation in the cited chunk.
4. The comparison stage receives verified extracted facts and document metadata. The service resolves supporting references, marks unsupported findings as unverified, and persists the structured report. The dashboard displays summaries, comparisons, discrepancies, missing information, key facts and source quotations. **Copy Results** copies the full JSON, including evidence.

### Repository structure

| Path | Responsibility |
| --- | --- |
| `frontend/src/` | Dashboard, upload and selection controls, analysis report, typed API client |
| `backend/src/app.ts`, `backend/src/server.ts` | Express routes, middleware integration, environment and server startup |
| `backend/src/document-processors/`, `backend/src/middleware/` | Format-specific parsing, upload handling and API safeguards |
| `backend/src/services/`, `backend/src/ai-providers/` | Ingestion and two-stage analysis, mock and OpenAI adapters |
| `backend/src/repositories/` | SQLite schema initialization, parameterized queries and transactions |
| `shared/src/` | TypeScript contracts, validation schemas and request limits |
| `sample-documents/` | Fictional demonstration documents and smaller regression fixtures |

### Database schema

| Table | Columns and relationships |
| --- | --- |
| `documents` | `id` primary key, `name`, `type`, `mime_type`, `size_bytes`, `text` for older uploads, optional `removed_at` |
| `document_chunks` | Composite key `(document_id, chunk_index)`, extracted `content`, `reference_kind` and `reference_number`. The document foreign key supports cascading delete. |
| `analyses` | `id` primary key, `instruction`, provider `mode`, JSON `result`, `created_at` |
| `analysis_documents` | Composite key `(analysis_id, document_id)` linking reports to sources, with an index on `document_id`. Deleting a report cascades to its links. |

Removing a document clears its filename and extracted text, removes its chunks and dependent reports in one transaction, and keeps the removed ID reserved. Copies of reports tied to documents removed by earlier versions are retained.

## API endpoints

| Method and path | Request and response |
| --- | --- |
| `GET /api/health` | Service status and active AI mode |
| `GET /api/documents` | Metadata for active documents |
| `POST /api/documents/upload` | Multipart `files` field. Returns each file's processed or failed result, including warnings or an error. |
| `DELETE /api/documents/:id` | Removes the document and dependent reports, returns `204` |
| `POST /api/analyses` | JSON `documentIds` and `instruction`. Returns the saved structured analysis with `201`. |
| `GET /api/analyses/:id` | Returns a saved report or `404` |
| `POST /api/documents?name=FILE` | Legacy single-file upload using `application/octet-stream`, returns metadata with `201` |
| `POST /api/analysis` | Legacy analysis endpoint accepting `documentIds` and `question` |

Example analysis request, using IDs from the upload or document list.

```json
{
  "documentIds": [1, 2, 3],
  "instruction": "Compare company names, registration numbers, addresses and revenue. Flag missing licence information."
}
```

## Completed functionality and assumptions

- Batch upload, per-file status and errors, document selection and removal, and persisted results with expandable source evidence.
- Two-stage analysis with explicit extracted-fact and interpretation labels. A matched citation verifies the quoted text and the cited source. Reviewers still need to assess interpretations.
- Up to 10 files per batch, 10 MiB per file, and 102 MiB for the entire multipart request. Each document is limited to 500,000 extracted characters, 2,000 chunks of up to 1,800 characters each, and 250 pages for PDFs.
- Up to 10 selected documents and a 1,000-character instruction per run. OpenAI calls have a 20-second timeout and analysis has a 60-second deadline.
- The assessment assumes a single local workspace, text-based PDFs, and UTF-8 text and CSV. CSV references count parsed records, including the header when present. Source files and numerical values are considered input claims, without independent validation.

## Sample document walkthrough

All four demonstration documents are fictional and contain no customer, banking, or personal data.

| File | What it demonstrates |
| --- | --- |
| [application-form.pdf](sample-documents/application-form.pdf) | Text-based form for Alder Quill Systems Ltd with registration, address, licence, revenue and application date |
| [supporting-details.txt](sample-documents/supporting-details.txt) | Different company name, registration and address, with the licence field omitted |
| [financial-report.csv](sample-documents/financial-report.csv) | Revenue of `$405,000` versus `$420,000` in the PDF, plus expenses, assets and liabilities |
| [invalid-document.txt](sample-documents/invalid-document.txt) | Whitespace-only TXT that fails extraction while the other files can succeed |

1. Start the app in mock mode and drop all four files into the upload area.
2. Verify that the first three are ready and the whitespace-only file has an extraction error.
3. Select the three valid files and run the instruction shown in the API example.
4. Open **Comparison Table** and **Discrepancies** to review the conflicting company fields and revenue. Open **Missing Information** to see the missing licence finding for the supporting TXT. Expand the source quotations and use **Copy Results** to inspect the complete report.

## Automated testing

```sh
npm test
npm run typecheck
npm run lint
npm run build
```

Vitest runs the suite and Supertest exercises Express against isolated SQLite databases. Tests cover extraction, rejected files, chunk limits and provenance, assessment-sample discrepancies and missing fields, analysis request validation, and structured provider output with citation checks. They also cover API safeguards and document cleanup. Tests use mock or stubbed providers and require no OpenAI credentials.

## Known limitations and security considerations

- Mock mode uses keyword ranking and field patterns. It can miss synonyms, complex comparisons, and implicit facts. Selected context can omit relevant evidence. Missing-information findings describe the reviewed evidence rather than total absence.
- Image-only PDF pages require OCR, which is outside the current scope. Parsing and analysis run within the API request, with no background job queue.
- The API binds to loopback, uses Helmet and `Cache-Control: no-store`, checks allowed origins and hosts, and rate-limits requests per IP in memory. Equivalent in-flight analyses are rejected. These controls reset on restart and provide no user authentication or tenancy.
- Temporary upload names are generated independently of supplied filenames. Parsing runs in the API process without malware scanning or isolation. An abrupt process exit can leave temporary files.
- React renders source text and AI output as plain text. The OpenAI adapter separates the user instruction from untrusted source content and gives the model no tools. Prompt injection and misleading interpretations remain possible despite schema and citation checks.
- Vite exposes no client environment variables. OpenAI mode sends bounded excerpts to an external provider. Use only approved data. The local database is unencrypted, and removal cannot erase backups, clipboard copies, or externally submitted data. The app ships without authentication, built-in TLS, or access controls for reports.

## Productionisation strategy

The following are proposed improvements.

| Improvement | Implementation direction |
| --- | --- |
| Authentication and authorisation | Integrate an OIDC identity provider and enforce role- and resource-based access on API routes. Terminate TLS at a managed edge. |
| Tenant isolation | Scope every document, report and job to a tenant. Enforce ownership in queries and use database row-level security as a second boundary. |
| PostgreSQL | Introduce versioned migrations and pooled connections. Keep foreign keys and transactional deletion, and add tested backups and recovery. |
| Encrypted object storage | Store originals in private, tenant-scoped buckets with managed encryption keys, retention rules, and access-checked, short-lived download URLs. |
| Background workers and OCR | Queue uploads and analyses idempotently, isolate parsers, add malware scanning, retries and job status, and run OCR on image-only pages while retaining page coordinates and confidence. |
| Retrieval-based analysis | Add tenant-filtered keyword and vector retrieval. Rank evidence per document, evaluate coverage with labelled samples, and validate citations against stored sources. |
| Monitoring | Track latency, queue depth, parser failures, AI cost, and citation coverage. Use correlation IDs and exclude raw document content and credentials from logs. |
| Automated deployment | Run build, tests, and security checks in CI. Deploy immutable builds through staging with secret management, migration checks, smoke tests, and rollback. |

## AI development tools used

**Confirmed tool:** OpenAI Codex assisted with implementation, tests, sample preparation, documentation, and verification in this workspace. The app itself supports a deterministic mock provider and optional OpenAI runtime analysis.

**Candidate confirmation required.** Add any other AI tools used and describe the changes or outputs you personally reviewed.

## Candidate's architectural and implementation decisions

**Candidate confirmation required.** This table records decisions visible in the code. The candidate should confirm which decisions they made or adopted and add their own reasoning, alternatives, and trade-offs.

| Decision in the implementation | Rationale to review |
| --- | --- |
| npm workspaces with a shared TypeScript and Zod contract | Use one repository and a common input contract across the UI and API. |
| SQLite with chunk and report repositories | Keep local setup small while preserving provenance and transactional writes. |
| Separate extraction and comparison stages | Preserve per-document evidence through extraction and limit cross-document comparison to verified facts. |
| Deterministic mock provider behind the same interface as OpenAI | Make the demo and regression checks reproducible without credentials. |
| Synchronous, bounded request flow | Keep the assessment easy to run locally. Longer workloads motivate a queue and isolated workers. |
