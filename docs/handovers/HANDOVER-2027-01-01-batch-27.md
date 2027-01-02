# Batch 27 Handover — 11th edition implementation (`28.00`–`28.80`)

Created 2027-01-01 after completing, doc-syncing, archiving, and pushing **Batch 26** (`27.00`–`27.40`). The superseded Batch 26 handover (`HANDOVER-2027-01-01-batch-26.md`) was removed.

- **Scope:** Batch 27 (`28.00`, `28.10`, `28.20`, `28.30`, `28.40`, `28.50` [`28.51`–`28.53`], `28.60`, `28.70`, `28.80`) only. Approved as a whole by the owner (2026-12-22).
- **Task specs & owner decisions:** [`tasks/batch-8-11th-edition.md`](../../tasks/batch-8-11th-edition.md) *(filename kept for existing references)*
- **Roadmap & global decisions:** [`tasks/tasks.md`](../../tasks/tasks.md)

## Starting Baseline (2027-01-01)

- **App `main` tip:** `6ed7bb7` (`docs: archive task 27.40 and close Batch 26`), clean working tree.
- **Data `main` tip:** `16e0806` (`Merge task 27.20: names, headings, markup, keywords, and ability groups`), clean working tree.
- **Completed & archived batches:** Batches 17, 18 (except `21.50`, now `29.00`), 21, 23, 24, 25, and 26. Last completed task: **`27.40`**.
- **Print-check baseline on `main`:** `NEW 0, GONE 0, WAITING 0, accepted 1966`.
- **Standalone public data:** `src/data/public/` (34 faction files + `chapterOverlays.json`, 2,262 units, zero verbatim GW rules prose).
- **Known issues & parking lot:**
  - `tasks/known-issues.md` holds only the two pre-existing `[Crucible]` physical-book waiting entries (`20.10`, `20.20`); zero new rules faults were added in Batch 26.
  - `tasks/parking-lot.md` holds one entry deferred from `27.10` (optional bearer weapon-stat modifiers `Grav Talon` / `Soul Trap` / `Spotter`, and unverified/unoffered cross-army caps).
- **Worktrees** (all clean, under `C:/Users/xboxl/projects/warhammerProject/`):
  - `open-battalion` — `main` (`6ed7bb7`), clean.
  - `open-battalion-wt-11th-edition` — `task-11.56-all-factions` (`d7a967a`, 59 ahead / 541 behind `origin/main`), clean — **merge `main` in before starting `28.00`**.
  - `open-battalion-wt2`, `open-battalion-wt3` — detached, clean.
  - `warhammerEditionData/warhammerEditionData` — `main` (`16e0806`), clean (branches `task-11.56-all-factions` at `6443732` and `task-11.56-checker` also present).
  - `warhammerEditionData-wt10` — detached at `16e0806`, clean.
  - `warhammerEditionData-wt-11th-edition` — detached at `41c6633`, clean.

## Pre-Flight Before `28.00`

1. Check live git and worktree status in both repos:
   - App: `node .claude/skills/orchestrator-merge/scripts/of-git.mjs status`
   - Data: `git worktree list` and `git branch -vv`
2. Merge data `main` (`16e0806`) into `task-11.56-all-factions` and `task-11.56-checker` (using `warhammerEditionData-wt-11th-edition`), and merge app `main` into `task-11.56-all-factions` (`open-battalion-wt-11th-edition`). Then check private data links (`node scripts/link-data.mjs --status`) and relink if needed. Note: older check scripts on the 11th branch imported app code removed in `21.99`.
3. Move each primary task block (and its subtasks) from [`tasks/batch-8-11th-edition.md`](../../tasks/batch-8-11th-edition.md) into [`tasks/tasks.md`](../../tasks/tasks.md) when starting it (`of-git.mjs archive` reads tasks from `tasks.md`).

## Ordered Task List (`28.00` → `28.80`)

### Data phase (`28.00` → `28.30`; zero changes under `src/`)

1. **`28.00` Unit files for all 30 factions** *(formerly `11.56`; active branch `task-11.56-all-factions`; High tier; review + data QA)*
   - Half done (1,299 units / 284 Legends; parser & checker currently agree with 0 diffs across 30 factions). Remaining steps 2–5: update `11th/FORMAT.md` rules with official faction packs (`11th/faction-packs/`) and the 23.40 QA findings, update parser and checker separately, review both (**note:** the checker's one `REQUEST_CHANGES` is already used — anything other than `APPROVE` is a `BLOCK`), run data QA, and merge both repos.
2. **`28.10` Legends units** *(formerly `11.58`; Standard tier; review)*
   - Flag Legends in data and report using the official chapter faction packs.
3. **`28.20` Detachments, enhancements, stratagems, army rules, allies** *(formerly `11.57`; High tier; review + data QA)*
   - Emit `11th/rules/<slug>.json` and `core.json` (256 detachments, 817 enhancements, 1,213 stratagems).
4. **`28.30` Final 11th data audit** *(formerly `11.59`; High tier)*
   - Resolve 68 `weapon-missing` items (29 units), 170 `wargear-option` items, and parser review lows (`uniform` rules/tests).

### App phase (`28.40` → `28.80`; 11th stays switched off until `28.60`)

5. **`28.40` Army-context scaling duplicate-unit pricing & ceiling checks** *(formerly `11.30`; High tier; review + QA)*
   - Add pure `src/utils/armyPricing.ts` for MFM copy-bracket repricing in roster order plus paid wargear/enhancements; wire into pricing, ceiling checks, hydration, and `Copy #N` badges.
6. **`28.50` 11th army construction** *(formerly `11.40`; High tier; subtasks `28.51`–`28.53`)*
   - `28.51`: Multi-detachment schema, Battle Size presets & picker UI (`StoredArmy` bump).
   - `28.52`: Enhancements, `(Upgrade)` assignment, 11th composition warnings, and decoupling `allyRules` from 10th rules.
   - `28.53`: Muster-time `Leader`/`Support` attachments & MFM Allied Units.
7. **`28.60` 11th edition datasheet & wargear hydration** *(formerly `11.60`; High tier; review + QA)*
   - Wire full 11th hydration across all 30 factions, check the carried-over `11.02`/`11.03`/`11.12`/`11.21`/`11.22` notes, and enable `eleventh.selectable = true`. Before starting, check with the owner about (a) unscheduled Battle Mode detachment rules/stratagems, and (b) confirming the prose-free public vs private-repo data boundary post-Batch 23.
8. **`28.70` Guided "Port to 11th Edition" & direct 10th-JSON → 11th import translator** *(formerly `11.70`; High tier; review + QA)*
   - Non-destructive translator (`src/utils/portToEleventh.ts`) mapping faction, battle size, units, wargear, and Warlord across 4 gap categories.
9. **`28.80` Optional browser-local IndexedDB Data Pack import** *(formerly `11.52`)*
   - Optional `dataPackStore.ts` / `dataPackImport.ts` for static builds without bundled 11th data.

## Key Execution Notes

- **`FORMAT.md`-first method (`28.00`–`28.30`):** change `11th/FORMAT.md` first; update parser and checker separately without either seeing the other; compare across all 30 factions; then have a reviewer read real sentences.
- **Standing Batch 27 rules:** `28.00`–`28.30` change nothing under `src/`; 11th stays switched off (Reference tab included) until `28.60`; limits refuse rather than warn (points excepted); no trivial-edit exemption; Vitest tests next to changed logic; explicit non-Heavy model names for sub-agents per `.agents/ANTIGRAVITY.md`.
- **Windows / repo safety:** never delete through a Windows junction; never write commit messages with PowerShell `Set-Content -Encoding UTF8` (UTF-8 BOM risk — write message files directly without BOM, ending `[Model: ...]`).
- **Browser QA caveat:** Batch 26 ran in a headless environment without live Chrome (verified via Vitest, React `renderToStaticMarkup` SSR, and exhaustive data scans). If Chrome is still unavailable, do the same and record interactive browser UI as not verified (flag for the owner before flipping `28.60` live if needed).
- **Existing 11th research:** `warhammerEditionData` `docs/` on branch `task-11.56-all-factions` (`11th-open-questions-lookup.md`, `11th-rules-survey.md`, `11th-format-proposal.md`, `11th-parser-readings.md`, `11th-scripts/`).

## Hard Scope Ceiling

- **Original scope:** `["28.00", "28.10", "28.20", "28.30", "28.40", "28.50", "28.51", "28.52", "28.53", "28.60", "28.70", "28.80"]` (Batch 27 only).
- **Stop when Batch 27 finishes** (or if only blocked/owner-waiting tasks remain). Do **not** start **Batch 28 (`29.00`–`29.10`)** or any task outside Batch 27 without explicit owner approval.
- Follow the 5-compaction hand-off rule in `.agents/ORCHESTRATOR.md` carrying only the remaining unfinished tasks from Batch 27.

## Starter Prompt (Ready to Paste)

```text
/goal You are the OpenBattalion orchestrator (not a sub-agent). Read .agents/ORCHESTRATOR.md first, then tasks/tasks.md, tasks/batch-8-11th-edition.md, and docs/handovers/HANDOVER-2027-01-01-batch-27.md.

Original scope (Batch 27 only): 28.00, 28.10, 28.20, 28.30, 28.40, 28.50 (28.51–28.53), 28.60, 28.70, 28.80.

Start by checking live git/worktree status in both repos (of-git.mjs status in open-battalion, and git worktree list + git branch -vv in warhammerEditionData). Before resuming 28.00, merge data main (16e0806) into task-11.56-all-factions and task-11.56-checker, merge app main into task-11.56-all-factions (open-battalion-wt-11th-edition), and check/relink private data with scripts/link-data.mjs --status.

Then execute Batch 27 in order (data first: 28.00 → 28.10 → 28.20 → 28.30 with zero changes under src/, then 28.40 → 28.50 [28.51–28.53] → 28.60 → 28.70 → 28.80), moving each task block into tasks/tasks.md when started and following .agents/ORCHESTRATOR.md §6–7 (task branches, Vitest tests, independent review, QA where required, --no-ff merge, doc-sync, archive, push). Keep 11th switched off until 28.60, follow the FORMAT.md-first rule for 28.00–28.30, and remember the checker's one REQUEST_CHANGES in 28.00 is already used. Ask the owner before 28.60 about unscheduled Battle Mode detachment rules/stratagems and the post-Batch 23 prose-free public data boundary.

Hard scope ceiling: stop and report once Batch 27 (28.00–28.80) is done, archived, and pushed (including the end-of-batch walkthrough of tasks/known-issues.md), or if only blocked/owner-waiting tasks remain. Do NOT start Batch 28 (29.00–29.10) or any task outside Batch 27 without explicit owner approval. If you hit five auto compactions mid-batch, follow the hand-off rule in .agents/ORCHESTRATOR.md carrying only the remaining unfinished tasks from Batch 27.
```
