# Implementation Roadmap

## Status key

- **Implemented locally:** code and focused tests exist in this repository.
- **Unverified:** requires a hosted development environment, provider setup, or end-to-end testing.
- **Not implemented:** no active application implementation is present.

## Current foundation

| Area | Status |
|---|---|
| Expo mobile/web UI and custom tab navigation | Implemented locally |
| Supabase email/password auth, verification, OAuth/PKCE, and session handling | Implemented locally; provider configuration and device flows unverified |
| Auth-bound profile reads/updates and profile recovery RPC | Implemented locally; live RLS behavior unverified |
| Private PDF/DOCX upload, metadata, extraction queue, and reviewed-profile flow | Implemented locally; hosted Storage isolation and live AI processing unverified |
| OpenRouter extraction and deterministic local fallback | Implemented locally; live provider behavior unverified |
| Job-source adapters, normalization, eligibility, and rule-based ranking | Implemented locally; live provider availability and result quality unverified |
| Personalized recommendation queue, automatic preference refresh, per-user snapshot replacement, and Discover paging | Implemented locally; hosted queue/RLS/concurrency and web/native flows unverified |
| Supabase SQL/Storage policy tests | Present; not equivalent to hosted validation |
| Worker hosting, monitoring, backups, and alerting | Not configured |

The owner reports that production has received `20261221221200_resume_processing_worker.sql`, `20261221234000_personalized_job_recommendations.sql`, and `20261222002000_profile_recovery_rpc.sql`. Do not reset the project or rerun migrations. The hosted schema, policies, and preservation of the existing account and resume were not independently inspected in this repository session.

## Remaining work

1. Verify migration history, RLS/grants, Storage configuration, and account/resume preservation through approved read-only checks.
2. Verify OAuth, resume upload and worker completion, queue retries, recommendations, and cross-user denial with synthetic accounts in a dedicated development environment.
3. Decide and implement embedding/vector search before describing matching as semantic.
4. Add evidence-aware skill gaps, verified learning resources, and database-backed personalized roadmaps; replace Home/Roadmap mock data.
5. Add a curated interview knowledge base and grounded RAG practice only when separately scoped.
6. Configure worker hosting, operational monitoring, backup/restore, privacy/deletion workflows, and release runbooks.
7. Approve any production cutover separately; do not migrate historical Firebase identities or data.

Run local checks from each workspace: `frontend/` uses `npm run lint`, `npx tsc --noEmit`, and `npm test`; `backend/` uses `npm test` (TypeScript build plus Node tests). These checks do not prove live service behavior.
