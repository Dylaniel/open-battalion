# Resume point, 2026-12-30 (hand-off 5, Claude Code)

For the same session after the 5-hour limit resets (03:00 local time), or for any fresh orchestrator if that session is gone. The goal, limits and answers of [`HANDOVER-2026-12-29-h5.md`](HANDOVER-2026-12-29-h5.md) still hold. No Antigravity hand-off is wanted.

`P` = `C:/Users/xboxl/AppData/Local/Temp/claude/s/843009463430/scratchpad`. Every brief named here is a file there. If the folder is gone, the reports are summed up below and in `tasks/tasks.md`.

The owner approved an automatic restart in this session: a one-time message at 03:05 (in memory only, gone if the app closes; then any "continue" does the same). They may be asleep: hold only what truly needs them.

## First, on resuming
1. `git status` and `git log --oneline -3` in the main checkout, `openforge-wt2`, `openforge-wt3` and `warhammerEditionData-wt10`. An agent that was cut off may have left uncommitted edits: check them, never throw them away.
2. In the same session, continue a cut-off agent with `SendMessage` to its id and tell it to check its partial edits first. In a new session, start a fresh agent with the same brief.
3. The dev server may still run on port 3000: stop it before a merge or a build.

## One sub-agent at a time, until the reset only (owner, 2026-12-30)
Usage is short, so the parallel work was stopped at 00:18. **After the reset at 03:00 this rule is gone: work in parallel again, up to the usual caps** (at once then: steps 1 or 2, 3, 4 and the 21.30 doc draft; step 5 after 4). Until then one agent runs at a time, in this order, each continued by its id:
1. `a03067889dca62490`, the 21.34 fix. Uncommitted in `warhammerEditionData-wt10`: `SKILL.md`, `print-check-stats.mjs`, `print-check.test.mjs` (findings 1 and 3).
2. The fresh 21.34 re-review, then the merge.
3. `a1e15a4fd042b3aae`, the size minimums: the sweeps ran, `minimums.md` is not written.
4. `a62f3daf03e7abea7`, the 21.93 speed fix. Uncommitted in `openforge-wt3`: `typeWargear.ts` and `typeRemoval.cost.test.ts`, a cache so that the button and its click ask only once. It is not checked: its author finishes and commits it, or takes it out.
5. `a7903da7e8e191b66`, the review of the speed fix, on the commit that step 4 ends with.
6. 21.93's fix loop 1, then the doc drafts, then 21.95.

## 21.34 Invulnerable saves (`task-21.34-invulnerable-saves` in `openforge-wt2` and `warhammerEditionData-wt10`)
- Built; browser QA Pass 1 **PASS** on `374e133`. First review: REQUEST_CHANGES (values and screens right; the print check could miss a lost save, 3 low).
- Under way: the fix, `P/h5-2134-fix-brief.md`, agent `a03067889dca62490`. Findings 2 and 4 are committed (`5f53da7`, `f75e863`), not pushed. Findings 1 and 3 are in the data repo's `print-check-stats.mjs`.
- Next: check the diff, push both, CI, a **fresh** re-review with `P/h5-2134-review2-brief.md` (last round), a one-minute browser look at one unit, merge `main` in, then merge: data `main`, app `main` (`of-git.mjs merge`), data `main` into `task-11.56-all-factions`. Print check expected: NEW 0, GONE 0, WAITING 6, accepted 1974, 21.10: 4, 21.30: 0.
- Then the 21.30 doc sync (`P/h5-2130-docs-brief.md`, agent `a13c84924db92c78e`, paused just after its start), remove the "About 660 units" entry from `known-issues.md`, archive 21.34 and 21.30.
- For `parking-lot.md`, from its QA: a Kill Team without Terminators still says which save its Terminators have; the picker shows the leader's statline without a label (Howling Banshees).

## 21.93 A click that lowers a limit (`task-21.93-shrinking-squads` in `openforge-wt3`)
- The speed fix is committed and pushed (`a4dd84f`; its author, agent `a62f3daf03e7abea7`, has not reported yet).
- Started, then stopped: its review against `ae72c48`, `P/h5-2193-review3-brief.md`, agent `a7903da7e8e191b66`. It works on copies, not in the worktree.
- Browser QA Pass 1 **FAIL** on `ae72c48`: `P/qa-21.93-loop1/1-failure-list.md`. D1 (major): from 20 to 10 Cadian Shock Troops every special weapon goes, because the minimum of plain troopers that the larger size brings is kept at the sizes between. Expected: plain troopers go first, a weapon goes only when it crosses its own limit. D2: a champion's pick that takes a squad's weapon is not named. D3: the next click wipes the "Removed" line; it must stay until dismissed or replaced. D4: the "-" hint leaves out losses in other model types. D5: "1 models".
- Started, then stopped: which of those minimums are real rules in print, `P/h5-2193-mins-brief.md`, agent `a1e15a4fd042b3aae`; result in `P/2193-mins/minimums.md`.
- Next: fix loop 1 of 2 with one fresh implementer on top of `a4dd84f` (failure list, that result, any review finding), then a fresh review and a fresh browser re-test with the four artifacts, merge, 21.90 doc sync (drafted and checked: `node P/2190-docs/edits.mjs <checkout>`; read it again if D1 changes how the leaving model is chosen), archive 21.93 and 21.90.

## 21.95 Leftovers
After 21.34 is merged (same worktrees): branch `task-21.95-batch-18-leftovers`, `P/h5-2195-impl-brief.md` (the six items, seven small pieces of unused code, and deleting `docs/21.60-scripts/` in the data repo). Review, short browser QA, merge, archive.

## End of the batch
The unused-code scan and the walkthrough are prepared (`P/scan-b18/`). Four questions are with the owner, not answered yet; my recommendation in brackets:
1. An army's faction change that leaves units behind: lift the hold? (Yes: refuse the change and name the units.)
2. Crusader Squad [Legends] and Death Korps Grenadier Squad [Legends]: one small task after this batch? (Yes.)
3. Saves that an item gives, 42 units: a small task after this batch? (Yes.)
4. The old weapon-picking code: keep until the 10th edition parser goes, after 21.50? (Yes; the private print check uses it.)

Then: relink the main checkout's `src/data/factions-v3` to `warhammerEditionData/warhammerEditionData/10th/factions-v3` with `scripts/link-data.mjs`, and the final report. Don't start Batch 24 or 21.50.
