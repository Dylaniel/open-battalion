# Batch 27 Handover — Resume from `28.10` after `2027-01-02T07:09:09Z` Quota Reset

Created `2027-01-01` after completing, merging, doc-syncing, archiving, and pushing **`28.00`** (`app a5aebf8` / archive `6dc35b5`, `data b4c0eec`), recording all three `2027-01-01` owner decisions (`21863c2`), cancelling the previous scheduled wakeup (`task-933`), and shutting down the swarm cleanly.

- **Remaining scope:** Batch 27 (`28.10`, `28.20`, `28.30`, `28.40`, `28.50` [`28.51`–`28.54`], `28.60`, `28.70`, `28.80`) **only**. Do **not** start Batch 28 (`29.00`–`29.10`) without explicit owner approval.
- **Task specs & owner decisions:** [`tasks/batch-8-11th-edition.md`](../../tasks/batch-8-11th-edition.md) *(filename preserved for existing references)*
- **Roadmap & global decisions:** [`tasks/tasks.md`](../../tasks/tasks.md)

## Starting Baseline (2027-01-01, verified clean)

- **App `open-battalion` `main`:** `21863c2` (+ this handover commit) — `28.00` merged at `a5aebf8`, archived at `6dc35b5`, decisions recorded at `21863c2`.
  - **Checks:** `npm run build` passed (`Stamped out\sw.js with version 42d806e885ca`), `doc-check.mjs sizes|refs|rules` all OK, CI green on `7fd3377` (zero `src/` changes in `28.00`).
  - **Worktrees** (`C:/Users/xboxl/projects/warhammerProject/`):
    - `open-battalion` — `main`, clean.
    - `open-battalion-wt-11th-edition`, `open-battalion-wt2`, `open-battalion-wt3` — detached, clean; **0 open task branches**.
- **Data `warhammerEditionData` `main`:** `b4c0eec` (`Merge task 28.00: 11th unit files and faction packs`; checker merged at `9664fbb`).
  - **Checks:** `check-11e.mjs --root .` exits `0` with **`differences: 0`** across all 30 factions / 1,299 units (`unit 1299; source match 5196; model count 3308; stat 8838; invulnerable save 1473; keyword 9189; weapon profile 6423; weapon characteristic 38538; ability 6335; rules text 6335; ruling 8`; report `4,777` items: `gap 2193`, `disagreement 1536`, `note 1048`, `pack-line-not-read 62`, `no-abilities 0`, `ruling-unused 0`). `check-11e.test.mjs` with `OPENFORGE_APP`: **`608/608 PASS`**.
  - **Worktrees:**
    - `warhammerEditionData/warhammerEditionData` — `main` (`b4c0eec`), clean.
    - `warhammerEditionData-wt-11th-edition` — detached (`b4c0eec`), clean.
    - `warhammerEditionData-wt10` — detached (`16e0806`), clean.
    - Merged branches `task-11.56-all-factions` and `task-11.56-checker` deleted locally and on `origin`.
- **10th print-check baseline on `main`:** `NEW 0, GONE 0, WAITING 0, accepted 1966`.
- **Known issues & parking lot:**
  - `tasks/known-issues.md`: holds the two pre-existing `[Crucible]` physical-book waiting entries (`20.10`, `20.20`).
  - `tasks/parking-lot.md`: holds the `27.10` entry.
  - Low `28.00` checker JSDoc comment routed to `28.30`: `check-11e-packs.mjs:712` still says `separated by 4+ spaces` while code checks `\s{2,}` per `FORMAT.md`.

## Owner Decisions Locked In (2027-01-01 — zero pre-`28.60` blockers)

1. **Battle Mode detachment rules & stratagems scheduled as `28.54`** — right after `28.53` and before `28.60`, reusing `28.20`'s data, `28.51`'s detachments, `28.52`'s enhancements, and `28.53`'s attachments.
2. **Prose-free public 11th playable data under `src/data/public/11th/` plus `28.80` optional Data Pack** — zero verbatim GW rules prose in the public repo (enforced by `scripts/check-no-game-data.mjs`, mirroring `designs/25.00-public-prose-free-data.md`) alongside `28.80`'s optional browser-local IndexedDB Data Pack import for full verbatim text.
3. **Autonomous QA without manual approval pauses** — never pause to ask for manual Chrome remote-debugging approval; run all available automated tests, SSR checks, data checks, and headless verification autonomously, and report honestly what was and wasn't verified in live Chrome.

## Remaining Ordered Task List (Batch 27 ONLY)

Move each primary task block (and its subtasks) from [`tasks/batch-8-11th-edition.md`](../../tasks/batch-8-11th-edition.md) into [`tasks/tasks.md`](../../tasks/tasks.md) when starting it (`of-git.mjs archive` reads tasks from `tasks.md`).

### Data phase (`28.10` → `28.30`; zero changes under `src/`, `FORMAT.md`-first)

1. **`28.10` Legends units** *(formerly `11.58`; Standard tier; review)*
   - Flag Legends in data and report using official chapter faction packs; mark not cross-checked only where no official card exists.
2. **`28.20` Detachments, enhancements, stratagems, army rules, allies** *(formerly `11.57`; High tier; review + data QA)*
   - Emit `11th/rules/<slug>.json` and `core.json` (256 detachments, 817 enhancements, 1,213 stratagems).
3. **`28.30` Final 11th data audit** *(formerly `11.59`; High tier)*
   - Resolve 68 `weapon-missing` items (29 units), 170 `wargear-option` items, parser review lows (`uniform` rules/tests), and the `28.00` low JSDoc note (`check-11e-packs.mjs:712`).

### App phase (`28.40` → `28.80`; 11th stays switched off until `28.60`)

4. **`28.40` Army-context scaling duplicate-unit pricing & ceiling checks** *(formerly `11.30`; High tier; review + QA)*
   - Pure `src/utils/armyPricing.ts` for MFM copy-bracket repricing in roster order plus paid wargear/enhancements; wire into pricing, ceiling checks, hydration, and `Copy #N` badges.
5. **`28.50` 11th army construction** *(formerly `11.40`; High tier; subtasks `28.51`–`28.54`)*
   - `28.51`: Multi-detachment schema, Battle Size presets & picker UI (`StoredArmy` bump).
   - `28.52`: Enhancements, `(Upgrade)` assignment, 11th composition warnings, and decoupling `allyRules` from 10th rules.
   - `28.53`: Muster-time `Leader`/`Support` attachments & MFM Allied Units.
   - `28.54`: Battle Mode detachment rules, stratagems & Leader/Enhancement display (prose-free fallback in public data; full text when present in local/Data Pack data).
6. **`28.60` 11th edition datasheet & wargear hydration** *(formerly `11.60`; High tier; review + QA)*
   - Wire full 11th hydration across all 30 factions (exporting prose-free `src/data/public/11th/` per the `2027-01-01` owner decision), verify carried-over `11.02`/`11.03`/`11.12`/`11.21`/`11.22` items, and flip `eleventh.selectable = true`.
7. **`28.70` Guided "Port to 11th Edition" & direct 10th-JSON → 11th import translator** *(formerly `11.70`; High tier; review + QA)*
   - Non-destructive translator (`src/utils/portToEleventh.ts`) mapping faction, battle size, units, wargear, and Warlord across 4 gap categories.
8. **`28.80` Optional browser-local IndexedDB Data Pack import** *(formerly `11.52`)*
   - Optional `dataPackStore.ts` / `dataPackImport.ts` for static builds loading full verbatim text locally.

### Closeout

- Run full `doc-check.mjs sizes|rules|refs`, `npm run verify` on `main`, and verify clean `git status` across all worktrees of both repos.
- Present the end-of-batch summary, walkthrough of `tasks/known-issues.md`, and proposal for Batch 28 (`29.00`–`29.10`) — do **not** start Batch 28.

## Operational Notes & Gotchas

- **Quota & models:** Gemini quota resets at **`2027-01-02T07:09:09Z` (2:09 AM EST)**. Always pass an explicit non-Heavy `model` on every `swarm{action:"add"}` (`Gemini Helium (High)` for complex builds, `Gemini Helium (Medium)` for focused reviews/QA to stretch quota, `Gemini Helium (Low)` for `monitor`). Claude 3rd-party quota previously returned `429 RESOURCE_EXHAUSTED` despite displaying `100%` — verify before relying on Claude models.
- **Branch hygiene for data repo:** Always `git cherry-pick` `FORMAT.md`-only commits onto a checker branch rather than merging a parser branch that contains regenerated `11th/factions/*.json`.
- **Windows / junction safety:** PowerShell 5.1 (`;`, never `&&`); write BOM-free UTF-8 commit message files ending `[Model: ...]` (subjects ≤ 72 chars); never delete through a Windows junction (`node_modules`, `raw-data`, `src/data/factions-v3`); never run `npm run build` while a dev server runs on port 3000.
- **Private data links & research docs:** Verify reused worktrees with `node scripts/link-data.mjs --status`. 11th research docs (`11th-open-questions-lookup.md`, `11.57-rules-survey.md`, `11.57-format-proposal.md`, `11.56-parser-readings.md`) are now on data `main` (`b4c0eec`).
- **Existing `24.01` rule:** If five auto compactions occur mid-batch, follow `.agents/ORCHESTRATOR.md` handover rule carrying only the remaining unfinished tasks from Batch 27.

## Starter Meta-Prompt (Ready to Paste at/after `2027-01-02T07:09:09Z`)

```text
/goal
/swarm

You are the OpenBattalion orchestrator (not a sub-agent). Read .agents/ORCHESTRATOR.md first, then tasks/tasks.md, tasks/batch-8-11th-edition.md, and docs/handovers/HANDOVER-2027-01-02-batch-27.md.

28.00 is complete, merged, doc-synced, archived, and pushed (app main 21863c2+, data main b4c0eec; check-11e exits 0 with 0 differences across 30 factions / 1,299 units). All three 2027-01-01 owner decisions are already locked in — zero owner check-ins are needed before Batch 27 finishes:
1. Battle Mode detachment rules & stratagems are scheduled as 28.54 (after 28.53, before 28.60).
2. Public 11th playable data is prose-free under src/data/public/11th/ (zero GW prose, enforced by scripts/check-no-game-data.mjs) plus 28.80 optional browser-local IndexedDB Data Pack for verbatim text.
3. Operate QA autonomously without pausing for manual Chrome remote-debugging approval; run all automated tests, SSR checks, data checks, and headless verification autonomously, and report honestly what was and wasn't verified in live Chrome.

Remaining scope (Batch 27 only): 28.10, 28.20, 28.30, 28.40, 28.50 (28.51–28.54), 28.60, 28.70, 28.80.

Start by checking live git/worktree status in both repos (of-git.mjs status in open-battalion, and git worktree list + git branch -vv in warhammerEditionData), verify fresh Gemini quota with swarm{action:"models"}, and move task 28.10 from tasks/batch-8-11th-edition.md into tasks/tasks.md. Use explicit non-Heavy model names on every swarm add (Gemini Helium (High) for builds, Gemini Helium (Medium) for reviews/QA, Gemini Helium (Low) for monitor). Always cherry-pick FORMAT.md-only commits onto checker branches rather than merging regenerated 11th/factions/*.json.

Execute strictly in order (data first: 28.10 → 28.20 → 28.30 with zero changes under src/ and FORMAT.md-first independent parser & checker; then app with 11th switched off until 28.60: 28.40 → 28.50 [28.51 → 28.52 → 28.53 → 28.54] → 28.60 → 28.70 → 28.80), moving each task block into tasks/tasks.md when started and following .agents/ORCHESTRATOR.md §6–7 (task branches, Vitest tests, independent review, QA where required, --no-ff merge, doc-sync, archive, push).

Hard scope ceiling: stop and report once Batch 27 (28.10–28.80) is done, doc-synced, archived, and pushed (including full doc-check.mjs sizes|rules|refs, npm run verify on main, clean worktrees in both repos, end-of-batch walkthrough of tasks/known-issues.md, and a proposal for Batch 28), or if only genuinely blocked tasks remain. Do NOT start Batch 28 (29.00–29.10) or any task outside Batch 27 without explicit owner approval. If you hit five auto compactions mid-batch, follow the hand-off rule in .agents/ORCHESTRATOR.md carrying only the remaining unfinished tasks from Batch 27.
```
