# Parking lot

> Ideas, choices the owner can change any time, faults in the app or code that no rule decides, and suspicions still to check. **A verified difference from the rules never stays here:** it goes in [`known-issues.md`](known-issues.md) (`.agents/ORCHESTRATOR.md`, "Where a finding goes"). Not loaded at session start; `tasks.md` points here.
>
> **Promoted 2027-01-01:** Batches 1 PL–6 PL and 8 PL moved into scheduled **Batch 26** (`27.00`–`27.40`, [`batch-26-pre-11th-foundations.md`](batch-26-pre-11th-foundations.md)) and **Batch 29** (`30.00`–`30.10`, [`batch-29-ui-polish.md`](batch-29-ui-polish.md)). Batch 7 PL's parser-only cleanup notes were dropped because the 10th parser retires in **`29.10`** (Batch 28); its two surviving app-code comments (`src/utils/armyIO.ts`, `WargearTypeBlock.tsx`) are folded into `29.10`. Two earlier notes moved to `28.52` and `28.60` (formerly `11.42` and `11.60`) in [`batch-8-11th-edition.md`](batch-8-11th-edition.md). Task `31.10` (formerly `17.10`) checks whatever remains here.

## Choices shipped on a default

The owner can change these any time; each is a small change in `ITEM_PRESENTATION` (`src/components/WargearItemRow.tsx`). Reasons: `designs/8.00-wargear-by-model-type.md`, section 10.

- **An item nothing can change** (Infernus bolt pistol) shows as a counter with both buttons off, as in the owner's official-app screenshots. Instead: a plain count, or not at all.
- **Units split into named blocks** *(16.20)* repeat the same statline per block (Krieg Command Squad: five times, about three quarters of a phone screen) and list every block in the roster line (about ten lines for Krieg, or Aquila at 10 models). A block also keeps the name of its original item after a swap ("w/ Regimental standard" with a flamer). Instead: show equal statlines once, with all the names, and shorten the roster line to the shared name ("5x Veteran Guardsman"). In `UnitStatsCard` and `describeUnitComposition`, not `ITEM_PRESENTATION`.
- **A default item's own buttons** are read-only, and its count follows the other picks; since 21.24 they work for the default of an optional model and for two defaults that share one choice. Instead, for the rest: "+" undoes the latest swap. New Recruit has nothing comparable.

- **A faction change doesn't name a swapped standard weapon** *(from 21.43's browser QA, 2026-12-30, minor)*: a Death Guard Helbrute that becomes a Chaos Space Marines one has the missile launcher in place of its plain fist, which that version doesn't have. The notice gives only the new price, because the player never picked the fist. Instead: a line that names the swap (`keepStandardGear` in `src/utils/rosterConversion.ts`).

## 10th edition parser

**Setup for any 10th parser work.** `npm run link:data` alone links a worktree to the main data folder, which is on the 11.56 branch, and the parser writes through that link. So: add a data worktree on a task branch from the data repo's `main`; in the app worktree run `node scripts/link-data.mjs --source <data worktree>` in Git Bash (through npm, PowerShell loses the option) and check with `--status`; run `repro-check.mjs` before changing anything, and the data repo's print check (`data-checks` skill) after every parser run. Browser QA needs the main checkout linked to the data worktree, and linked back afterwards. Merge data `main` first, then the app, then data `main` into `task-11.56-all-factions`, because the app reads its data there.

Printed rules looked up for 10th edition parser work are in the data repo, `docs/10th-open-questions-lookup.md` (Wahapedia's 10th edition pages and BSData agree; no official datasheet was read).

## Code and tooling

- **One `perModels` reading has no test** *(from 21.99's review, 2026-12-30, low; there before)*: the free room for default items (`roomUnderCaps` in `src/utils/wargearSelection.ts`) also counts the whole unit's models, and no test fails if it counts the group's. No unit in today's data uses `perModels`; add the case with the first one that does.
- **10th edition BSData `typeName` variants (cosmetic)** *(from 9.32 audit, 2026-12-19; full details in `warhammerEditionData/docs/9.32-10th-edition-data-audit.md`)*: optional normalization of `7` cross-faction singular/plural/case `typeName` variants (`scripts/bsdata/modelTypes.ts`); kept deferred to avoid altering `typeId` stability for saved armies (functional bugs 1–3 moved to `9.40`–`9.43`).
- **A limit on command output** *(from the context audit, 2026-12-21; owner: wait until the Batch 11 changes are in place)*: `bashOutputMaxChars` at 16,000 would send longer output to a file with a short preview, cutting at most about 30% of command output. Risk: a reviewer could judge a diff from its preview, so the checklist must first require reading the whole saved diff. Not confirmed: that project settings, or a value below the default, are accepted.

## Ideas that need discussion first

- **Homebrew / Allied category:** give it its own per-category faction filter, for cross-faction detachments. Allied units need prices of their own too *(from 21.00, 2026-12-25)*: print charges more for 15 Agents of the Imperium units when another faction takes them. The app offers no allied units today, so no price shown is wrong.
- **Deferred from `27.10` (2027-01-01):** (a) *Optional bearer weapon-stat modifiers* (`Grav Talon`, `Soul Trap`, `Spotter` on 4 units): base weapon rows match print and are not baked; live weapon-stat modifiers would need an `ItemEffect` + weapon-display extension. (b) *Detachment-scoped / unverified cross-army rules*: GSC (`Brood Brothers Auxilia` / `Final Day`) and IK (`Questor Forgepact`) points caps are absent from saved BSData/Wahapedia CSVs; Ynnari Warlord rule (detachment not offered); Agents of the Imperium Retinue/Character/Requisitioned caps (not offered as allies); whether WE/DG/TS daemon Characters may be Warlord (absent from saved sources — needs external print check).
- **Hosting, and whether a database helps** *(advice given to the owner, 2026-10-03; kept 2026-12-23)*: launching on Vercel needs no server and no database, because armies live in the browser. A managed database only helps for three later ideas: **share links** (a short address for an army; no accounts, little upkeep; the one to pick first), **the same armies on several devices** (needs accounts: sign-in, email, personal data) and **community lists** (accounts plus moderation). Recommendation: launch without one. Unit data stays as static files either way. Before going public, think about the Games Workshop rules text the app shows, and note that Vercel's free plan is for non-commercial use.

---
