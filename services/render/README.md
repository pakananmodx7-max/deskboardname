# Class N Rendering Service

DOCX → PDF → page images with LibreOffice headless. No LLM, no database, nothing kept after a job.

- Installation on an Oracle VPS (ARM64 or AMD64): [`docs/smart-documents/rendering/DEPLOY_ORACLE_VPS.md`](../../docs/smart-documents/rendering/DEPLOY_ORACLE_VPS.md)
- HTTP contract and the browser client: `src/features/smart-documents/fidelity/rendering/http-renderer.ts`
- Local testing without Docker: `npm run render:local` from the repository root (binds to 127.0.0.1, no authentication)
- Fonts: [`fonts/README.md`](fonts/README.md) — none are committed

**Status: prepared, not installed on any VPS.**
