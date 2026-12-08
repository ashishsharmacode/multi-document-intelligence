import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { loadEnvFile } from 'node:process'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { mockProvider } from './ai-providers/mock.js'
import { createOpenAIProvider } from './ai-providers/openai.js'
import { createApp } from './app.js'

const root = fileURLToPath(new URL('../../', import.meta.url))
try {
  loadEnvFile(resolve(root, '.env'))
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
}

const config = z.object({
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_PATH: z.string().min(1).default('./data/workbench.sqlite'),
  AI_MODE: z.enum(['mock', 'openai']).default('mock'),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().min(1).default('gpt-4.1-mini'),
}).parse(process.env)

const { AI_MODE, OPENAI_API_KEY, OPENAI_MODEL } = config
if (AI_MODE === 'openai' && !OPENAI_API_KEY?.trim()) {
  throw new Error('OPENAI_API_KEY is required when AI_MODE=openai.')
}

const databasePath = config.DATABASE_PATH === ':memory:' ? ':memory:' : resolve(root, config.DATABASE_PATH)
if (databasePath !== ':memory:') mkdirSync(dirname(databasePath), { recursive: true })
const db = new DatabaseSync(databasePath)
const provider = AI_MODE === 'openai' && OPENAI_API_KEY
  ? createOpenAIProvider(OPENAI_API_KEY.trim(), OPENAI_MODEL)
  : mockProvider

createApp(db, provider).listen(config.API_PORT, '127.0.0.1', () => {
  console.log(`Workbench API running at http://127.0.0.1:${config.API_PORT} (${AI_MODE})`)
})
