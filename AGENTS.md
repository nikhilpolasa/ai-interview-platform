# Engineering rules

- For candidate-facing UI, follow `docs/PRODUCT_DESIGN_STANDARD.md`; preserve the existing palette, readable typography, honest feature states and evidence/trust boundaries.

- Treat the local working tree, including untracked source, as authoritative. Inspect status before changes; preserve unrelated work, code and data. Do not reset, clean, migrate, install dependencies, commit or publish without task authorization.
- Discover files first; read targeted source. Exclude unrelated `finstack-*`, `logs/`, dependencies, generated output and secret files. Never print credentials, private resumes, transcripts or provider payloads.
- Follow `docs/PRODUCT_SPEC.md` for requirements, `docs/architecture/TARGET_ARCHITECTURE.md` for design and `docs/ROADMAP.md` for delivery order. `docs/architecture/AS_IS.md` is a dated audit, not a live implementation guarantee.
- Preserve useful Express/FastAPI/Prisma code. Prefer a modular platform backend and Python AI service; justify additional infrastructure with measured needs.
- Authenticate every private operation and scope database reads/writes to the authenticated owner. Treat resumes, job descriptions, answers, code and model output as untrusted data.
- Keep lifecycle policy deterministic and server owned. Validate runtime contracts; version schemas, prompts and rubrics. Commit state, events and job intent atomically; use idempotency and optimistic concurrency. Never hold database transactions during provider calls.
- Use additive, reviewed migrations with data audits, backfill plans and recovery steps. Enforce relational invariants in the database where possible.
- Require separate, revocable microphone, camera and recording consent. Provide text-only access. Never infer confidence, honesty, emotion, personality or competence from camera observations; exclude visual metrics from answer scores.
- Execute candidate code only in an isolated, resource-limited runner without application credentials or network access. Never execute it in API/AI processes.
- Bound uploads, model context, retries, execution time and cost. Redact logs; record correlation IDs, versions and operational metrics instead of content.
- Run relevant existing safe checks; distinguish source verification from runtime evidence. Report exact commands, failures, skipped checks and limits. Do not claim unrun tests or create implementation-mirroring tests for trivial changes.
- Keep documentation aligned with implemented behavior and explicit future scope. Finish only the authorized task; design approval is not authorization to implement.
- Run Architecture 3.0 gates in order as defined in `docs/ROADMAP.md`. Record the difference between source inspection, deterministic evidence, live-provider evidence and release qualification.
- Offer Practice, Mock Interview and Improve without exposing queue or provider controls to candidates. Preserve the six subject formats, hide assessment feedback until completion, pin the session policy and verify the Configure-to-feedback journey in Chromium.
- Default local qualification to `npm --prefix backend run dev:offline` and the disposable integration runner. Provider authorization must come from an operator, with explicit scope, expiry and enforced usage caps. Preserve reservations across restarts and fence uncertain dispatches from automatic retries.
- Measure queue, service, commit and browser stages separately. Route learning recommendations through saved evidence and versioned topic definitions. Deterministic tests establish workflow behavior. Live-provider quality and capacity require their own measurements.
