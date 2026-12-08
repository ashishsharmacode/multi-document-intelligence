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
- `backend/` contains the Express API, text extraction, SQLite persistence and AI adapter. SQLite stores filenames, formats and extracted text. Original uploads are processed in memory.
- `shared/` contains TypeScript API contracts, Zod schemas and request limits.
- `sample-documents/` contains synthetic fixtures in all three formats.

Send up to 10 files per request to `POST /api/documents/upload` using multipart form field `files`. Each file can be up to 10 MiB (10,485,760 bytes). The response lists each filename, processing status, stored metadata and warnings or a processing error. Valid files are saved even if another file fails. Temporary copies are removed when the request finishes.

The workbench supports text-based PDFs and UTF-8 TXT and CSV. It stores chunks with one-based PDF page, CSV record, or TXT line references. CSV record numbers count nonempty records, including the header when present. PDF pages without extractable text are reported, and PDFs that require OCR fail when no text can be extracted. Each document is limited to 500,000 extracted characters and 2,000 chunks of up to 1,800 characters each. PDFs also have a 250-page limit. Documents that exceed a limit are rejected in full.

Remove a document from the dashboard or call `DELETE /api/documents/:id`. Removal clears its extracted content from the workspace. Saved analysis reports retain the source quotations copied into those reports.

## AI analysis

Select documents and enter a custom instruction. The engine extracts structured facts independently for each document. It then compares the verified extracted facts across the selection. The report contains summaries, comparison rows, discrepancies, missing information, insights, and evidence. Citations identify the document, chunk, filename, and available page, row, or line location. A citation matches only if the quote appears in its cited chunk. Extracted values also need a verbatim match, and empty or invalid evidence leaves findings unverified. A matched citation does not validate an interpretation.

Create a report with `POST /api/analyses` and a JSON body such as `{"documentIds":[1,2],"instruction":"Compare renewal dates and fees."}`. Fetch the saved report with `GET /api/analyses/:id`. The original `POST /api/analysis` route still accepts a `question` field.

Mock mode is the default and requires no credentials. It uses keyword matching, labelled fields, CSV headers, and simple extraction patterns. It can miss unlabelled entities and nuanced comparisons. For OpenAI mode, set `AI_MODE=openai`, `OPENAI_API_KEY`, and optionally `OPENAI_MODEL` in the root `.env`, then restart the API. The default model is `gpt-4.1-mini`. Enable this mode only for documents approved for external processing.

Each extraction reviews up to 24 selected chunks and 6,000 characters per document. A warning identifies any document that could only be partially reviewed. The comparison receives structured facts and document metadata. OpenAI calls time out after 20 seconds each, and the analysis has a 60-second deadline. Completed reports and their document selections are saved in SQLite.
