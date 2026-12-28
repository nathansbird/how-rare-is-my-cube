import { defineConfig } from 'vite'

// lets the solver's threads share one table; vercel.json sends the same two headers
const headers = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }

export default defineConfig({ server: { headers }, preview: { headers }, worker: { format: 'es' }, build: { target: 'es2022' } })
