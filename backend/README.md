# CareerNova Worker

This workspace contains the trusted Node.js 22 worker and shared job-source and resume-processing logic. It does not currently expose an HTTP server or REST routes.

## Worker

`src/worker/index.ts` starts the resume and personalized-recommendation workers together. Both poll Supabase processing queues and use server-side Supabase credentials. Resume extraction additionally requires the OpenRouter API key.

If `backend/.env` does not exist, create it from `.env.example`; otherwise merge the required development-only values without overwriting existing credentials. Then run:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm run worker
```

Never put the service-role key or AI-provider key in the Expo app, source control, or client-visible logs. The worker must be hosted as a continuously running trusted process; this repository does not configure hosting, monitoring, or alerting.

## Tests

Run `npm test` from this directory. It builds TypeScript and runs the provider, normalization, matching, resume-worker, and recommendation-worker tests. Supabase SQL and local-only integration tests are under `../supabase/tests/`; they do not prove hosted-project behavior.
