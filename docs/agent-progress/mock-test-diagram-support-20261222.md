# Mock-Test Diagram Support (Slice 1) — 22 December 2026

## Summary

Added end-to-end support for optional diagrams (`diagramUrl`, `diagramSvg`, `diagramAlt`) on both mock-test **questions** and **options** (`A/B/C/D`). Changes are local and uncommitted in `/Users/mrblackghost/Work/Projects/aptus-adsense-preview`.

## Changed Files

- `src/lib/mock-test-diagrams.ts` — shared zero-import validator and sanitizer (`MAX_DIAGRAM_SVG_LENGTH = 32_768`, `sanitizeDiagramUrl`, `sanitizeDiagramSvg`, `resolveDiagramImageSrc`, `extractOptionalDiagramFields`, `pickSafeOptionalDiagramFields`).
- `prisma/schema.prisma` & `prisma/migrations/20261222120000_add_mock_question_diagrams/migration.sql` — additive nullable `TEXT` columns `diagramUrl`, `diagramSvg`, and `diagramAlt` on `MockQuestion` (options already live in `Json`).
- `src/lib/mock-tests.ts` & `src/lib/mock-test-importer.ts` — extended question/option types, allowed empty option `text` when a valid diagram is present, validated diagram fields strictly on import, and omitted absent keys on plain options.
- `src/lib/mock-test-store/snapshots.ts` — `toStoredQuestion` and `toSanitizedQuestion` use `pickSafeOptionalDiagramFields` for question and option diagrams. `toSanitizedQuestion` strips answers and explanations and exposes `allowsMultiple?: boolean` on `SanitizedMockQuestion`. The setup summary lives in `src/lib/mock-test-store/catalogue.ts`.
- `components/mock-tests/question-diagram.tsx` — `<img src=...>` renderer (zero `dangerouslySetInnerHTML`) inside `<span class="diagramFrame">` (`display: block` in `components/mock-tests/mock-tests.module.css`) so nesting inside `<button>`/`<span>` stays valid HTML5.
- `components/mock-tests/mock-test-practice.tsx` — renders question diagrams in practice and results views, option diagrams with accessible fallback `aria-label` when text is empty, and `ReviewOptionValue` showing diagrams for both diagram-only and text+diagram options.
- `deployment/frontend.Dockerfile` — added `COPY src/lib/mock-test-diagrams.ts ./src/lib/mock-test-diagrams.ts` for Docker build parity.
- `docs/MOCK_TEST_DATA_CONTRACT.md` — documented `diagramUrl`, `diagramSvg`, and `diagramAlt` fields and updated Section 7 item 1.
- `tests/mock-test-diagrams.test.ts` — regression tests for SVG/URL sanitization, importer validation, DB read sanitization, and SSR rendering.

## Key Design & Security Invariants

1. **Both image URL and compact inline SVG:** Prefer Cloudflare R2 (`https://files.hodivo.app/...`) via `diagramUrl` for cropped PDF figures to keep Postgres and `MockTestAttempt.questionSnapshots` small; allow inline `diagramSvg` up to 32,768 raw UTF-8 bytes for simple diagrams.
2. **SVG safety:**
   - Rendered strictly via `<img src="data:image/svg+xml;charset=utf-8,...">` (no `dangerouslySetInnerHTML`, no script execution, no `<defs>` ID collisions across questions).
   - Raw UTF-8 byte-size check runs _before_ stripping prolog/comments so oversized comments are rejected.
   - Blocks namespaced and animation elements (`script`, `foreignObject`, `iframe`, `object`, `embed`, `applet`, `meta`, `link`, `base`, `style`, `animate`, `set`, `animateTransform`, `animateMotion`).
   - Entity-decodes attribute values with bounds-checked `String.fromCodePoint`, blocks CSS escapes and unsafe URI schemes, and restricts `href`/`xlink:href`/`src`/`action`/`formaction`/`poster` and `url(...)` across `style` and all opening-tag presentation attributes (`fill`, `filter`, `clip-path`, `mask`, `stroke`, `marker-*`, `cursor`, `color-profile`, etc.) strictly to local `#fragment` references.
3. **URL safety:** Allows `https://`, root-relative `/...` (no `//`, no `..` or `%2e%2e` traversal), and `http://localhost` / `127.0.0.1` / `[::1]` strictly when `NODE_ENV` is `'development'` or `'test'`. Rejects credentials (including empty `https://@` and `https://:@`) and blocked aggregator hosts.
4. **Fail-closed reads, strict writes:** Imports use throwing `extractOptionalDiagramFields`; DB reads use non-throwing `pickSafeOptionalDiagramFields` so an invalid row omits only its diagram instead of returning 503 for an entire set.
5. **Frontend Docker parity:** `src/lib/mock-test-diagrams.ts` has zero backend/Prisma/fs imports so Next.js and `deployment/frontend.Dockerfile` stay free of Prisma.

## Review Findings Resolved

- **Daria (schema/infra review):** Capped `diagramSvg` at 32 KB, added bounds check in `decodeBasicEntities`, removed empty `catch` blocks, gated `localhost` strictly to `development`/`test`, added `COPY` line in `deployment/frontend.Dockerfile`.
- **AGY independent verifier:** Fixed XML-namespaced forbidden tags, `<set>`/`<animate>`, entity-encoded `style="url(...)"`, presentation-attribute external `url(...)`, `data:image/svg+xml`/`ftp:`/root-relative SVG refs, raw byte-size check before stripping, empty URL credentials, `/../` traversal, removed test-only `initialAttempt` prop, switched DB reads to fail-closed, reused `encodeSvgDataUri`, added `allowsMultiple` to `SanitizedMockQuestion`. Final recheck verdict: **PASS**.
- **Codex `gpt-6.1-terra` review:** Fixed `ReviewOptionValue` hiding diagrams on text+diagram options (`[P2]`) and changed `QuestionDiagram` root from `<div>` to `<span class="diagramFrame">` with `display: block` (`[P2]`) to prevent invalid HTML nesting and React hydration mismatches.

## Local Verification Status

- `prisma validate` & `prisma generate` (`v7.10.0`): passed.
- Local Docker migrations (`sh scripts/local-dev.sh setup`): applied `20261222120000_add_mock_question_diagrams` to both `127.0.0.1:55432` (primary) and `127.0.0.1:55433` (replica).
- Typechecks (`tsc --noEmit` & `tsc -p tsconfig.web.json --noEmit`), focused ESLint `--max-warnings=0`, and Prettier: passed.
- Non-DB unit/routing/SSR tests: `19/19` passed on final revision (`41/41` across broader non-DB suite before the final two `[P2]` fixes).
- Production rollout: **not run yet**. Before deploying API/worker, apply `20261222120000_add_mock_question_diagrams` to **both** Neon (`DATABASE_URL`) and `hodivo-slave-db` (`SLAVE_DATABASE_URL`) because `src/worker/sync-worker.ts` spreads `{ ...q }` on `mockQuestion.upsert`.

## Next Slice (Planned)

Build a separate offline Python CLI in `tools/mock-test-extractor/` (code only in Git; raw PDFs/pages/crops gitignored) using existing `pdfplumber` + `pypdfium2` + `pillow` and Vision AI to detect/crop figures, upload content-hashed images to R2 (`files.hodivo.app`), and emit ready-to-import JSON for `POST /api/admin/import-mock-tests`.
