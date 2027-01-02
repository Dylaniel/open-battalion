# OpenBattalion — Task List

> **For AI agents and human contributors alike.** This is the canonical list of **open** work.
> Completed, verified tasks live in [`TASKS_ARCHIVE.md`](TASKS_ARCHIVE.md). Read it only when an open task points you there.
>
> **Status legend:** `[ ]` todo · `[/]` in progress · `[x]` done (stays here only until archived)
>
> **Rules for this file**
> - Task numbers: see Process decisions (from 8.00 on: two decimal places, primary tasks in the tenths place, subtasks in the hundredths).
> - Keep each task entry to about five lines: what, why, acceptance criteria, pointers. QA narratives, defect logs and fix histories go in commit messages and the archive, not here.
> - This file loads at the start of every orchestrator session: keep it to current state. A large batch that isn't being worked on has its own file, and history goes to the archive.
> - **Designs.** The design of an unfinished task goes in `tasks/taskImplDesign/`, and the task names the file. Its README says which tasks need one, who writes it, and how the orchestrator moves what is worth keeping to `designs/` and clears the rest away.
> - A task moves to the archive once **verified**: merged to `main`, its QA verdict recorded (or explicitly waived), any unfinished work found along the way split into its own task, and any owner decision moved into **Decisions** below. The orchestrator makes the move in the same commit that records the merge.
> - Each open batch has a `## Batch X …` header above its tasks and a `---` + `**Batch X (end)**` footer below them (the `---` keeps `of-git.mjs archive` from eating the footer when archiving a batch's last task).

---

## Start here

State on 2027-01-01: **Batches 17, 18, 21, 23, 24, 25, and 26 are complete and archived** (last completed batch: **Batch 26**; last completed task: **`27.40`**). On 2027-01-01, open work was restructured to minimize repeated design work and renumbered sequentially starting at **Batch 26 / task `27.00`**. Print-check baseline on `main`: `NEW 0, GONE 0, WAITING 0, accepted 1966`, no task's differences. A clean `git clone` of `Dylaniel/open-battalion` runs wholly standalone using the committed prose-free 10th-edition dataset under `src/data/public/` (34 faction files + `chapterOverlays.json`, 2,262 units, zero verbatim GW rules prose), with `warhammerEditionData` serving strictly as the private library. `28.00` (formerly `11.56`, 11th edition) is half done on branch `task-11.56-all-factions`.

**Order of work** *(renumbered 2027-01-01)*

1. ~~**Batch 26 — Pre-11th foundations & shared contracts (`27.00`–`27.40`)**~~: **complete & archived 2027-01-01.** Detail: [`batch-26-pre-11th-foundations.md`](batch-26-pre-11th-foundations.md).
2. **Batch 27 — 11th edition implementation (`28.00`–`28.80`, formerly Batch 8)**: approved as a whole (merge each task once its gate and CI pass). Data first (`28.00` half done on `task-11.56-all-factions`, `28.10`, `28.20`, `28.30`), then `28.40`, `28.50` (`28.51`–`28.53`), `28.60`, `28.70`, and last `28.80`. Plan and decisions: [`batch-8-11th-edition.md`](batch-8-11th-edition.md).
3. **Batch 28 — Finish 10th edition & retire its parser (`29.00`–`29.10`)**: `29.00` (10th enhancements, formerly `21.50`, reuses `28.52`'s picker), then `29.10` (retire 10th parser + surviving-code comments from Batch 7 PL).
4. **Batch 29 — Two-edition UI polish (`30.00`–`30.10`)**: promotes Batches 4 PL and 5 PL so Battle Mode cards, `InSv` statlines, modals, sticky notices, and focus restoration are polished once across both editions. Detail: [`batch-29-ui-polish.md`](batch-29-ui-polish.md).
5. **Batch 30 — Reports and the fix pass (`31.00`–`31.30`, formerly Batch 14)**: `31.00`–`31.30` (formerly `17.00`–`17.30`).

*Optional unscheduled draft:* **Batch 31 — Automatic fresh-session handover (`32.00`, formerly Batch 22 / `24.00`)** — only needed ahead of Batch 27 if `24.01`'s 5-compaction handover feels insufficient. Detail: [`batch-22-session-handover.md`](batch-22-session-handover.md).

Since Batch 23 the app reads only `src/data/public/`, so any 10th data change shows in the app, its tests and browser QA only after `export:public-data --source <data worktree>` on the task branch; the exported files are committed there and go through its review. Historical records: [`batch-18-10th-print-faults.md`](batch-18-10th-print-faults.md), [`batch-21-guards-and-audit-fixes.md`](batch-21-guards-and-audit-fixes.md), [`batch-23-public-standalone-data.md`](batch-23-public-standalone-data.md), [`batch-26-pre-11th-foundations.md`](batch-26-pre-11th-foundations.md), [`21.60-audit-log.md`](21.60-audit-log.md), and [private archive](https://github.com/Dylaniel/warhammerEditionData/blob/main/tasks/TASKS_ARCHIVE.md).

**Where things are** (live branches and free/dirty state: run `node .claude/skills/orchestrator-merge/scripts/of-git.mjs status` and, in the data repo, `git worktree list`; static link notes below, folders in `C:/Users/xboxl/projects/warhammerProject/`):

| Folder | Static role / link |
|---|---|
| `open-battalion` | App main checkout of `Dylaniel/open-battalion` *(the folder was `warhammer-army-builder` until 2026-12-31)* (on `main`; its local `src/data/factions-v3` junction, which the app no longer reads, points to the main data folder) |
| `open-battalion-wt-11th-edition` | *(was `openforge-wt-11th-edition` until 2026-12-31)* On hold until Batch 27 (formerly Batch 8): 11th edition work until `23.40`; relink data after merging `main` |
| `open-battalion-wt2`, `open-battalion-wt3` | *(were `openforge-wt2` and `openforge-wt3` until 2026-12-31)* Worktrees for the running tasks; clean and detached when free (where they stand: `git worktree list`). Their private data links may point at different data worktrees (`wt2` → `warhammerEditionData-wt10`, `wt3` → `warhammerEditionData/warhammerEditionData`): check with `node scripts/link-data.mjs --status`, and relink before 10th parser work |
| `warhammerEditionData/warhammerEditionData` | Private data repo, on its branch `task-11.56-all-factions` (merge data `main` into it after every data merge). The public export reads this folder unless `--source` says otherwise |
| `warhammerEditionData-wt10` | Data worktree for 10th parser work — on data `main` or the running task's data branch; agent guard blocks deleting it |
| `warhammerEditionData-wt-11th-edition` | *(was `warhammerEditionData-wt`)* On hold until Batch 27 (formerly Batch 8): 11th edition checker until `23.40` |

**10th edition rules questions already looked up:** data repo `docs/10th-open-questions-lookup.md`, only on branch `task-11.56-all-factions`, so read it in the main data folder above.

## Waiting on the owner

These block nothing.

- **One faction pack, when convenient:** Orks 1.2 (26 August 2026; perhaps only Legends units). The owner has the direct link; whether it still opens is unknown. Space Marines and Adeptus Custodes have no pack on the official site, only an 11th edition Codex, and nothing more is needed for them.
- **Defaults they can change any time:** four display choices, in [`parking-lot.md`](parking-lot.md).

---

## Open work, by batch

Tasks run in the order listed; numbering is in Process decisions.

*(**Batch 27 — 11th edition implementation, `28.00`–`28.80`, formerly Batch 8** is tracked in [`batch-8-11th-edition.md`](batch-8-11th-edition.md) until each primary task starts or `28.00` resumes.)*

## Batch 27 — 11th edition implementation (formerly Batch 8)

Plan and owner decisions: [`batch-8-11th-edition.md`](batch-8-11th-edition.md). Tasks `28.00`–`28.30` change nothing under `src/`. The 11th edition stays switched off until `28.60`.

- [/] **28.00 Unit files for all 30 factions** *(formerly `11.56`, under `11.50`/`11.51`; active branch `task-11.56-all-factions`; High tier; review + data QA)*
  - **Done:** 1,299 units (284 Legends) built; after 23.40 (2026-12-25), parser `a8b9d73` (app `task-11.56-all-factions`), rebuilt unit files & report (`da7cea8`, 6,867 items, byte-identical on a second run) and merged checker (`d3beb7e`, review APPROVE with 1 low duplicate-diff note, data QA PASS 0 defects) agree with **0 differences** across all 30 factions (`check-11e.test.mjs` 566/566 with `OPENFORGE_APP`). The parser's last review: APPROVE (3 low, in `28.30`).
  - **Left, in this order:**
    1. **Official faction packs: saved 2026-12-22** in the data repo, `11th/faction-packs/` (text of 24 packs, Chaos Daemons 1.3 included, with versions and checksums in its `README.md`). Outside `11th/sources/` on the owner's OK, because the agent guard blocks that folder. The PDFs themselves are not in git.
    2. **`FORMAT.md` rules** (orchestrator). The packs' datasheets come first for stats, saves, weapons, keywords and wargear text of the units they hold. Chaos Titans use the loyalist titan cards with the keywords swapped (the Titanicus pack says so). 40kdc's `invuln_sv_melee` and `invuln_sv_ranged` are read, and a game-datacards save note counts when its value is empty (Judiciar, Wyches). The printed limit wins where the text sources agree, and limits of one swap in two sentences add up (Cadian Recon Squad: two long-las, confirmed by its official card). Rulings: Aleya's `Anathema Psykana` is an ordinary keyword, Oan Mkoll has no special save, the four Torrent weapons have no roll to hit.
       Found by 23.40's data QA (2026-12-25), to settle here too: four units (`repulsor`, `repulsor-executioner`, `venerable-dreadnought`, `wulfen`) have no printed options because game-datacards' card lists none, though Wahapedia prints them, so take each list from the first source that has any; Kill Team Cassius' starting equipment is filed under options; 35 units whose abilities no text source gives read as having none, with nothing about it in the report; and a renamed heading on an official page (units, paid wargear, Leader lists) changes the files with exit 0 and shows only in the matching report, so the run should stop or say it in the gaps report.
    3. **Parser and checker** updated separately; compare over all 30 factions.
    4. **Reviews:** the parser's change; and the checker from `b210251` on, never reviewed since its fixes. The checker's one REQUEST_CHANGES is used: anything but APPROVE is a BLOCK.
    5. **Data QA**, then merge both repos (checker branch into the data branch first), docs, archive.
  - **Round 3 checkpoint (2027-01-01, pushed, paused at 9% Gemini quota / Claude 429):**
    - Branches pushed: app `task-11.56-all-factions` (`6e9c9be`, 0 `src/` changes, `npm run verify` 7/7 PASS), data `task-11.56-all-factions` (`05d3a82`, 34/34 files byte-identical, `FORMAT.md` `41d9c85`), data `task-11.56-checker` (`f63d82d`, merged `FORMAT.md` at `c5b28ec`, `check-11e.test.mjs` 585/585 PASS with `OPENFORGE_APP`).
    - Report counts improved: `6,867` → `5,186` → `5,132` → **`5,058`** (`gap` `4,531` → `2,342`, `disagreement` `1,615`, `note` `1,101`, `pack-line-not-read` `94`; `no-abilities: 0`, `invulnerable-save: 0`, `no-composition: 0`, `no-keywords: 0`, `no-factionKeywords: 0`). Target rulings/items (31/31 BA/DA/SW Legends matched, 4/4 Chaos Titans swapped, Judiciar, Wyches, Aleya, Oan Mkoll, 4 Torrent weapons, Cadian Recon Squad, 4 empty-gdc-options units, Kill Team Cassius equipment moved out of options) applied.
    - Cross-check (`check-11e.mjs` across 30 factions): `8,218` → `2,767` → **`1,681`** diffs across 184 unique units (`name`, `copyPointTiers`, `squadSizes`, `keywords`, `factionKeywords`, `weapons[].name`, `report wargear-option detail`, `itemCaps[]` all 0; `options`: 32, `loadout`: 20). Top remaining clusters: `unlisted note pack-line-not-read` (282), `unlisted weapon-presence` (132), `weapons[].*` (~580), `statlines[].*` (~165), `abilities[].text/textSource` (64). Top units: `kill-team-cassius` (164), `beastmaster` (85), `masters-of-the-maelstrom` (51), `hells-last` (48), `decimator` (48).
    - Next step: converge remaining 1,681 diffs to 0 across all 30 factions, then fresh parser + checker reviews (checker's one `REQUEST_CHANGES` is already spent — anything short of `APPROVE` is a `BLOCK`), data QA, merge both repos, doc-sync, archive.
  - **What a first comparison with the packs showed:** 81 cards with the same stats as ours, 0 contradictions; 181 units whose empty stats a card fills; 18 cards the quick script couldn't read. Of 210 units found in one source only, 196 now have an official card; with the Chaos Titans, only 10 Chaos Daemons were left, before their pack came. Units whose card is only in a Codex (Wyches, Gaunt's Ghosts, Oan Mkoll) are not in the packs.

---

**Batch 27 (end)**

## Batch 28 — Finish 10th edition & retire its parser

Runs after Batch 27 so `29.00` reuses `28.52`'s enhancement picker and `29.10` removes the 10th parser instead of cleaning it up first (most of Batch 7 PL dropped).

- [ ] **29.00 10th edition enhancements** *(formerly `21.50`; High tier: storage, points maths and screens; review + QA)*. Reuses `28.52`'s (formerly `11.42`) enhancement picker so characters can take detachment enhancements within printed limits. Before starting, decide what the picker shows without rules prose (post-Batch 23). Detail: [`batch-18-10th-print-faults.md`](batch-18-10th-print-faults.md).
- [ ] **29.10 Retire the 10th edition parser** *(High tier: scripts and repo config; review)*. After `29.00`, move `schema.ts` and `publicExport.ts` out of `scripts/bsdata/` so `scripts/export-public-data.ts` keeps working, then retire `scripts/parse-bsdata.ts`, the rest of `scripts/bsdata/`, `scripts/fetch-data.js`, `repro-check` / `known-validate-errors.json`, and obsolete `10th/factions/` + `10th/factions-v2/` references (details: [`batch-18-10th-print-faults.md`](batch-18-10th-print-faults.md)). Also update the two surviving-code comments from Batch 7 PL: `serializeArmy` (`src/utils/armyIO.ts`) and `WargearTypeBlock.tsx` header.

---

**Batch 28 (end)**

## Batch 29 — Two-edition UI polish

Full notes and acceptance criteria: [`batch-29-ui-polish.md`](batch-29-ui-polish.md). Runs after Batches 27 and 28 so both editions' screens are polished in one pass.

- [ ] **30.00 Battle Mode, statlines and picker preview** *(formerly Batch 4 PL; screen; review + QA; 4 notes)*. Fix long unit name truncation, list lasting rules under their trigger phase too, clarify Kill Team Terminator save / leader statline preview, and clarify item stat-modifier attribution.
- [ ] **30.10 Layout, pop-ups and keyboard focus** *(formerly Batch 5 PL; screen; review + QA; 8 notes)*. Fix `⋮` menu near bottom bar & long-word overflow, native `<dialog>` for export pop-ups (keeping their look), Delete modal focus/multi-tab leftovers, modal trimming & `loadNotice` clear, sticky bar padding & `favicon.ico`, sticky notice scroll margin, long import-message names, and `[Crucible]` screen polish.

---

**Batch 29 (end)**

## Batch 30 — Reports and the fix pass (formerly Batch 14)

Asked for by the owner on 2026-12-22, in this order, after Batches 27–29. Reports recommend only: they change no code, agent rules, skills or settings.

- [ ] **31.00 Report: gaps** *(formerly `17.00`; report only)*: what is missing or weak in the app, the data for both editions, the tests and the plan, ranked by effect on users.
- [ ] **31.10 Parking-lot check and fix-pass task** *(formerly `17.10`)*: a fresh sub-agent (sonnet, high) that has seen none of the earlier work checks every remaining item in `parking-lot.md` against the current code. Real issues become one fix-pass task here; finished or irrelevant ones go; the owner's questions and ideas stay, each with a recommendation. **Show the owner the fix-pass task before starting it.**
- [ ] **31.20 Report: how the agents work** *(formerly `17.20`; report only)*: where the process wastes effort, with 11.55 as the case study: which agent runs found real problems, and what could have been caught earlier or cheaper. Don't recommend dropping independent review or QA just to save usage. Later evidence: 11.11 and 11.56; saved evidence in data repo `docs/17.20-evidence/` (on `task-11.56-all-factions`) and archive `Docs:` lines from 22.00 on.
- [ ] **31.30 Report: other languages** *(formerly `17.30`; report only)*: the app will have to run on hardware not yet named. State assumptions, show how the answer changes with the target, and ask. Compare TypeScript in a native shell, a shared core in another language, and a full rewrite, from current sources.

---

**Batch 30 (end)**

## Batch 31 — automatic fresh-session handover (formerly Batch 22)

*Draft (2026-12-25; renumbered 2027-01-01) — optional, unscheduled.* Only needed ahead of Batch 27 if `24.01`'s 5-compaction handover feels insufficient. Detail: [`batch-22-session-handover.md`](batch-22-session-handover.md).

- [ ] **32.00 Automatic fresh-session handover for Antigravity and Claude Code** *(formerly `24.00`; High: orchestrator workflow and scope-ceiling guards; review + script QA)*. Adds a tested handover helper enforcing `originalScope` / `remainingTasks` subset, zero-progress, hop-cap, and clean-tree checks plus Claude Code CLI wrapper and skill docs (`orchestrator-handover/`), narrowing the 2026-12-22 restart rule to intra-batch handovers only.

---

**Batch 31 (end)**

## Parking Lot

Only unscheduled ideas, defaults the owner can change any time, and uncondensed notes remain in [`parking-lot.md`](parking-lot.md) (Batches 1 PL–6 PL and 8 PL moved to Batches 26 and 29 on 2027-01-01; Batch 7 PL parser-only cleanup dropped for `29.10`). Read it when planning a batch, or when a change touches wargear limits, the parser or the modals.

---

## Decisions

Owner rulings that constrain future work. Do not "fix" anything listed here without discussion.

### Product decisions

- **An invulnerable save shows its real number or isn't mentioned**, as print has it: never a 0, never the name alone. *(2026-12-29; task 21.34)*
- **Tier round-up is intended.** Any total within each model group's min/max can be built; a total that isn't a priced squad size pays the next tier up. Never limit units to the priced sizes. *(2026-08-05)*
- **A unit can never have 0 models**, only its minimum size or more. *(2026-12-13)*
- **The rules are always followed; points are the only exception.** What the rules forbid can't be added or chosen, and picks that a click makes impossible are taken off at once, with a line that names them. Never ask the owner about a fix that makes the app follow the rules: make it (said again 2026-12-24). The army's own points limit stays a warning, because having to remove a unit before adding another is a nuisance. *(2026-12-24)* How the orchestrator applies it: something still missing (a required pick, a Warlord) stays a warning, since nobody can build a unit or army in one click; a saved or imported army that breaks a rule loads whole, with a warning, and can't be made worse. A change of faction or chapter that leaves units behind is refused too, naming them (owner, 2026-12-30, who lifted the hold of 2026-12-24): 21.96. Tasks: 21.90, 21.96, 11.40, 11.42.
- **A squad's "-" always works when the smaller squad is legal.** The model that goes is one with the weapon the squad has most of. Where the smaller size allows fewer of a limited weapon, that weapon goes instead, so the result never breaks a rule. A chosen weapon that goes is named. Replaces "Take off a weapon swap first". *(2026-12-29; task 21.93)*
- **Transports and officers show a labelled number, and nothing about who may ride or be ordered.** Capacity is counted in spaces: an ordinary model takes one and a bulky one more, as each transport's datasheet says. Label: "Transport capacity: N spaces", or "N units" where the box counts whole units. *(2026-12-29; task 21.33)*
- **4,000 points is the ceiling for any army**, the one hard points limit. The army's own points limit is only a warning. *(2026-12-14)*
- **`Max Point Tester` stays** in `src/data/units.json`, so the over-points warning can be tested. Before a public launch, put it behind a dev-only flag; don't delete it. *(2026-12-14)*
- **Wargear uses counters**, one per item per *type* of model (the unit's leader, its main models), defaults included; checkboxes only where the type is a single model. The model is the official app's Infernus Squad screen. *(2026-12-17; why: `designs/8.00-wargear-by-model-type.md`)*
- **A required wargear choice with no default stays unpicked**, with a warning that never blocks. Where print says what the unit starts with, that is the default. A chosen option that later leaves the data goes back to unpicked. *(2026-12-16, 2026-12-22)*
- **Wargear limits that BSData writes as modifiers count like any other limit** (a second special weapon at 10 models, an option lost once another is taken). *(2026-12-16)*
- **Sub-factions.** A faction that belongs to a larger one is its sub-faction: Ultramarines and the other chapters are sub-factions of Space Marines. Army creation asks for the faction, then the sub-faction if there is one, then the detachment. *(2026-12-13)*
- **Saves and exported files hold only the army's own choices**, never datasheet content or prices. A unit is known by its datasheet id and keeps its name. Export, import and export again must lose nothing. *(2026-12-14; why: `designs/6.19-stored-army-references.md`)*
- **Armies follow the data.** A saved army shows today's points and stats; a chosen option that no longer exists goes back to the default. *(2026-12-14)*
- **One readable save format.** Compression, one-letter keys, unlabelled lists and IndexedDB for armies were rejected. Saves from before 6.19 are not supported, because every army so far is test data. Once the app is live, saved armies must keep loading. *(2026-12-21)*
- **Importing always creates a new army**, even from the same file twice. Armies can be copied and pasted, or saved and loaded as JSON files. *(2026-12-13, 2026-12-14)*
- **A save that would overflow browser storage is refused with a warning**, not after the fact. An early warning must rest on a careful estimate and say so, showing current use and the expected limit. *(2026-12-14)*
- **Backups of unreadable saves** are listed on the Profile tab, to download or delete one by one. Never delete them automatically. *(2026-12-16)*
- **Deleting asks first when it loses work.** An army always asks; a unit asks only when it was changed from how it is added, or when its datasheet is missing. The question always appears in the same spot, in the centre of the screen: it names what is deleted, everything is centred, and "DELETE" stands above a slightly larger "CANCEL". *(2026-12-23)*
- **The app has no users yet**, so a change to how armies are saved needs no conversion of old saves. An army has a `note`; the idea of a "source" is dropped. Its card in the list shows at most three lines of the note, its own screen all of it. *(2026-12-23)*
- **Notices stay until dismissed**, and each shows only on the app tab it concerns. *(2026-12-16)*
- **Duplicate datasheets stay in the data**, so saved armies with either id still load; the picker lists identical ones once. *(2026-12-16)*
- **Dark mode is the default**, also in screenshots, and the green create buttons use the darker fill and lighter outline of the points counter and delete buttons. *(2026-12-19)*
- **Public repo holds prose-free playable data; private repo is the original-data library.** Superseding the 2026-12-21 ruling: a clean `git clone` of `Dylaniel/open-battalion` must run wholly on its own with unit names, stats, points, full wargear/composition rules, chapter overlays, and full ability name lists — **zero verbatim GW rules prose**. All rules and composition limits stay enforced. `Dylaniel/warhammerEditionData` serves as the private library of original raw/print sources, `stat-corrections.json`, and full verbatim parser output, never a runtime dependency. Batch 23 (`25.00`–`25.50`) implements this. *(2026-12-26; supersedes 2026-12-21)*
- **11th-edition decisions** are with the plan they constrain: [`batch-8-11th-edition.md`](batch-8-11th-edition.md). Read them before any 11th-edition work.

### Process decisions

- **No pull requests or branch protection.** Code goes through a task branch and the review gate, and the orchestrator merges locally and pushes. The GitHub CLI isn't needed. *(2026-12-16)*
- **Every change to logic ships tests** (Vitest) next to the code, or it doesn't pass review. UI-only and docs-only changes are exempt. *(2026-12-15)*
- **Each batch ends with a proposal for the next one**, and with how much open work is left and whether the list is running out, for the owner to approve. *(2026-12-16)* [`known-issues.md`](known-issues.md) is gone through with the owner then too, and no entry stays behind. *(2026-12-22)*
- **Task numbers, from 8.00 on,** always have two decimal places. A batch takes the next whole number after the highest one used. The tenths number its primary tasks (8.10, 8.20), the hundredths the subtasks of a large one (8.11, 8.12), typically four or fewer. A subtask stands right after its primary task and is archived when it merges; the primary task goes after its last subtask. Older tasks keep their ids (6.9b). *(2026-12-17)*
- **This project gives up artifacts, workflows and `/loop` self-pacing** to keep their tools out of context; implementers have no browser. *(2026-12-21)*
- **Ask the owner only what is theirs to choose:** how the app behaves, scope and risk. They know no 11th edition and little 10th, so look rules questions up first and never ask them to check a card. Don't ask again for work already approved. *(2026-12-22)*
- **No Opus sub-agents** until the owner decides that a collected set of questions is worth it. High effort is fine for research. *(2026-12-22)*
- **Worktrees: as many in use as implementation agents may run** (owner, 2026-12-30, who replaced "no new worktrees"): at most 4 app worktrees in use at once, the cap in `.agents/ORCHESTRATOR.md` §3, and never more; the same for the data repo. Reuse a free one first, add one only when an agent would otherwise wait for a folder, and remove the added ones when the work ends. A paused worktree isn't in use, but leave it alone. Nothing else beside the repos: scratch files stay in the session's own scratchpad, without copies of `raw-data`.
- **No autonomous restarts:** no scheduled resumes, cron jobs or wake-ups unless the owner asks. *(2026-12-22)* One exception: after five auto compactions a session hands its own unfinished tasks to a fresh one, never the next batch (24.01). *(owner, 2026-12-25)*
- **Zero "trivial edit" exemption** (Decision 1): any change to `.ts`, `.tsx`, `.js`, `.mjs` or `.json` (incl. comments, test helpers, `doc-check.mjs`, `known-validate-errors.json`, `print-differences/*.json`) requires a task branch and review gate unless the commit quotes an explicit owner waiver; enforced by `.githooks/pre-commit`. *(2026-12-24)*
- **Mechanical commit-message enforcement** (Decision 2): `.githooks/commit-msg` rejects commits without `[Model: ...]` as the final non-empty line or non-merge subjects over 72 chars, in both repos. *(2026-12-24)*
- **No opaque leftover/ignored counters in checkers** (Decision 3): `print-check`, `crucible-check` and `check-11e` must fail or break down every non-zero skipped/leftover count by unit and cause, with no silent forgiveness of self-violated limits or `min > max`. *(2026-12-24)*
- **No fabricated producer shapes in checker tests** (Decision 4): tests for checkers consuming repo parser/builder output must invoke the real producer on minimal synthetic raw input. *(2026-12-24)*
- **Import/reload predicate symmetry & prototype-safe JSON** (Decision 5): import guards (`isKnownRoster`, `sanitizeStoredUnit`) match storage reload (`loadRoster`, `toStoredUnit`); every JSON/Record parser in `src/` (incl. `src/editions/`) rejects arrays and `__proto__`/`constructor`/`prototype` keys. *(2026-12-24)*
- **Public CI runs all synthetic persistence/import tests** (Decision 6): only real-data-only tests stay behind `HAS_REAL_DATA`; synthetic unit tests never skip on public CI. *(2026-12-24)*
- **Handed-off orchestrator sessions count as the orchestrator.** A session started by a hand-off under the 24.01 rule counts as the orchestrator and may merge and push, recorded as an exception in root `AGENTS.md`; it never covers sub-agents started in an OpenBattalion role or given a task brief. *(2026-12-26)*
- **24.01 works natively in Antigravity and uses `/goal`.** 24.01 must be proven live in Antigravity and use Antigravity's built-in `ConversationService/CreateConversation` API (with the same scope/hop limits and paste-prompt fallback where unavailable) as well as Claude Code; hand-off prompts open with `/goal ` for both tools. *(2026-12-26)*


### Intentional Out-of-Scope Decisions

The following items appeared in earlier planning but have been **deliberately scoped out**. Do not re-implement them without explicit discussion.

| Item | Rationale |
|---|---|
| Hard points enforcement (blocking) | App warns but never blocks when an army goes over its own points limit. Homebrew flexibility is a core project value. The one exception is the 4,000-point absolute ceiling (Decisions, 2026-12-14). |
| Faction filter UI in unit picker | Faction is set at army creation and filters automatically. A separate UI adds complexity for no standard-play gain. Revisit if a homebrew/Allied category is added. |
| Category name overhaul | `Characters / Battleline / Dedicated Transports / Other Datasheets / Allied Units` deliberately matches the official GW app's terminology. |
| Multi-resolution / responsive layout | The 390×844 phone shell is the primary design target. Desktop works even if imperfect. Not a current priority. |

---

## Project facts

Context that shapes decisions but isn't a task. Keep it current.

- **The GitHub repository is public** (`Dylaniel/open-battalion`). Anything committed, including these docs, is world-readable.
- **Licensed under GPLv3 or later** (owner's choice, 2026-12-13; text in `LICENSE`, notice in `README.md`). Anyone may reuse and change the code, but what they distribute from it must be GPL too. It covers only the project's own code, never Games Workshop material or BSData-derived data.
- **Prose-free playable 10th-edition data committed in `src/data/public/` (Batch 23, 2026-12-26); original sources & verbatim output live in private `Dylaniel/warhammerEditionData`.** A clean `git clone` runs wholly standalone using the 34 canonical prose-free faction JSON files and `chapterOverlays.json` (zero verbatim GW rules prose, enforced by `scripts/check-no-game-data.mjs` and `scripts/publicDataShape.mjs`); `npm run link:data` is optional and used only for `parse:bsdata`, `data-audit` repro, `print-check`, and `HAS_PRIVATE_DATA` tests. The private repo's `10th/raw-data/` may be the only usable BSData copy left (the November 2026 DMCA notice removed the originals), so never run `scripts/fetch-data.js`.
- **Not yet deployed.** Vercel isn't connected (low priority, owner 2026-12-16). The app is static, with no backend or environment variables, so it needs no special configuration when it is. Vercel's free Hobby plan is for non-commercial use only.
- **10th edition data is final.** The game has moved to 11th edition, so 10th-edition points and stats no longer change upstream. The 11th-edition plan is `batch-8-11th-edition.md`.
- **No accounts or server.** Armies live in each user's browser `localStorage`; moving between devices relies on 6.7's import and export.

## Completed work

Everything numbered below 20.00 that isn't listed as open above, and 21.60 and 22.00, is done or was dropped: `TASKS_ARCHIVE.md` has the merge and QA record.
