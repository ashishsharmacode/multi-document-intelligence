# Multi-Document Intelligence Workbench

Upload PDF, TXT, and CSV files, select up to 10 documents, and ask a question across them.

## Run locally

Use Node.js 24 and npm. If you use nvm, run `nvm use` from the repository root. Then run the following commands.

```sh
npm ci
cp .env.example .env
npm run dev
```

Open the URL printed by Vite, usually http://localhost:5173. Upload the files from `sample-documents/` and ask “When is the review milestone?” The API runs on port 3001 by default. Vite proxies requests under `/api` to Express.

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

The workbench supports text-based PDFs and UTF-8 TXT and CSV, with a 5 MiB limit per upload. The default mock mode ranks excerpts by question keywords and returns a source ID for each selected document. It runs locally without credentials.

OpenAI mode sends the question and up to the first 6,000 characters from each selected document to the configured model. To opt in for documents approved for external processing, set `AI_MODE=openai` and `OPENAI_API_KEY` in the root `.env`, then restart the API. `OPENAI_MODEL` defaults to `gpt-4.1-mini`.
