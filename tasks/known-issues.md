# Known issues

> Verified faults waiting for the end of the batch that found them. Not a parking lot: **every entry leaves at the end of the batch**, when the owner and the orchestrator go through the list together and give each one a task and a batch, or drop it. Rule: `.agents/ORCHESTRATOR.md`, "Where a finding goes".

What belongs here: the app or its data differs from the rules, checked against print or the official wording. Add it in the same turn it is confirmed, without asking. An unchecked suspicion goes in [`parking-lot.md`](parking-lot.md) until it is checked. This repo is public: name units and faults, never stats, prices or rules text; the values go in the data repo.

One entry each, in this form:

- **What is wrong, for a player** *(found in task, date; new or there before)*: units affected; source checked; likely cause; severity; recommended task.

## Waiting

The two entries on the rules page wait for someone to look in the physical book (walkthrough of 2026-12-24); until then the page's version stays. An entry marked **provisional** is on hold by the owner's word: it stays here past the end of a batch, and nobody builds it until the owner takes it up again.

- **The meltagun of the three Emperor's Children [Crucible] characters may be a mistake on the rules page** *(found in 20.10, 2026-12-24; new: BSData doesn't offer them the weapon at all)*: Champion of Excess, Excruciator, Flawless Champion. We follow the page (owner's rule: where it and BSData differ, the page wins). But it gives this meltagun the numbers of the plasma gun two rows below it, unlike every other faction's meltagun on the same page and unlike this faction's own printed one. The page is a transcription, so a copying mistake is likely; only the book can settle it. Severity: low. Recommended: keep the page's numbers until someone can look in the book, then change four rows per character in the data repo's `10th/stat-corrections.json`.

- **The rules page for the [Crucible] characters has more details that look like slips** *(found in 20.20, 2026-12-24; the page's, not ours)*: the Death Guard's supercharged plasma pistol, the World Eaters combi-bolter, the army rule of the Null Maiden, and the three Chaos Daemons characters, which have no invulnerable save on their cards although ordinary daemons have one. We follow the page in all of them. The full list with values: the data repo's `docs/20.20-page-oddities.md`. Severity: low, but the missing save matters in play. Recommended: keep the page's version until someone can look in the book; then a row each in `10th/stat-corrections.json`.

- **A save that an item gives has no number** *(found in 21.34's design, 2026-12-29; there before)*: 42 units, for example the Vanguard Veterans' storm shield, the Lychguard's dispersion shield and the T'au shield generator. The app names the item, not what it does, as for every item: the effect is in the item's rules text, which the public data leaves out. Print's own statline doesn't show these saves either; it gives them in the item's text. Checked: a script over all 34 private files. Severity: medium, since a player who picks a shield can't see its save. Task 21.98, which sets the save for the models that hold the item, as [Crucible] characters already do; a squad where only some models hold it needs their number too.

- **An item that changes another number of the model doesn't change it on screen** *(found in 21.98's design, 2026-12-30; there before)*: items that give wounds (about 36 units, storm shields among them), toughness, a better armour save, Move, OC or Leadership. The app names the item; the statline stays the same when it is picked or put back. Some statlines already include the item's effect, so each unit needs a look. Checked: a script over all 34 private files, reading the items' own texts. Severity: medium for wounds, low for the rest. Task 21.35, which builds on 21.98's way of finding items and holders.

- **A unit keeps its old faction's version when the army's faction or chapter changes** *(from 21.31's QA, 2026-12-28, there as a parking-lot note; counted in 21.96, 2026-12-30; there before)*: some datasheets have the same name in two rosters but not the same points, gear or stats: 69 names, for example Chaos Rhino, Helbrute, Rhino (Grey Knights and Space Marines), Impulsor and Terminator Squad (Black Templars and the other chapters). After an allowed change the unit keeps the version, and the points, of the faction it was added under. Checked: a script over the 34 public rosters, which the print check compares with print. Severity: medium where the points differ (38 names), low otherwise. Task 21.43: after an allowed change, load each such unit from the new roster as a saved army is loaded, keep the picks that still exist, and name what was dropped or repriced.

- **A Custodian Guard can't take the vexilla without a shield** *(found in 21.35's design, 2026-12-30; there before)*: Adeptus Custodes, Custodian Guard. Print lets one model swap its guardian spear for the vexilla set with or without the praesidium shield; the app has only the one with the shield. Checked: print's saved options table. Severity: low. Recommended: a hand fix in the parser, with the next 10th edition data task.

The 21 faults of 21.70 went to the tasks of [Batch 18](batch-18-10th-print-faults.md) on 2026-12-24.

A fault the print check lists has its title here as `waiting` in the data repo's `.claude/skills/data-checks/print-differences/`, so **don't change a title here alone**: when an entry gets a task, change its groups there to that task in the same turn.
