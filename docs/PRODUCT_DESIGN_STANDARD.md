# Aperture product design standard

Use one global Start Interview action in the application header. Practice and Mock Interview are goals in the existing configuration flow. Keep subject shortcuts within Overview and link saved assessments through My Interviews and Progress. Present preparation as progress, Ready as a separate screen and Start as the control that reveals the first question. Keep navigation outside the immersive room, preserve keyboard and normal-viewport access, and distinguish a saved answer from pending assessment. In reports, bring evidence and a relevant exercise forward and keep provenance details accessible on demand. See [the Architecture 3.0 decisions](architecture/TARGET_ARCHITECTURE.md#architecture-30-decision-records).

Apply this standard to all candidate-facing work. Preserve the existing React, typed API, durable state machine and authentication boundaries.

- Use the established forest green, sage, cream and warm neutrals. `frontend/src/design.css` defines the current shared foundations; introduce reusable patterns there, not isolated page-specific theme overrides.
- Make useful actions and saved work the visual priority. Use rows, editorial sections and split workspaces when appropriate; avoid decorative heroes and default card grids.
- Body text and controls target 16px or larger; secondary information normally uses 15px. Important information must not depend on small uppercase labels, low contrast, hover, color or animation.
- Write concrete, professional language. Remove slogans, invented personalization, repetitive motivation, internal milestone names and filler. Preserve material limitations once near the relevant decision, with audit details on demand.
- Use consistent spacing (4/8/12/16/24/32/48px), restrained radii (7px controls, 12px surfaces), clear headings and meaningful alignment. Use typography and composition rather than gradients or decorative clutter.
- Every control must navigate, change a supported configuration or perform an actual operation. Describe unavailable/experimental features accurately. Never present configured provider availability as inferred from a mode label.
- Backend options and validation own interview scope. Presets only populate supported form fields. Keep optional resume/JD context optional; do not silently change coaching, assessment or execution semantics.
- Dashboards use saved history/reports, never fabricated improvement, streaks or recommendations. Label the visible data window and sample size; scores across sessions are not normalized ability estimates.
- Reports distinguish observed answers, AI interpretations and untrusted browser results. Keep all evidence and provenance accessible. Move identifiers and prompt/rubric versions into expandable audit sections; never change aggregation or hide uncertainty to improve appearance.
- Preserve keyboard access, visible focus, semantic form labels, native dialogs, status announcements, reduced-motion behavior and text fallback. Tabs are appropriate only when keyboard interaction and panel relationships are implemented; do not imitate tabs with inert decorations.
- Verify layout in actual Chromium at desktop, 768px tablet and 390px mobile. Check focus, clipping, scrolling, long content, empty/error/loading states and persisted report refresh. Use deterministic providers and disposable PostgreSQL for mutation tests; never call paid providers for design verification.
- Browser SQL/code results remain untrusted. Do not weaken isolation, ownership, CSRF or execution availability for design convenience. Task 13 remains disabled.

For larger revisions, record findings, screenshots, behavioral tests, limitations and owner-review choices in [PRODUCT_UX_REVIEW](PRODUCT_UX_REVIEW.md). Do not describe a screen as visually verified unless its rendered output was inspected.
In interview setup, use clear selected indicators on goal, format and duration cards. Keep budget overrides, follow-up policy, categories and topic selection in Customize Interview. Reflect normalized settings and reviewed document status in a compact summary ahead of Prepare. Use native page scrolling, keep shell navigation reachable during scroll, and leave space below the header for focused controls. A suggested topic defines possible coverage. Show evidence and consent boundaries at the point where they apply.

