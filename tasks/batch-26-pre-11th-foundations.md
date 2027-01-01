# Batch 26 — Pre-11th foundations & shared contracts

> Promoted on 2027-01-01 from `tasks/parking-lot.md` (Batches 1 PL, 2 PL, 3 PL, 6 PL, and 8 PL) plus the Custodian Guard vexilla entry from `tasks/known-issues.md`, ordered to settle shared engine, schema, export, storage, and wargear-UI contracts once before **Batch 27** (11th edition, formerly Batch 8).
>
> **When a task starts,** move its entry into `tasks/tasks.md` if needed for archiving; `of-git.mjs archive` reads tasks from there.

## Rules for every task in this batch

- **Check each note against the current code first.** Some are weeks old. One that no longer holds is dropped, with a line that says why.
- A note marked "not checked" or "not verified" is a suspicion: settle it against print first. A confirmed difference from the rules is fixed, never left as a choice.
- Work on data or the parser follows "Setup for any 10th parser work" in [`parking-lot.md`](parking-lot.md), and ends with the print check at `NEW 0, GONE 0`.
- When a task is done, remove it from here and archive it in `tasks/TASKS_ARCHIVE.md`.

---

## 27.00 Test and check tools

*(Formerly Batch 8 PL; tooling; review; 6 notes.)* Run first: zero design overhead, and removes friction for every task that follows. Done when: each has a test that failed before.

- **`verify -- --data` can't pass in a worktree linked to another data folder** *(2026-12-29, low, tooling)*: without a source it compares the export with the main data folder; with `OPENBATTALION_DATA_DIR` set, `link-data.test.ts` fails. Until then: plain `verify` plus the export's `--check --source`.
- **The full test run times out on the owner's machine** *(from 21.00's merge, 2026-12-25)*: with Vitest's default number of workers, three of five full runs that day failed, by 2, 3 and 5 tests. The five, in a run with nothing else on the machine, were all time limits (`githooks`, `install-hooks`, `link-data`, `doc-check`, `crucibleView`); of the others only an `of-git` test is known by name. With `--maxWorkers=4` all pass, as they do in CI. `npm run verify` and `of-git.mjs merge` stop on it, so 21.00 was merged by hand after a clean run with four workers. Cheapest fix: a worker cap in the Vitest config; the longest tests are `typeWargear.property.test.ts` and `typeWargear.overSize.test.ts`.
- **Lower the lint line cap for `OpenBattalionTab.tsx`** *(from 11.03, 2026-12-21)*: `ArmyCard` moved out, so the file is 204 lines against a cap of 263 in `.eslintrc.json`. Lower the cap with the next code change there, so it can't grow back unnoticed.
- **Small gaps in `scripts/code-outline.mjs`** *(from 14.10 review, 2026-12-21, minor)*: a test file that declares its own runner (`const it = base.extend({})`) has the tests inside its `describe` blocks left out with no notice; names in the "Close names" and "Available names" lists are cut at 60 characters and can't be pasted back; `Named.run` doesn't resolve for a class expression (`C.run` does); a function in a `for (...)` initializer isn't found. No tracked file is affected. Its exported name `run` also makes `doc-check.mjs map` list nearly every doc under "Other mentions" for this one file.
- **Stricter check scripts** *(from 12.01 review, 2026-12-21, minor)*: `diff-units.mjs` (data repo) ignores unknown flags, so a mistyped `--outside` runs without its assertion and exits 0, and it crashes with exit 1 on invalid JSON instead of exit 2. `doc-check.mjs sizes` lists files with `git ls-files`, so a new unstaged doc over its limit passes locally, and CI doesn't run it on the repo. Its limits leave a lot of room (on 2026-12-23 `ORCHESTRATOR.md` 14 KB against 27, `tasks.md` 17 against 30): lower them.
- **One small guard never built** *(from the December context audit, 2026-12-21; found again 2026-12-23)*: a `prebuild` step that refuses to build while the dev server runs on port 3000 (building then corrupts `.next`). Today only the written rule covers it. (The `commit-msg` git hook shipped in `23.00`.)

---

## 27.10 Rules and numbers the app may miss, plus Custodian Guard vexilla

*(Formerly Batch 1 PL + Custodian Guard from `known-issues.md`; research, then data and army rules; review + QA; 8 notes.)* Settles cross-army/allied caps (`28.53`), Warlord-granted Battleline / army-rule enforcement (`28.52`), and `inPlayOnly` duplicate blocking / equipment stat modifiers (`28.60`) before Batch 27. Done when: each is checked against print, and every real difference is fixed and tested.

- **"No Battleline units" although a Warlord makes some** *(from 21.91, 2026-12-28; there before, low)*: the warning looks only at the Battleline section, so an army whose Battleline is Wazdakka's Warbikers or Belisarius Cawl still gets it.
- **Items that change their bearer's weapon numbers** *(from 21.35's design, 2026-12-30; not checked against the weapon rows yet)*: Grav Talon, Soul Trap and Spotter, on 4 units. The weapon rows may not count them.
- **Some fixed equipment may not be listed** *(from 21.98's design, 2026-12-30; not checked against print's equipment lines yet)*: the Endurant shield, the Refractor Field, the Serpent shield and the Company Champion's shield seem to stand only among the unit's abilities, not in its equipment.
- **Units from another army without their cap** *(from 21.94's research, 2026-12-28; not verified)*: Genestealer Cults, Emperor's Children, Imperial Knights and Drukhari offer units that belong to another army or to a detachment the app may not offer, with no limit on their points.
- **Duplicate still copies a unit that is no longer offered** *(from 21.41's QA, 2026-12-29, low)*: a saved Death Company Intercessors, Land Raider Banisher or other unit marked `inPlayOnly` can be duplicated up to its copy limit, although the picker doesn't offer it.
- **Two army rules are not enforced** *(21.94, 2026-12-28)*: the Ynnari detachment, which the app doesn't offer, makes Yvraine or The Yncarne the Warlord; and the caps on an Agents of the Imperium retinue and its characters. Also unconfirmed, for want of the detachment's print: whether the daemon Characters in World Eaters, Death Guard and Thousand Sons may be Warlord.
- **A special weapon taken off at 11 to 19 models may not go back on** *(21.93, 2026-12-30, low; there before)*: Cadian Shock Troops, Catachan Jungle Fighters and Death Korps of Krieg. "+" is refused by the plain troopers' minimum that the data derives for 20 models; at 10 and 20, the only sizes print has, it works.
- **A Custodian Guard can't take the vexilla without a shield** *(from `known-issues.md`, found in 21.35's design, 2026-12-30; there before)*: Adeptus Custodes, Custodian Guard. Print lets one model swap its guardian spear for the vexilla set with or without the praesidium shield; the app has only the one with the shield. Checked: print's saved options table. Severity: low. Recommended: a hand fix in the parser, with the next 10th edition data task.

---

## 27.20 Names, headings and ability texts

*(Formerly Batch 3 PL; data export and screen; review + QA; 5 notes.)* Settles prose-free `publicExport.ts` normalization (markup stripping, trailing colons, keyword casing) and selectable-ability grouping once before Batch 27 (`28.00`–`28.60`). Done when: a script over all units finds none of these.

- **Small text faults** *(from 18.00 QA; there before)*: "Choose a allegiance" (`chooseLabel` in `typeWarnings.ts` and `wargearSelection.ts` always writes "a"); raw markup such as `^^**Legiones Daemonica^^**` in ability text, in all 34 files. And the same weapon keyword with different capitals (Anti-*, Sustained Hits, Devastating Wounds, Rapid Fire, Ignores Cover; 21.80 made Twin-linked uniform); the print export mixes capitals too, so no source decides.
- **Abilities to choose from aren't marked as a choice** *(from 19.10 QA, 2026-12-22)*: Magnus, Angron, Abaddon and six others say "select one of the abilities in the ... section", but the three stand in the list like any other. Needs a group name on the ability in the data, and a heading on the unit page and in Battle Mode.
- **Old weapon names left in group headings, and a small guard** *(from 21.83's review, 2026-12-29, low)*: after 21.83's renames two model group names and a shared limit's name on Fortis Kill Team still say "superfrag/superkrak missile launcher" where the gear says "rocket launcher", and Kommandos' model group "Kommandos w/ Kustom shoota" carries "Speshul Kommando shoota". Needs a display-only rename for group names. And `gearFixes.ts` doesn't refuse one item listed twice in the same append list.
- **`[Crucible]` ability options show their name twice** *(from the Batch 23 live browser QA, 2026-12-27, minor; new with the prose-free data)*: the option's label is the ability's name, and `OptionDetail` in `CrucibleChoiceSections.tsx` prints the same name under it, now without a text. 490 of the 501 ability options, on all 90 characters; the other 11 repeat it with "(Aura)" added. Leaving out a line that equals the label and has no text would do it.
- **Three ability names end in a colon** *(from the same QA, 2026-12-27, minor; the source writes them so)*: "Cegorach’s Favour:" (Troupe Master, in Aeldari and Drukhari) and "Pelt of the Doppelgangrel:" (Lukas the Trickster [Legends]). Trim it in the public export (`scripts/bsdata/publicExport.ts`) or in `abilityParts`; the other 1,775 units have none.

---

## 27.30 Saved armies in rare states

*(Formerly Batch 6 PL; storage; review + QA; 5 notes.)* Hardens storage-full deadlocks, multi-tab backup races, and silent over-max squad shrinks before Batch 27 bumps `StoredArmy` (`28.51`), adds 11th hydration/stubs (`28.60`), and adds 10th→11th translation (`28.70`). Done when: no state in the notes changes or blocks an army without telling the player, and no save is lost.

- **Full browser storage leaves no way out inside the app** *(from 21.92's review and QA, 2026-12-28; low)*: when a load needs a backup and storage is full, the armies are read-only, and then deleting an army or a backup is blocked too, so the player can't free space there. After a plain section move with full storage the message says the change "was undone", although the screen shows it; nothing is lost, and the move repeats until a save works.
- **Two identical backups with two tabs open** *(from 21.92's QA, 2026-12-28; seen once, low)*: two tabs that load the same text at the same moment can each store a backup of it.
- **A squad saved with too many models of one kind loads smaller without a word** *(from 21.12's re-test, 2026-12-28; hand-made save, not verified in code)*: Death Company Marines with Bolt Rifles saved with three "alternate weapons" models (two are allowed) load with nine models instead of ten. A real save can get there only if a later data update lowers a maximum.
- **"+" then "-" can leave a model on its variant entry** *(from 16.10 QA, 2026-12-22, trivial)*: on six squads (Death Company Marines, Paladins and others) the stored composition keeps one model on "w/ alternate weapons", now that this entry has a starting weapon. Items, price, limits and the roster line are the same; only the stored data differs. `removeClean` in `typeWargear.ts` could prefer the plain member.
- **Junk stored `wargear` passes through some clicks** *(from 8.03 QA, minor)*: a non-object or malformed `unit.wargear` survives a header or one-model click unchanged, and `null` throws in `ownEntry`, in the old and the new wargear views alike. Not reachable from the app, since load runs `sanitizeWargear`; a guard in the wrappers would close it.

---

## 27.40 Buttons that say why and what to do

*(Formerly Batch 2 PL; screen and wargear reasons; review + QA; 8 notes.)* Cleans up `typeReasons.ts`, touch-accessible reasons, and radio clearing so `28.60` inherits a clean wargear UI. Done when: every case in the notes shows a reason that, followed, makes the button work.

- **A saved unit with too many models of one type, two small leftovers** *(from 21.00 QA, 2026-12-25, low; only a hand-edited save can hold such a unit, as far as known)*: while the unit as a whole is not above its largest size, the type's "-" can be off although the type is over its number (Sicarian Infiltrators with two Princeps in a unit of 5; Proteus Kill Team [Legends] with seven veterans). A way out exists (add a model first, or "Remove" a weapon), but the Princeps' reason says only "At the fewest models". And when "-" brings a type with a fixed number back to it, the counter goes and the keyboard focus should fall back to the page (`WargearTypeBlock.tsx`; read in the code, not tried).
- **A disabled "-" that doesn't say what to do** *(from 21.24 QA, 2026-12-28, minor)*: "Can't remove with the current choices" shows on the Hernkyn Yaegir specialists while the squad has revolvers (press "-" on the revolver first) and on a new Crisis Battlesuits [Legends] Shas'ui's burst cannon (add another weapon first); Crisis Fireknife's Shas'vre gives no reason at all. A "+" that is closed because another model of the squad holds a swapped weapon says only "At its limit" (Command Squad [Legends]: put the plasma pistol back before the second pair of claws). Deathwatch Veterans saved at full size without their Sergeant: his "+" says "Not available with the current choices", not that a Veteran must go first (21.11 QA). `getItemReason` in `typeReasons.ts`.
- **A checkbox's hint starts with "+" or "-"** *(from 21.97's QA, 2026-12-30, low)*: "+ also removes 2 Grenadier" sits beside a checkbox, which has no such button; the plural is missing too (`WargearEffectNote.tsx`, there since 8.04).
- **"At its limit" on a weapon nobody carries** *(from 21.12's QA, 2026-12-28; low)*: when a shared limit blocks a "+", the reason doesn't say that another weapon used the limit up. The reasons are tooltips and screen-reader text, so a touch user sees none of them.
- **A swap that is blocked without a reason** *(from 16.20 QA, 2026-12-22; there before)*: on the Krieg chainsword veteran, picking the plasma pistol greys out the bolt pistol and the reverse, and nothing says to go back to the laspistol first.
- **Two minor `Broadside Battlesuits` UX notes from 21.14 browser QA** *(2026-12-29, low)*: under `Broadside Shas'vre`, the heading reads `Support Systems (0-2)` / `1 of 2` even when 1 Secondary Weapon + 1 Support System fill the shared cap of 2 (cap enforcement itself is accurate); and `Secondary Weapons` renders a radio group with no explicit "None" option to clear it back to 2 Support Systems.
- **The "Removed" line gives no counts** *(from 21.95's QA, 2026-12-30, cosmetic)*: when one "-" takes two copies of a weapon, one with the model and one off by a limit, the line names it twice; the button's hint says "2".
- **A "-" that is off without saying what to do first** *(from 21.93, 2026-12-29, low)*: with 8 Atalan Jackals and 2 Wolfquads the Jackals' "-" is rightly off, but the reason ("Can't remove more with the current choices") doesn't say that a Wolfquad has to go first.
