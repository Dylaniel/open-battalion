# Resume point, 2026-12-30 (hand-off 5, Claude Code)

For the same session after the 5-hour limit resets (03:00 local time), or for any fresh orchestrator if that session is gone. The goal, limits and answers of [`HANDOVER-2026-12-29-h5.md`](HANDOVER-2026-12-29-h5.md) still hold. No Antigravity hand-off is wanted.

`P` = `C:/Users/xboxl/AppData/Local/Temp/claude/s/843009463430/scratchpad`. Every brief named here is a file there. If the folder is gone, the reports are summed up below and in `tasks/tasks.md`.

The owner approved an automatic restart in this session: a one-time message at 03:05 (in memory only, gone if the app closes; then any "continue" does the same). They may be asleep: hold only what truly needs them.

## First, on resuming
1. `git status` and `git log --oneline -3` in the main checkout, `openforge-wt2`, `openforge-wt3` and `warhammerEditionData-wt10`. An agent that was cut off may have left uncommitted edits: check them, never throw them away.
2. In the same session, continue a cut-off agent with `SendMessage` to its id and tell it to check its partial edits first. In a new session, start a fresh agent with the same brief.
3. The dev server may still run on port 3000: stop it before a merge or a build.

## Where it stands at 05:45 (this replaces everything below)
- **21.93 and 21.90 are merged and archived** (`cad2099`).
- **21.95:** a fixer (`afbd752ca11114283`, brief `P/h5-2195-fix2-brief.md`, `openforge-wt2`) adds the last small findings. Then: a fresh review of its commits, a short browser re-test (the "Removed" line after a refused save), green CI, and both repos merged together: data `task-21.95-batch-18-leftovers` (`079136b`) into data `main` (`integrity.mjs` all 0), the app branch into `main`, data `main` into `task-11.56-all-factions`. Then archive.
- **End of batch:** correct `known-issues.md` and the obsolete-code table, relink `src/data/factions-v3`, final report with the four walkthrough questions (`P/scan-b18/walkthrough.md`).
- **After that:** hand Batch 24 to a fresh session, as its header in the private list says, and stop here (owner, 2026-12-30).

## Resumed at 03:05: the one-at-a-time rule is over
Under way since 03:10, in parallel: the speed fix (step 4), 21.95 (agent `adbf1d71d91b06943`, `openforge-wt2`) and the 21.30 doc draft. Next: the speed review, and fix loop 1 with `P/h5-2193-loop1-brief.md`.

The order before the reset was:
Usage is short, so the parallel work was stopped at 00:18. **After the reset at 03:00 this rule is gone: work in parallel again, up to the usual caps** (at once then: steps 1 or 2, 3, 4 and the 21.30 doc draft; step 5 after 4). Until then one agent runs at a time, in this order, each continued by its id:
1. Done: the 21.34 fix (app `f75e863`, data `38f5cab`, pushed; its checks pass, print check as expected).
2. Done: 21.34 is reviewed, merged (app `09b3bd7`, data `961e133`, 11.56 `ce1e2d7`) and archived.
3. Done: the size minimums, `P/2193-mins/minimums.md` (result under 21.93).
4. `a62f3daf03e7abea7`, the 21.93 speed fix. Uncommitted in `openforge-wt3`: `typeWargear.ts` and `typeRemoval.cost.test.ts`, a cache so that the button and its click ask only once. It is not checked: its author finishes and commits it, or takes it out.
5. `a7903da7e8e191b66`, the review of the speed fix, on the commit that step 4 ends with.
6. 21.93's fix loop 1, then the doc drafts, then 21.95.

## 21.34 Invulnerable saves (`task-21.34-invulnerable-saves` in `openforge-wt2` and `warhammerEditionData-wt10`)
- Built; browser QA Pass 1 **PASS** on `374e133`. First review: REQUEST_CHANGES (values and screens right; the print check could miss a lost save, 3 low).
- **Merged and archived.** Both worktrees are free: 21.95 can start.
- 21.30 is doc-synced, closed and archived.

## 21.93 A click that lowers a limit (`task-21.93-shrinking-squads` in `openforge-wt3`)
- The speed fix is done and pushed (`db0310b`). Its review: no result changed on any real unit (2,991,080 comparisons), the speed goal is met; REQUEST_CHANGES for one medium case in `alikeOptions` that no unit has today (an option id capped for the whole unit on one group and plain on another). It is fixed in loop 1 as S1.
- **Fix loop 1 of 2 is under way** in `openforge-wt3` on `db0310b`: agent `a1489b97d80c54dcf`, `P/h5-2193-loop1-brief.md` (D1 to D5, plus S1).
- Browser QA Pass 1 **FAIL** on `ae72c48`: `P/qa-21.93-loop1/1-failure-list.md`. D1 (major): from 20 to 10 Cadian Shock Troops every special weapon goes, because the minimum of plain troopers that the larger size brings is kept at the sizes between. Expected: plain troopers go first, a weapon goes only when it crosses its own limit. D2: a champion's pick that takes a squad's weapon is not named. D3: the next click wipes the "Removed" line; it must stay until dismissed or replaced. D4: the "-" hint leaves out losses in other model types. D5: "1 models".
- Which of those minimums are real: `P/2193-mins/minimums.md`. None makes a limited weapon leave. Only Cadian Shock Troops, the Catachans and the Death Korps lose weapons; print gives their plain troopers no minimum, the data derives it from the larger size's swaps. Recommended rule: a minimum of the type's base member that the size raised doesn't block "-" while the group keeps its `minQuantity`. Tested on a copy: no weapon lost. The "below its minimum" warning then shows earlier on the way down (at 16 instead of 13 for Cadians with three special weapons): it should not show at a size between two printed ones only because of this derived minimum; the fixer looks at that too. The sweep missed D1: its oracle needs the same rule. Not run: the full tests on the tidied snippet. `P/2193-mins/app/node_modules` is a link into `openforge-wt3`: remove only the link, never the folder's contents.
- Next: fix loop 1 of 2 with one fresh implementer on top of `a4dd84f` (failure list, that result, any review finding), then a fresh review and a fresh browser re-test with the four artifacts, merge, 21.90 doc sync (drafted and checked: `node P/2190-docs/edits.mjs <checkout>`; read it again if D1 changes how the leaving model is chosen), archive 21.93 and 21.90.

## 21.95 Leftovers
**Built and pushed (app `0fa84ac`, data `079136b`), review APPROVE.** Left, after 21.93 merges: merge `main` in, drop the no-op `.abilities` at `scripts/bsdata/abilities.test.ts:597`, apply `P/2195-impl/after-2193.patch` (`git apply -3`), browser QA (its list is in the author's report: army and unit screen bars at 390 and 320 px, an edit after a refusal, the Dreadnought, an army named "Test."), then merge both repos **together** (a data test follows an app removal). After the merge the print check accepts 1970. In: `openforge-wt2` and `warhammerEditionData-wt10`: branch `task-21.95-batch-18-leftovers`, `P/h5-2195-impl-brief.md` (the six items, seven small pieces of unused code, and deleting `docs/21.60-scripts/` in the data repo). Review, short browser QA, merge, archive.

## End of the batch
The unused-code scan and the walkthrough are prepared (`P/scan-b18/`). Four questions are with the owner, not answered yet; my recommendation in brackets:
1. An army's faction change that leaves units behind: lift the hold? (Yes: refuse the change and name the units.)
2. Crusader Squad [Legends] and Death Korps Grenadier Squad [Legends]: one small task after this batch? (Yes.)
3. Saves that an item gives, 42 units: a small task after this batch? (Yes.)
4. The old weapon-picking code: keep until the 10th edition parser goes, after 21.50? (Yes; the private print check uses it.)

Then: relink the main checkout's `src/data/factions-v3` to `warhammerEditionData/warhammerEditionData/10th/factions-v3` with `scripts/link-data.mjs`, and the final report. Don't start Batch 24 or 21.50.
