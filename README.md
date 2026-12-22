# CareerNova

CareerNova is a mobile-first career companion for students and early-career candidates. Its current product focus is authenticated profiles, private resume processing, and personalized job discovery. Roadmaps and interview practice are supporting product areas and remain prototypes.

## Architecture

- `frontend/` is the Expo, React Native, TypeScript, and React Native Web app.
- `backend/` contains the trusted Node.js worker for resume extraction and personalized recommendations.
- `supabase/` contains the PostgreSQL migrations and database/Storage tests.
- `frontend/src/navigation/AppNavigator.tsx` owns the current tab and auth-screen flow; navigation is not file-based.
- Supabase Auth, PostgreSQL, and private Supabase Storage are the only active application backend.
- No Firebase identity, profile, resume, or other historical data migration or dual-backend flow is supported.

See [Project Context](docs/PROJECT_CONTEXT.md) for the architecture and implementation boundaries, [Implementation Roadmap](docs/IMPLEMENTATION_ROADMAP.md) for verified status, and [Supabase Dashboard Setup](docs/SUPABASE_DASHBOARD_SETUP.md) for isolated development-project checks.

## Local setup

Use Node.js 22.13 or later. Install dependencies from each workspace:

```powershell
cd frontend
npm ci
cd ../backend
npm ci
```

Copy `frontend/.env.example` to `frontend/.env` only if a local file does not already exist; otherwise merge the required public Supabase settings. Set the worker-only values described in `backend/.env.example` in `backend/.env`. Never put a service-role key or AI provider key in the Expo app.

Start Expo Go:

```powershell
cd frontend
npm start
```

For a physical Android development build on the same Wi-Fi network:

```powershell
cd frontend
npm run start:dev-client
```

For a browser preview, run `npm run web` from `frontend/`. If local networking is blocked, use `npm run start:dev-client:tunnel`. A physical phone cannot load a Metro server bound to `localhost`.

Run the worker after configuring its server-side environment:

```powershell
cd backend
npm run worker
```

The worker polls both queues. It requires the Supabase URL, service-role key, and OpenRouter API key. Worker uptime and hosting are not configured by this repository.

## Checks

Run frontend commands from `frontend/`:

```powershell
npm run lint
npx tsc --noEmit
npm test
```

Run backend checks from `backend/`:

```powershell
npm test
```

`npm test` builds the TypeScript worker and runs its Node tests. Supabase SQL tests and local-only integration tests are in `supabase/tests/`; they do not prove hosted-project behavior.

## Supabase and data safety

The versioned migrations are under `supabase/migrations/`. The project owner reports that `20261221221200_resume_processing_worker.sql`, `20261221234000_personalized_job_recommendations.sql`, and `20261222002000_profile_recovery_rpc.sql` have been applied to production. This repository does not independently verify hosted state. Preserve the existing Supabase account and uploaded resume; do not reset the project or rerun migrations against it. Do not execute production database operations as part of local development.

New users register with Supabase Auth. Keep the Supabase publishable key in frontend configuration and keep service-role and AI-provider secrets on the trusted worker only. Do not commit populated `.env` files.

## EAS build boundary

The Git root may be above this project. Build only the frontend workspace and preserve its `.easignore` workflow:

```powershell
$env:EAS_NO_VCS="1"
$env:EAS_PROJECT_ROOT=(Resolve-Path .\frontend).Path
cd frontend
npx eas-cli@latest build --profile development --platform android --non-interactive
```
