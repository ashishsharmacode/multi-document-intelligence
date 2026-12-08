# Multi-Document Intelligence Workbench

Upload PDF, TXT, and CSV files, select up to 10 documents, and ask a question across them.

## Run locally

Use Node.js 24 and npm. If you use nvm, run `nvm use` from the repository root. Then run the following commands.

```sh
npm ci
cp .env.example .env
npm run dev
```

Open the URL printed by Vite, usually http://localhost:5173. Drop the files from `sample-documents/` onto the upload area, select the sources, and ask “When is the review milestone?” The API runs on port 3001 by default. Vite proxies requests under `/api` to Express.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the frontend and API with file watching |
| `npm test` | Run Vitest and Supertest against an in-memory SQLite database |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Check TypeScript project references and emit backend and shared outputs |
| `npm run build` | Compile the backend and shared package and bundle the frontend |

## Architecture

- `frontend/` contains the React, Vite and Tailwind interface for upload, document selection and analysis.
- `backend/` contains the Express API, text extraction, SQLite persistence and AI adapter. SQLite stores filenames, formats and extracted text. Multipart uploads use private temporary files during extraction.
- `shared/` contains TypeScript API contracts, Zod schemas and request limits.
- `sample-documents/` contains synthetic fixtures in all three formats.

Send up to 10 files per request to `POST /api/documents/upload` using multipart form field `files`. Each file can be up to 10 MiB (10,485,760 bytes). The response lists each filename, processing status, stored metadata and warnings or a processing error. Valid files are saved even if another file fails. Temporary copies are removed when the request finishes.

The workbench supports text-based PDFs and UTF-8 TXT and CSV. It stores chunks with one-based PDF page, CSV record, or TXT line references. CSV record numbers count nonempty records, including the header when present. PDF pages without extractable text are reported, and PDFs that require OCR fail when no text can be extracted. Each document is limited to 500,000 extracted characters and 2,000 chunks of up to 1,800 characters each. PDFs also have a 250-page limit. Documents that exceed a limit are rejected in full.

Remove a document from the dashboard or call `DELETE /api/documents/:id`. The operation clears its chunks and filename and deletes reports and links that used it, since those reports can contain source text. Reports tied to documents removed by an earlier version are retained. Deletion cannot retract copied output or external API submissions.

## AI analysis

Select documents and enter a custom instruction. The engine extracts structured facts independently for each document. It then compares the verified extracted facts across the selection. The report contains summaries, comparison rows, discrepancies, missing information, insights, and evidence. Citations identify the document, chunk, filename, and available page, row, or line location. A citation matches only if the quote appears in its cited chunk. Extracted values also need a verbatim match, and empty or invalid evidence leaves findings unverified. A matched citation does not validate an interpretation.

Create a report with `POST /api/analyses` and a JSON body such as `{"documentIds":[1,2],"instruction":"Compare renewal dates and fees."}`. Fetch the saved report with `GET /api/analyses/:id`. The original `POST /api/analysis` route still accepts a `question` field.

Mock mode is the default and requires no credentials. It uses keyword matching, labelled fields, CSV headers, and simple extraction patterns. It can miss unlabelled entities and nuanced comparisons. For OpenAI mode, set `AI_MODE=openai`, `OPENAI_API_KEY`, and optionally `OPENAI_MODEL` in the root `.env`, then restart the API. The default model is `gpt-4.1-mini`. Enable this mode only for documents approved for external processing.

Each extraction reviews up to 24 selected chunks and 6,000 characters per document. A warning identifies any document that could only be partially reviewed. The comparison receives structured facts and document metadata. OpenAI calls time out after 20 seconds each, and the analysis has a 60-second deadline. Completed reports and their document selections are saved in SQLite.

## Security controls and limitations

- The API binds to loopback. Helmet sets security headers, responses are marked `no-store`, and the API rejects unexpected browser origins and hostnames. The default origin allowlist is limited to loopback Vite dev and preview ports. Set `CORS_ALLOWED_ORIGINS` to a comma-separated list of exact HTTP or HTTPS origins if you change the frontend URL. CORS and hostname checks do not authenticate API callers.
- The API allows 120 requests per minute per IP and 12 analysis requests per minute per IP. Equivalent in-flight analyses share a duplicate check across both analysis routes. These controls are in-process and reset on restart. A reverse proxy can group clients under the same IP. Intentional reruns after completion are supported.
- Uploads are restricted to 10 files, 10 MiB each, with a 102 MiB cap on the multipart request. Filenames are sanitized and never used as filesystem paths. Temporary files use a private random directory and are removed after processing or request failure. An abrupt process stop can leave temporary files. The parsers run in the application process without malware scanning or isolation.
- The frontend renders filenames, quotations, and AI output as plain React text. Instructions are separated from untrusted document content in OpenAI requests. The model has no tools, and Zod and source checks constrain what can be reported as verified. Prompt injection and misleading interpretations can still occur. Treat model output as untrusted and inspect the sources.
- The OpenAI key is read only by the backend, and Vite exposes no client environment variables. Mock mode sends no document excerpts to OpenAI. OpenAI mode sends bounded source excerpts to an external provider and should be enabled only for approved data.
- This is a local assessment app. It has no authentication, user isolation, built-in TLS, or access controls for documents and reports. SQLite is not encrypted at rest. Logical deletion and SQLite's secure-delete setting do not erase backups, clipboard contents, or external copies.
