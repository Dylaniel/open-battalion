# Batch 26 Handover — Pre-11th foundations & shared contracts (`27.00`–`27.40`)

Created 2027-01-01 after restructuring and sequentially renumbering all open batches starting after **Batch 25** (last completed task: **`26.43`**). Both prior Batch 18 handover files (`HANDOVER-2026-12-29-h5.md`, `HANDOVER-2026-12-30-h5-resume.md`) were removed as superseded.

- **Scope:** Batch 26 (`27.00`, `27.10`, `27.20`, `27.30`, `27.40`) only.
- **Task specs & verbatim notes:** [`tasks/batch-26-pre-11th-foundations.md`](../../tasks/batch-26-pre-11th-foundations.md)
- **Roadmap & decisions:** [`tasks/tasks.md`](../../tasks/tasks.md)

## Starting Baseline (2027-01-01)

- **App `main` tip:** `c6d80b3` (`docs: restructure and renumber open batches (26-31)`), clean working tree.
- **Completed & archived batches:** Batches 17, 18 (except `21.50`, now `29.00`), 21, 23, 24, and 25. Last completed task: **`26.43`**.
- **Print-check baseline on `main`:** `NEW 0, GONE 0, WAITING 0, accepted 1970`.
- **Standalone public data:** `src/data/public/` (34 faction files + `chapterOverlays.json`, 2,262 units, zero verbatim GW rules prose).
- **Worktrees** (all under `C:/Users/xboxl/projects/warhammerProject/`):
  - `open-battalion` — `main`, clean.
  - `open-battalion-wt2`, `open-battalion-wt3` — detached, clean (check private data links with `node scripts/link-data.mjs --status` before 10th parser work).
  - `open-battalion-wt-11th-edition` — `task-11.56-all-factions`, clean *(on hold for Batch 27; leave alone)*.
  - `warhammerEditionData/warhammerEditionData` — `task-11.56-all-factions` *(private data repo; merge data `main` into it after every data merge)*.
  - `warhammerEditionData-wt10` — data worktree for 10th parser work.
  - `warhammerEditionData-wt-11th-edition` — 11th edition checker *(on hold for Batch 27; leave alone)*.

## Ordered Task List (`27.00` → `27.40`)

1. **`27.00` Test and check tools** *(formerly Batch 8 PL; tooling; review; 6 notes)*
   - Run first: zero design overhead, and fixes `verify -- --data`, Vitest default worker timeouts, `OpenBattalionTab.tsx` lint cap, `code-outline.mjs` gaps, stricter `diff-units.mjs` / `doc-check.mjs`, and the `prebuild` guard against running a build while the dev server is up.
2. **`27.10` Rules and numbers the app may miss, plus Custodian Guard vexilla** *(formerly Batch 1 PL + `known-issues.md`; research, data & army rules; review + QA; 8 notes)*
   - Settles cross-army/allied caps (`28.53`), Warlord-granted Battleline / army rules (`28.52`), `inPlayOnly` duplicate blocking / weapon & equipment stat modifiers (`28.60`), 11–19 model special-weapon re-add, and Custodian Guard vexilla without shield.
3. **`27.20` Names, headings and ability texts** *(formerly Batch 3 PL; data export & screen; review + QA; 5 notes)*
   - Settles prose-free `publicExport.ts` normalization (markup, trailing colons, keyword casing), selectable-ability grouping, old weapon names in headings, and duplicate `[Crucible]` ability labels.
4. **`27.30` Saved armies in rare states** *(formerly Batch 6 PL; storage; review + QA; 5 notes)*
   - Hardens storage-full deadlock, multi-tab backup races, silent over-max squad shrinks, `+`/`-` variant entry cleanup, and malformed `unit.wargear` guard before Batch 27 bumps `StoredArmy` (`28.51`).
5. **`27.40` Buttons that say why and what to do** *(formerly Batch 2 PL; screen & wargear reasons; review + QA; 8 notes)*
   - Cleans up `typeReasons.ts`, touch-accessible reasons, checkbox hints, `Broadside Battlesuits` heading/clear option, "Removed" counts, and over-limit focus/reason leftovers so `28.60` inherits a clean wargear UI.

## Key Execution Notes

- **Check every note against current code first.** Drop any note that no longer holds, with a one-line explanation.
- **Verify unconfirmed rules suspicions against print** before fixing. Verified faults follow the rules (`tasks/tasks.md` Decisions).
- **10th parser/data tasks (`27.10`, `27.20`):** follow "Setup for any 10th parser work" in [`tasks/parking-lot.md`](../../tasks/parking-lot.md) (`node scripts/link-data.mjs --source <data worktree>` in Git Bash; check with `--status`), run `repro-check.mjs` before changing the parser, re-export prose-free public data with `export:public-data --source <data worktree>` on the task branch, and end with the print check at `NEW 0, GONE 0`.
- **No trivial-edit exemption:** every code/JSON/script change runs on a task branch through a fresh reviewer (and QA where required by `.agents/ORCHESTRATOR.md` §7), with Vitest tests next to changed logic.
- **Batch closing:** walk through [`tasks/known-issues.md`](../../tasks/known-issues.md) (currently only the two `[Crucible]` physical-book entries) at the end of Batch 26, archive completed tasks in `tasks/TASKS_ARCHIVE.md`, commit, and push.

## Hard Scope Ceiling

- **Original scope:** `["27.00", "27.10", "27.20", "27.30", "27.40"]` (Batch 26 only).
- **Stop when Batch 26 finishes** (or if only blocked/owner-waiting tasks remain). Do **not** start **Batch 27 (`28.00`–`28.80`)** or any task outside Batch 26 without explicit owner approval.
- Follow the 5-compaction hand-off rule in `.agents/ORCHESTRATOR.md` if this batch compacts five times mid-run.

## Starter Prompt (Ready to Paste)

```text
/goal You are the OpenBattalion orchestrator (not a sub-agent). Read .agents/ORCHESTRATOR.md first, then tasks/tasks.md, tasks/batch-26-pre-11th-foundations.md, and docs/handovers/HANDOVER-2027-01-01-batch-26.md.

Original scope (Batch 26 only): 27.00, 27.10, 27.20, 27.30, 27.40.

Start by checking live git/worktree status (of-git.mjs status in the app repo and git worktree list in the data repo), then execute Batch 26 in order (27.00 → 27.10 → 27.20 → 27.30 → 27.40) using task branches, fresh reviewers, and QA per .agents/ORCHESTRATOR.md §6–7. For 10th parser/data tasks (27.10, 27.20), follow "Setup for any 10th parser work" in tasks/parking-lot.md, run export:public-data --source <data worktree>, and keep print-check at NEW 0, GONE 0.

Hard scope ceiling: stop and report once Batch 26 (27.00–27.40) is done, archived, and pushed (or if only blocked tasks remain). Do NOT start Batch 27 (28.00–28.80) or any task outside Batch 26 without asking the owner. If you hit five auto compactions mid-batch, follow the hand-off rule in .agents/ORCHESTRATOR.md carrying only the remaining unfinished tasks from Batch 26.
```
