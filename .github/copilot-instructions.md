# CareerNova Copilot Instructions

CareerNova: A Personalized Career Readiness and Recommendation Platform is a mobile-first student career app. The primary product focus is job discovery, resume-to-job semantic matching, and personalized recommendations; roadmaps and RAG interviews are supporting modules.

## Repository boundaries

- `frontend/` is the Expo/React Native/TypeScript workspace. Run its commands from that directory.
- `backend/` contains the trusted Supabase worker.
- Root `App.tsx` is a thin bridge only; do not put screens or business logic there.
- Preserve the frontend-only `.easignore` and `EAS_NO_VCS`/`EAS_PROJECT_ROOT` upload workflow because the Git root is above CareerNova.

## Approved stack

Use React Native, Expo, TypeScript, React Native Web, Supabase Auth, PostgreSQL, private Supabase Storage, and a trusted Node.js worker; use Realtime where needed. Supabase is the sole active backend. Do not add Firebase runtime dependencies, dual-backend support, identity linking, or imports of historical Firebase data. New users register with Supabase Auth. Reuse existing provider integrations, matching algorithms, resume parsing logic, and application code where appropriate. Production changes require separate approval.

Continue using the approved mobile stack, NLP, embeddings, semantic matching, weighted ranking, LLMs, RAG, and Greenhouse/Lever/Ashby/company career sources. Do not introduce the earlier FastAPI, ChromaDB, FAISS, LangChain, or Google Programmable Search proposal without an explicit decision.

Read `docs/PROJECT_CONTEXT.md` and `docs/IMPLEMENTATION_ROADMAP.md` before substantial work. Do not claim features or tests are complete without verifying them. Never put secrets in the Expo client; use Supabase RLS and server-side secret management.
