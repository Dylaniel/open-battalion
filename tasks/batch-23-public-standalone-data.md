# Batch 23 — standalone public repo (prose-free playable data from `git clone`)

> **Immediate priority (owner decision, 2026-12-26).** Runs ahead of Batch 18 (`21.24` paused cleanly on pushed branch `task-21.24-data`). Task state lives in [`tasks.md`](tasks.md); this file holds the full spec their briefs are written from.
>
> **Supersedes** the 2026-12-21 owner decision (*"All game data lives in the private repo. The public repo holds only code and a little made-up data for CI."*).

## Goal & data boundary (owner decision, 2026-12-26)

A clean `git clone` of `Dylaniel/warhammer-army-builder` runs wholly and accurately out of the box (`npm ci && npm run dev` or `npm run build && npm start`) with **zero runtime dependency** on `warhammerEditionData` and **zero verbatim Games Workshop rules prose**.

- **Safe and kept in the public repo (tracked in Git):** all 34 10th-edition faction files (1,778 units today) and `chapterOverlays.json`, including:
  - Unit identities: `id`, `name`, `faction`, `role`, sub-factions, detachments, `inPlayOnly`, `crucible`.
  - Full statlines and pricing: `stats` (incl. `invulnerableSave`), `basePoints`, `pointTiers`, `wargearPoints`, `weaponStep`, `armyMax`.
  - Full weapons: `id`, `name`, `type`, `range`, `attacks`, `ballisticSkill`/`weaponSkill`, `strength`, `armourPenetration`, `damage`, weapon keyword tags (`abilities: string[]`).
  - Full composition, wargear, and rules structure: `modelGroups`, `typeId`, `typeName`, `minQuantity`/`maxQuantity`, `equippedWargear`, `equippedCounts`, `wargearNames`, `wargearGroups`, `availableOptions`, `exclusiveWith`, `max`, `unitMax`, `limitModifiers`, `unitWargearGroups`, `unitWargearOptions`, `chapterOverlays.json` exclusions, and `[Crucible]` mechanical `effect` fields (`set`, `add`, `weaponIds`, `keywords`, `removeAbilities`). Every unit composition, model-size, wargear, limit, and points rule continues to be enforced identically.
  - **Full ability name lists** (and optional inferred `phase?: GamePhase[]` tags computed before prose stripping so Battle Mode phase grouping stays intact).
- **Strictly forbidden in the public repo:** all verbatim GW rules prose (`Ability.description`, `PickEffect.abilities[].description`, `DetachmentBonus.description` — currently 8,514 unit ability objects + 993 `[Crucible]` pick-effect ability objects across 34 files, and any non-empty `invulnerableSaveCondition` prose if present in future data), `raw-data/`, `.cat`/`.gst` catalogues, `stat-corrections.json`, `official_sources/`, and raw 11th-edition captures/faction packs.
- **Role of `Dylaniel/warhammerEditionData`:** private library of original data (BSData XML, print captures, 11th-edition sources, `stat-corrections.json`, and full verbatim parser output used by `print-check` and print audits) — never a runtime dependency to ferry information from.

**For every task:** logic changes ship Vitest tests next to the code (`AGENTS.md` §6). No new folders: reuse existing worktrees (`openforge-wt2`, `openforge-wt3`). Code/config/JSON changes go on a `task-*` branch through the review gate (and QA where marked).

**11th-edition alignment note:** Batch 23 does **not** start any 11th-edition work. When Batch 8 resumes (after owner go-ahead), 11th-edition data will follow this exact same private-library → prose-free public export boundary.

---

## Parked / stashed work before starting Batch 23

Checked across all 7 local worktrees on 2026-12-26: **zero uncommitted changes anywhere** — no `git stash` was needed (no empty stash created). Unfinished **21.24** work is safely preserved on its pushed branches:

| Repo / worktree | Branch @ SHA | Sync vs remote | Status |
|---|---|---|---|
| `warhammer-army-builder` | switched from `task-21.24-data` (`c0ec53b`) to `main` (`67a6c65`) | `task-21.24-data`: `0 / 0` with `origin/task-21.24-data` (24 ahead, 1 behind `origin/main`, 39 files changed) | Clean, parked |
| `warhammerEditionData-wt10` | `task-21.24-data` @ `e69aea7` | `0 / 0` with `origin/task-21.24-data` | Clean, parked |
| `openforge-wt` | `task-11.56-all-factions` @ `51e0313` | pushed | Clean, paused |
| `openforge-wt2` / `openforge-wt3` | detached @ `c0ec53b` / `9c72ea5` | — | Clean, free |
| `warhammerEditionData/warhammerEditionData` | `task-11.56-all-factions` @ `6150801` | pushed | Clean, paused |
| `warhammerEditionData-wt` | detached @ `41c6633` | — | Clean, paused |

*Note:* The two pre-existing entries in `git stash list` (`stash@{0}: filter-branch: rewrite`, `stash@{1}: WIP on main: d32a9f5 minor fix`) are from March 2026 and hold only old `.next` build files.

**Export source default:** `25.40` exports from `warhammerEditionData` `main` (current merged 10th-edition library data). When Batch 18 resumes and `task-21.24-data` merges, re-running `npm run export:public-data` updates the tracked prose-free public files as part of that merge.

---

## Tasks (`25.00`–`25.50`)

**Order:** `25.00` (design) → `25.10` (schema/UI) and `25.20` (exporter) in parallel once design is committed → `25.30` (guards/gitignore/config) → `25.40` (export + commit + clean-clone QA) → `25.50` (launch hygiene + docs sync).

### 25.00 Design: prose-free public unit data & repo boundary
*(Medium tier: dedicated design sub-agent; writes `tasks/taskImplDesign/25.00-public-prose-free-data.md` — never built by the same agent.)*

Settle before any code changes:
- Exact tracked public data path (keeping `src/data/factions-v3/` and `src/data/chapterOverlays.json` vs a separate folder like `src/data/public/`), and how `scripts/link-data.mjs` / `parse:bsdata` write full verbatim output exclusively to `warhammerEditionData/10th/` without colliding with tracked public files.
- Prose-free `Ability`, `PickEffect.abilities`, and `DetachmentBonus` representation: bare `string` name vs `{ name, phase? }` with `description` omitted/optional — keeping Battle Mode phase grouping working cleanly with zero GW prose.
- Exact `scripts/check-no-game-data.mjs` allow/deny contract: allow tracked prose-free unit JSON while hard-blocking any non-empty ability/rule `description`, `raw-data/`, `official_sources/`, `.cat`/`.gst`, `stat-corrections.json`, and 11th-edition raw sources/captures.
- Test/CI wiring (`src/utils/testRealData.ts`, `scripts/verify.mjs`, `vitest.config.mts`, `next.config.mjs`, `.agents/` guard paths) and how `data-audit` / `print-check` keep running against the private library.

### 25.10 Schema, types & prose-free ability UI
*(High tier: data shape and UI; review, then QA.)*

- Update `src/types/army.ts`, `src/data/unit.schema.json`, and `scripts/bsdata/schemaDrift.test.ts` per `25.00` so prose-free abilities (`Ability`, `PickEffect.abilities`, `DetachmentBonus`) allow omitting `description` (while remaining backward-compatible with full verbatim objects used by the private library/tests).
- Update `src/utils/resolveUnit.ts`, `src/utils/battleModeRules.ts`, `src/components/UnitAbilitiesSection.tsx`, and `src/components/BattleModeRuleCard.tsx` (and any other reader found in `25.00`) so prose-free abilities render cleanly as full ability name lists with no dangling `Name:` colons or filler prose (e.g. avoid spamming `"See datasheet for details."`), while preserving Battle Mode phase grouping via explicit `phase?: GamePhase[]`.
- Ensure composition, wargear, limit, and points logic remain completely unchanged and enforced.
- Ship Vitest tests covering prose-free unit abilities, Crucible pick-effect abilities, phase filtering in Battle Mode, and schema validation/drift.

### 25.20 Deterministic prose-free public data exporter & private-library decoupling
*(High tier: parser/pipeline; review, then script/data QA.)*

- Decouple `scripts/parse-bsdata.ts` so full verbatim 10th-edition output (`factions-v3/` + `chapterOverlays.json`) writes to the private `warhammerEditionData/10th/` library directly (or via explicit `--out`), never overwriting tracked prose-free public files.
- Add deterministic `scripts/export-public-data.ts` (`npm run export:public-data`) that reads the private library (`warhammerEditionData/10th/`), infers `phase` tags via `readPhases()` before dropping prose, strips all ability/rule `description` prose from unit `abilities`, `[Crucible]` `pickEffect.abilities`, and `detachmentBonuses`, preserves every stat, point tier, weapon, wargear group/option, `limitModifiers`, `unitMax`, `wargearPoints`, `weaponStep`, `armyMax`, `typeId`/`typeName`, `inPlayOnly`, `crucible` mechanical effect, and `chapterOverlays.json` entry, validates every unit against `unit.schema.json`, and asserts zero prose before writing deterministic JSON to the tracked public path.
- Ship Vitest tests (synthetic fixtures, no real data required) proving determinism, byte-stable formatting, zero description prose, preserved `phase` tags, and lossless preservation of every mechanical/composition/wargear field.

### 25.30 Prose-only `check-no-game-data`, `.gitignore`, bundler aliases & `agent-guard`
*(High tier: repo guardrails & security boundary; review, then adversarial script QA.)*

- Update `scripts/check-no-game-data.mjs` (and `check-no-game-data.test.ts`) to allow the tracked prose-free public dataset path **only** when every ability/rule object has no non-empty `description` prose (and no unexpected prose fields), while continuing to hard-block:
  - any file containing non-empty ability/rule `description` prose,
  - `raw-data/`, `official_sources/`, `.cat`/`.gst`, `stat-corrections.json`,
  - `11th/` raw sources, `faction-packs/`, and `SOURCE_SHAPES`.
- Update `.gitignore`, `next.config.mjs`, `vitest.config.mts`, `src/editions/tenth.ts`, `src/utils/testRealData.ts`, `scripts/verify.mjs`, and `scripts/agent-guard/` (rules + tests) so public clones load tracked prose-free data directly with zero `link:data` requirement, and retire the empty `src/data/fallback/` skeleton.
- Ship adversarial tests proving unstripped unit JSON, disguised filenames, UTF-16 JSON, and `stat-corrections.json` are still blocked while clean prose-free public files pass.

### 25.40 Export & commit prose-free 10th-edition dataset + clean-clone QA
*(High tier: public data commit & full runtime verification; review, then QA.)*

- Run `npm run export:public-data` against `warhammerEditionData` `main` and commit all 34 prose-free 10th-edition faction JSON files + `chapterOverlays.json` to the public repo.
- Run a comprehensive zero-prose scan across every committed public JSON file (confirm 0 non-empty ability/rule descriptions, 0 verbatim rules paragraphs).
- Prove on an **isolated clean `git archive` / clone** (with NO `warhammerEditionData` present and NO `npm run link:data`):
  - `npm ci` and `npm run verify` pass (`check-no-game-data --all` green, **0 skipped real-data tests**).
  - `npm run build` succeeds cleanly.
  - `data-audit` import/export round-trip passes over all 1,778 units.
  - Live browser QA (390×844 dark mode): Space Marines, Space Marine chapters (overlay exclusions applied), non-Space-Marine factions, a `[Crucible]` character, model-size & wargear limit enforcement, full ability name lists (no prose, no dangling colons), Battle Mode phase tabs, `localStorage` save/reload, and export/import all work cleanly with zero console errors.

### 25.50 Production launch hygiene & standalone docs sync
*(Medium tier: config/code hygiene + docs; review, then QA.)*

- Gate `Max Point Tester` (`src/data/units.json` in `src/editions/tenth.ts`) behind `process.env.NODE_ENV !== 'production'` (per 2026-12-14 owner decision in `tasks.md`) while keeping tests passing.
- Verify clean-clone `npm run build && npm start` binds `0.0.0.0` and honors `$PORT` (Cloud Run / Antigravity Apps readiness); evaluate/note whether `output: 'standalone'` is needed for the follow-up deployment task.
- Sync docs: `README.md`, `src/data/README.md`, `scripts/README.md`, `.agents/RUNBOOK.md`, and `.agents/AGENTS.md` to reflect the standalone `git clone` flow and private-library-only export workflow (and remove the stray empty local `src/data/units/` directory).
