# CareerNova Project Context

## Product

CareerNova is a mobile-first career companion for college students, graduates, and early-career candidates. Its primary focus is job discovery, resume-to-job matching, and personalized recommendations. Roadmaps and role/company interview practice are supporting modules. Match scores are relevance estimates, not hiring probabilities; resume gaps mean "not evidenced in this resume," not proof that the candidate lacks a skill.

## Approved architecture

- **Frontend:** Expo SDK 58, React Native, React Native Web, and TypeScript in `frontend/`.
- **Routing/state:** the active app uses `frontend/src/navigation/AppNavigator.tsx` with conditional screens and a bottom-tab state. It does not use Expo Router or a global state library.
- **Backend:** a trusted Node.js 22 process in `backend/`, using Supabase RPCs and two queue-polling workers. There is no active HTTP API server.
- **Platform:** Supabase Auth, PostgreSQL, private Supabase Storage, RLS, and server-only worker RPCs.
- **AI:** OpenRouter chat completions using `openrouter/free` for resume classification/extraction, with deterministic local parsing as fallback.
- **Job sources:** configured Greenhouse, Lever, and Ashby boards; Himalayas, Remote OK, Jobicy, Remotive; and India-gated JobsForce India, Active Vacancies, 101 Careers, eGig, and Remoshift.

Supabase is the sole active backend. No Firebase runtime, dual-backend mode, identity linking, or import of historical Firebase identities/data is supported. Existing Supabase account and resume data must be preserved.

## Frontend flow

`frontend/src/navigation/AppNavigator.tsx` observes Supabase Auth, handles email verification and OAuth callbacks, loads the current profile, and selects Home, Discover, Roadmap, or Profile. Services in `frontend/src/services/` handle authentication, profile recovery, private resume upload/review, recommendation reads/refresh, and location lookup.

- **Auth:** email/password, email verification, Google/GitHub OAuth through Supabase PKCE, persisted sessions, and sign-out.
- **Profile:** reads/updates the authenticated user's display name and job preferences; matching preference changes enqueue recommendation work through the existing profile trigger. Saving an employment-type-only change also calls the existing identity-bound refresh RPC because the current trigger fingerprint does not include that preference. Missing profiles can be recovered through `ensure_current_profile()`.
- **Resume:** validates PDF/DOCX and a 10 MiB limit, creates owner-bound metadata, uploads to private Storage, then queues extraction. The user can review/edit extraction results.
- **Discover:** reads only the current user's recommendation snapshots in 20-row pages, polls while work is pending, and supports search, filters, sorting, details, and application links.
- **Home/Roadmap:** currently use local mock/static data; task progress is not persisted.

## Backend and database

`backend/src/worker/index.ts` starts `ResumeProcessingWorker` and `RecommendationProcessingWorker`. Both poll Supabase queues. The resume worker downloads private objects, parses PDF/DOCX, validates extracted text, calls OpenRouter, and saves machine-extracted fields separately from reviewed fields. The recommendation worker reads the latest saved profile, fetches and normalizes provider listings, applies hard eligibility and rule-based weighted ranking, then atomically upserts that user's snapshots and removes stale ones after a complete source fetch. If sources partially fail, existing snapshots are retained and Discover reports incomplete results. The worker rechecks the profile after fetching and refetches if preferences changed during the request. Queue claims use leases, idempotency, bounded retries, and stale-claim fencing.

The schema and access controls are in `supabase/migrations/`:

- `profiles`: Supabase Auth UUID, display name, reviewed profile, preferences, and stats.
- `resumes`: owner-bound metadata, extraction/review fields, and active-resume state.
- `job_recommendations`: per-user job snapshots, match score, matched/missing skills, and reasons.
- `processing_jobs`: resume/recommendation queues, ownership, idempotency, retries, and leases.
- Private `resumes` Storage bucket with owner/path policies.
- RLS, narrow client grants, Auth/profile triggers, update timestamps, and worker-only queue RPCs.

The migrations must not be rewritten or replayed against a project that already has data. The owner reports these production migrations applied: `20261221221200_resume_processing_worker.sql`, `20261221234000_personalized_job_recommendations.sql`, and `20261222002000_profile_recovery_rpc.sql`. This repository session did not access the hosted project; its exact migration history and live policies remain independently unverified.

## Current implementation limits

- Matching is lexical/rule-based; embeddings, vector search, and semantic ranking are not implemented.
- Skill-gap analysis, generated/persisted roadmaps, learning-resource validation, and RAG interview workflows are not implemented.
- The Home and Roadmap screens are prototypes using mock/static data.
- Worker hosting, monitoring, backups, alerts, and production end-to-end validation are outside this repository's current configuration.
- Provider adapters and unit tests do not establish current live provider availability or terms compliance.
- No Supabase Realtime subscriptions are used; frontend screens poll queue status.
- `frontend/src/services/api.ts` remains an unreferenced legacy helper for `/jobs/recommend`; no matching HTTP endpoint exists in the backend. Its environment/API contract was retained during cleanup.

## Environment contracts

Frontend public settings: `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.

Trusted worker settings: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENROUTER_API_KEY`.

Never put worker secrets in Expo variables, source files, logs, or committed documentation. Populated `.env` files are local-only.

## Repository boundaries

- `frontend/` contains the mobile/web app and its Expo build setup.
- `backend/` contains shared job adapters, resume parsing/AI code, workers, and tests; it does not contain active REST controllers/routes.
- `supabase/` contains migrations and SQL/local integration tests.
- Root `App.tsx` is a thin bridge only.
- Preserve `frontend/.easignore` and the frontend-only EAS archive workflow.
- Do not connect to, alter, or decommission any hosted external resources without separate approval.
