# Batch 18 — where 10th edition differs from print

> Faults checked against print, moved here from the parking lot on 2026-12-22 because a verified fault never stays there. 21.70 is done (2026-12-24, in the archive); the rest, except 21.50, runs after Batch 17 and before Batch 8; 21.50 after Batch 8 (owner, 2026-12-22). New ones wait in [`known-issues.md`](known-issues.md) until the end of the batch that found them; the 21 that 21.70 found are in the tasks below since 2026-12-24. "Print" means Wahapedia's 10th edition pages or export, and BSData where an entry says so; no GW document was read.
> **When a task starts,** move its whole section (the task, its subtasks and the points below them) into `tasks.md`, under a batch header and footer; `of-git.mjs archive` reads tasks from there.

Before planning a task, check each of its items against the current code: later tasks may have fixed or changed some. The parser setup is in `parking-lot.md`, "Setup for any 10th parser work". For every task: compare old and new data over all 34 files, explain every change, and check that saved armies load with nothing lost. A task with many items may be split into subtasks (21.01, 21.02).

**Grouped after the audit** (owner, 2026-12-23): each finding of 21.60 is in exactly one task below, by its id in [`21.60-audit-log.md`](21.60-audit-log.md), which has the full unit lists and causes; the values are in the data repo, `docs/21.60-print-audit.md`. Order: 21.00 and 21.20 (done, in the archive), 21.10, 21.80, 21.30, 21.40, 21.90. 21.50 waits for 11.42, which builds the enhancement picker. "Sources disagree" in the log is not a list of faults: leave those as they are unless a third source turns up.

**Every task after 21.70 also** runs the print check in the data repo, `node .claude/skills/data-checks/scripts/print-check.mjs --task <id>`, shows that its differences are gone and nothing new appeared, then takes them off the lists with `--prune`. How to read it, and what it can't see: `data-checks/SKILL.md` there.

**Cut on purpose (owner, 2026-12-23):** making the parser report everything it skips. 10th edition's source is final, so there is no new input to guard against, and the comparison with print shows more. The parser stays only to apply our own fixes: teach it where a fault repeats over many units, use `stat-corrections.json` for single slips, and retire it when 10th edition is done.

## Code this batch makes obsolete (read before starting)

From the dead-code scan of 2026-12-23 and the owner's decisions of that day. "Obsolete" here means *after* the step named; nothing in this list is removed earlier, and each removal is a code change with its own review.

| Code | State now | When it can go |
|---|---|---|
| Old weapon-picking code: `unitWargear.ts`, `unitWarnings.ts`, `getWargearWarnings` with its helper `chooseLabel` (`wargearSelection.ts`), `getModelGroupCounterState` (`unitUtils.ts`), all in `src/utils/` | No screen has called it since 8.04. **Keep it during this batch**: `typeFindings.parity.test.ts`, `typeWargear.property.test.ts`, `typeWargear.test.ts` and `typeWarnings.test.ts` check the current code against it, over every real unit | After the last task here that changes limits or options (21.10, 21.20). Then bring the owner the choice: keep the comparison, or remove it with the old code and its own tests (`unitWargear.test.ts`, `unitWarnings.test.ts`, parts of `wargearSelection.test.ts`) |
| The 10th edition parser: `scripts/parse-bsdata.ts`, `scripts/bsdata/`, `scripts/fetch-data.js`, the `data-audit` skill's `repro-check` and `known-validate-errors.json`, and what `scripts/agent-guard/` and `package.json` say about them | In use: this batch's fixes go through it. The 11th edition parser (`scripts/ed11/`) imports none of it | When 10th edition is finished: after this batch **and** 21.50, which may still need data from it. The finished files in the data repo stay |
| `docs/21.60-scripts/` (data repo) | What 21.70 left for tracing the causes of findings; the comparisons moved to the print check | At the end of this batch |
| `10th/factions/` and `10th/factions-v2/` (data repo) | Old formats, kept as history; the app reads only `factions-v3/` | With the parser |

**If a comparison test fails during 21.10 or 21.20,** find out which side is right first. If the task changed the rule on purpose, change the old code to match, or limit the comparison to what still applies, and say so in the report. Never loosen the test just to make it pass.

**Not dead, although a scan says so:** `CategoriesMatchArmy` and `CategoriesMatchStoredArmy` (`armyDefinitions.ts`) are compile-time checks. `getPointsTextError` (`armyForm.ts`) and `collectModelEntries` (`scripts/bsdata/modelEntries.ts`) are one-line shortcuts through which tests reach live code. `StoredArmiesEnvelope` (`storedArmy.ts`) describes the saved format for tests.

**At the end of the batch:** repeat the search for unused code, because its own changes may leave some behind, and put this table's open rows to the owner in the closing summary.

## 21.10 Wargear limits

*(Done 2026-12-29: subtasks 21.11–21.14 merged and archived; print check `21.10` dropped from 413 to 4 — only `Death Korps Grenadier Squad [Legends]` second mix, deferred to `known-issues.md`. Historical fault list below kept for reference.)*

- **57 units can go over a printed limit with no warning** *(D-05, high; full list in the log, and the items below are part of it)*: BSData has the limit in a form the parser doesn't carry, or as a plain maximum on a shared group. Thunderwolf Cavalry is BSData's own gap.
- **Illegal 10th lists the app accepts** *(same lookup, simulated with the app's engine)*: Troupe 12 fusion pistols; Necron Overlord's orb with the tachyon arrow; two heavy venom cannons on a Hive Tyrant; Kasrkin 7 special weapons (print 4) and Death Korps 4 at 10 models (print 2), whose shared maximum is a plain number the 6.9c count misses; Chosen, Khorne Berzerkers and Chaos Terminators over their special weapon limits. Army-level conditions hardly matter in normal play.
- **One weapon taken twice on one model** *(`taskImplDesign/8.10-leader-wargear-rules.md` Q5, answered by the lookup)*: add a per-model cap for the capped items only, because print allows some doubles (Havoc Champion's power fists). A Hive Tyrant can't take one of each cannon either, which a plain maximum doesn't catch. Parser and engine.
- **Knight Destrier can take two of the same melee weapon** *(from 18.00)*: print allows one bellatus reaper chainsword and one thundershock spear; BSData's limit has scope "model", which the data doesn't express (4 other options have the same).
- **Sword Brethren's Thunder Hammer has no limit** *(from 16.00 QA, 2026-12-22; there before)*: every model can take one, where BSData allows none below 5 models, one from 5 and two from 10. The data has the two increases but no base limit; perhaps `unitMaxOf` (`scripts/bsdata/wargear.ts`) drops a base of 0. The only option with this shape.
- **Limits 6.9c leaves out** *(2026-12-16)*: counted in the parser's report: army-level conditions (80 modifiers, 177 units; these hardly matter in normal play), limits on loadout entries (58, 31 units) and unit-size pools (17, 18 units), which matter most, and identity checks (8, 18 units), which also cover current Crisis teams' drones. Details: `tasks/taskImplDesign/6.9c-wargear-limit-modifiers.md` §6 and §9.
- **Unit-size wrapper-pool runtime bounds (`scripts/bsdata/limits.ts`)** (the print check doesn't look for too few models of a kind, so try that side by hand) *(from 9.42 QA, pre-existing scope documented in `scripts/README.md`)*: modifiers/bounds on wrapper `selectionEntryGroup` pools are not emitted as runtime `limitModifiers`, so clicks can push `Jakhals` `Dishonoured` up to 4 (both variants carry `maxQuantity: 2`) and `Crusader Squad` `Neophyte`/`Initiate` to `10`/`0`.
- **Stacked limit modifiers in `getPotentialBounds`** *(from 8.03, 2026-12-17)*: two "+1 max" modifiers on one group take the larger, not the sum, so a group's potential maximum can be lower than its effective one (Sword Brethren: a second pair of twin lightning claws at 10 models is legal by the effective bounds, but load clamps it). `moveModel` refuses such moves; `applyModelGroupDelta` and `normalizeModelGroupComposition` still have the gap. Logic fix with tests, review then QA.

**From the print check** *(21.70, 2026-12-23; there before; placed here by the owner 2026-12-24)*. The title in bold is in the note of the check's entries, which hold every unit and value:
- **More than print allows, with no warning**: three causes. (1) A shared minimum or maximum on a group of models isn't carried: Sicarian Infiltrators, Sicarian Ruststalkers, Inquisitorial Agents (Gun Servitors), Fortis Kill Team (both versions), Indomitor Kill Team, Bike Squad [Legends], Corsair Reaver and Skyreaver Bands [Legends]. The same cause as the "wrapper-pool" point of 21.10. (2) A limit BSData keeps on a category isn't carried: Deathwatch Veterans (several Watch Sergeants), Indomitor Kill Team [Legends]. (3) Print's two squad compositions are merged, so a large squad can have one leader or one wolf too few: Cadian Shock Troops, Catachan Jungle Fighters, Death Korps of Krieg, Wolf Scouts. Also single weapons: Cadian Recon Squad (meltagun with plasma gun), Devastator Squad's sergeant (two of the same), Legionaries' champion (two plasma pistols), Wolf Guard Pack Leader [Legends] (two pairs of claws), Broadside Battlesuits (seeker missile, support system and twin plasma rifle together; the check can't list this one). High priority.
- **Fewer models of a kind than print requires, with no warning**: Corsair Cloud Dancer Band [Legends], Shadow Spectres [Legends]: the leader can take the place of a model print requires. Same cause as (1) above. Low priority.
- **Unsettled: a kill team may be built with fewer Veterans than print requires**: Proteus Kill Team [Legends]; the same with the plain models of Fortis and Indomitor Kill Team [Legends], which the check can't list. BSData and print count differently. Low priority. Settle first which count is right.
- **Proteus Kill Team [Legends] can't take more than five plain Veterans** *(found by the print check after 21.00's last fix, 2026-12-25; there before)*: print allows up to ten in the larger team. Every priced tier has five, so the app takes the type for one with a fixed number (`getModelTypeKind`) and its screen has never shown a "+" for it. The check missed it because it pressed that button all the same; since 21.00 the engine refuses it too. Agents of the Imperium only.
- **Shared maxima, the rest** *(from 21.00, 2026-12-25)*: about 45 more units have a BSData group whose shared maximum no limit carries. 21.00 built the way to carry one (`sharedMaxLimits` in `scripts/bsdata/modelEntries.ts`) but uses it only where a limit modifier raises the unit's size (Atalan Jackals). Widening that condition covers cause (1) above. Bike Squad [Legends] shows it in the price too: a sergeant with six bikers and no Attack Bike isn't legal, but it can be clicked, and since 21.00 it costs as much as the same number of models with an Attack Bike among them.
- **Too much special gear in a small kill team** *(from 21.00, 2026-12-25; new, because the smaller sizes could not be taken before)*: at the smallest size Fortis Kill Team can take grenade launchers, Talonstrike Kill Team plasma pistols and Indomitor Kill Team gauntlets that print doesn't allow yet. The first two are "for every 5 models" limits, the third a shared minimum. Atalan Jackals' two weapon limits, listed before, now show at the largest size too. High priority.
- **Death Korps Grenadier Squad [Legends] has only one of its two mixes** *(moved from 21.00, 2026-12-25)*: with the Heavy Weapons Team the squad is one model smaller in print. It needs a way to choose between two mixes, as cause (3) above does. Low priority.
- **Reavers and Ynnari Reavers pass a weapon limit in two clicks** *(from 21.00 QA, 2026-12-25; there before)*: add a blaster, then give it to the champion as well: the plain Reaver with a blaster is then over its limit of none. The app warns.
- **A price missing for one Wolf Guard Headtakers mix would pass every check** *(from 21.00 QA, 2026-12-25; today's data is right)*: with one tier taken out, neither `validateUnit` nor the print check says anything, and the app prices that mix by its size. Where a unit has more than one price at a size, require a tier for every legal mix.

## 21.20 Missing options and wrong starting gear

Done 2026-12-28 (21.21 to 21.24, in the archive); this section's list at commit `0728f55`.

## 21.80 Weapon numbers and keywords

Done 2026-12-29 (21.81 to 21.83, in the archive); this section's list at commit `915bda1`.

## 21.30 Rules and datasheet parts not shown

Done 2026-12-30 (21.31 to 21.34, in the archive); this section's list at commit `e0a70f7`.

## 21.40 Missing units: Titans and Unaligned Forces

Done 2026-12-29 (21.41 and 21.42, in the archive); this section's list at commit `6aade1b`. Print check `21.40`: 0 left (7 unfixable differences accepted with checked reasons).

## 21.50 10th edition enhancements

- [ ] **21.50 10th edition enhancements** *(High tier: storage, points maths and screens; review, then QA)*. Done when: A character can take an enhancement of the army's detachment, with its price and text, within the printed limits.

- **10th edition enhancements can't be picked or read** *(from 19.10, 2026-12-22)*: units carry each enhancement's name and price in `options`, but no screen offers them. Their text was only in the overlong ability lists 19.10 cleaned up, so whatever offers them (11.42 adds a picker for 11th) must have the parser read it again.

## 21.90 Limits that hold

- [ ] **21.90 Limits that hold** *(High tier: army screen and wargear engine; review, then QA)*. From the owner's ruling of 2026-12-24 (Decisions in `tasks.md`): what the rules forbid can't be added or chosen. Done when: no click can make a list the rules forbid, except by points. Design, split into 21.91 to 21.94: [`taskImplDesign/21.90-limits-that-hold.md`](taskImplDesign/21.90-limits-that-hold.md).

- **Copies of a unit:** a copy over the limit is refused when added or duplicated, with the reason, where the points ceiling shows its message. Today `armyCompositionWarnings.ts` only warns. Look the limits up first: 3 per datasheet, 6 for Battleline and Dedicated Transports, and whether an Epic Hero may be taken only once, which the app doesn't check at all.
- **A click that lowers a limit** (a smaller squad, another choice) leaves an ordinary unit's picks over it, with a warning. Take them off and name them, as 20.20 does for [Crucible] characters.
- **A saved unit stays in the section it was saved in** *(from 21.00 QA, 2026-12-25)*: 21.00 moved six units between Characters and the other sections, for new units only. In a saved army Chaplain Grimaldus still can't be the Warlord, and the Wardens of Ultramar still can, until the unit is taken out and added again. Move such a unit on load, and say so.
- A saved or imported army that breaks a limit still loads whole, with the warning, and can't be made worse. Reuse what 20.30 builds for its two army limits.

## Questions of the audit, answered

Settled on 2026-12-24 by the owner's ruling that rules are always followed. None needs the owner any more.

1. **Helper datasheets** (A-12: Ripper Swarms, Mucolid Spores, Spore Mines from another unit; only for models that appear in play): not offered in the unit list; a saved army that holds one still loads. → 21.00
2. **Three older Ultramarines characters** (A-14: Captain Sicarius, Lieutenant Titus, Marneus Calgar) print no longer has: look up whether they may still be used, and follow that. → 21.40
3. **Mark of Chaos and other paid extras that belong to detachments:** offered only with their detachment, together with the enhancements. → 21.50
4. **"Up to two of the following"** on Wraithlord and Wraithknights, whether the two may be the same: look it up and follow it. → 21.10
5. **A click that replaces two weapons** (C-04, 50 units) clears both. → 21.24

C-03 (an item on Transcendent C'tan that can never be used) is no fault and needs no task. [Crucible] characters were not compared with their book: that is Batch 17's job.
