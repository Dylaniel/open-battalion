# Batch 26 — parking-lot fixes

> Condensed on 2026-12-30, at the owner's request, from 52 notes in [`parking-lot.md`](parking-lot.md). The notes stay there word for word, between the markers "Condensed into proper tasks", under the number of their task: read that section before starting one. **Not started; its place in the order of work waits for the owner.**

For every task:
- **Check each note against the current code first.** Some are weeks old. One that no longer holds is dropped, with a line that says why.
- A note marked "not checked" or "not verified" is a suspicion: settle it against print first. A confirmed difference from the rules is fixed, never left as a choice.
- Work on data or the parser follows "Setup for any 10th parser work" in the parking lot, and ends with the print check at `NEW 0, GONE 0`.
- When a task is done, delete its section in the parking lot.

## Tasks

- [ ] **27.00 Rules and numbers the app may miss** *(research, then data and army rules; review, QA; 7 notes; do this one first)*. Weapon numbers that Grav Talon, Soul Trap and Spotter change; fixed equipment that stands only among the abilities; units of another army with no limit on their points; the two army rules that aren't enforced (Ynnari Warlord, Agents of the Imperium retinue); "No Battleline units" although a Warlord makes some; Duplicate on a unit that is no longer offered; a special weapon that can't go back on at 11 to 19 models. Done when: each is checked against print, and every real difference is fixed and tested.
- [ ] **27.10 Buttons that say why and what to do** *(screen and wargear reasons; review, QA; 8 notes)*. A disabled "+" or "-" names what blocks it and what to change first; hints fit the control beside them; the "Removed" line counts; a choice can be cleared again. Reasons must reach touch users too. Done when: every case in the notes shows a reason that, followed, makes the button work.
- [ ] **27.20 Names, headings and ability texts** *(data export and screen; review, QA; 5 notes)*. "Choose a allegiance"; raw markup in ability texts; keyword capitals; old weapon names in headings; ability names shown twice or ending in a colon; abilities to choose from under a heading of their own. Done when: a script over all units finds none of these.
- [ ] **27.30 Battle Mode, statlines and picker preview** *(screen; review, QA; 5 notes)*. Long unit names on cards; lasting rules listed under their own phase too; whose statline or save a preview shows; which item changed which number. The phase wordings no data has yet are checked again with the 11th edition data. Done when: each reads right at 320 px.
- [ ] **27.40 Layout, pop-ups and keyboard focus** *(screen; review, QA; 8 notes)*. The unit menu near the bottom bar; very long names; pop-ups the keyboard can leave; where the focus goes after Cancel; rows under a sticky message; blanks around army names; edge-to-edge bars and the missing icon. The look of the two "copy the text yourself" pop-ups stays (owner). Done when: each is fixed at 320 px, by touch and by keyboard.
- [ ] **27.50 Saved armies in rare states** *(storage; review, QA; 5 notes)*. A way out when the browser's storage is full; two equal backups from two tabs; a squad that loads smaller without a word; leftovers in stored picks. Done when: no state in the notes changes or blocks an army without telling the player, and no save is lost.
- [ ] **27.60 10th edition parser cleanup** *(parser; review; 7 notes)*. Guards and search limits no unit reaches today, dead code, and comments and test titles that are no longer true. Done when: the parser gives the same data byte for byte. Best done with the next task that touches the parser.
- [ ] **27.70 Test and check tools** *(tooling; review; 7 notes)*. Tests that time out with the default number of workers; `verify -- --data` in a linked worktree; gaps in `code-outline`, `doc-check` and `diff-units`; no build while the dev server runs; one lint cap; ally limits that read 10th edition's rules directly. Done when: each has a test that failed before.

## What stayed a note

Eight notes are no task: three display choices and two ideas that are the owner's to decide; a limit on command output (unproven, with a risk for reviews); model type names (left alone so that saved armies keep loading); and the old wargear code, which 21.99 is removing.
