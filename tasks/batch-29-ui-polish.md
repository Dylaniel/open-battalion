# Batch 29 — Two-edition UI polish

> Promoted on 2027-01-01 from `tasks/parking-lot.md` (Batches 4 PL and 5 PL), scheduled **after Batch 27** (11th edition) and **Batch 28** (10th enhancements + parser retirement) so Battle Mode cards, 7-column `InSv` statlines, modals, sticky notices, and focus restoration are polished once across both editions.
>
> **When a task starts,** move its entry into `tasks/tasks.md` if needed for archiving; `of-git.mjs archive` reads tasks from there.

## Rules for every task in this batch

- **Check each note against the current code first.** Batch 27 and Batch 28 will have changed Battle Mode, stat grids, modals, and `ArmyUnitRow`; drop any note that no longer holds, with a line that says why.
- When a task is done, remove it from here and archive it in `tasks/TASKS_ARCHIVE.md`.

---

## 30.00 Battle Mode, statlines and picker preview

*(Formerly Batch 4 PL; screen; review + QA; 4 notes.)* Done when: each reads right at 320 px across both editions.

- **Battle Mode cuts off long unit names** *(from 18.00 QA, 2026-12-22; there before)*: names of about 40 characters run past the card edge and squeeze the rule's title (`shrink-0`, `BattleModeRuleCard.tsx:26`; "Herald of Slaanesh on Steed of Slaanesh [Legends]").
- **Battle Mode: list a lasting rule under its phase too** *(from 11.12, 2026-12-22)*: a rule used in one phase whose effect lasts longer ("after shooting, move, then no charge") gets no phase, so it isn't listed under Shooting. Showing it under its own phase and still in the no-phase group in the others would help without hiding anything.
- **Two small display points from 21.34's browser QA** *(2026-12-30, minor)*: a Kill Team without Terminators still says in the picker and Battle Mode which save its Terminators have; and the picker's preview shows the leader's statline without saying whose it is (the Howling Banshees' row shows the Exarch's Wounds).
- **Four small display points on items that change numbers** *(from the browser QA of 21.98 and 21.35, 2026-12-30, minor)*: "* Changed by ..." stands once under all statlines and doesn't say which number each item changed; "each" in "W +1 each: Shield Drone ×2" means each drone but can read as each model; an INV column that comes from an item doesn't name it; the Rampart Crest of Kâhl and Ûthar has no line, because their own save is better, although it helps the unit they lead (the ability is listed).

---

## 30.10 Layout, pop-ups and keyboard focus

*(Formerly Batch 5 PL; screen; review + QA; 8 notes.)* The look of the two "copy the text yourself" pop-ups stays (owner). Done when: each is fixed at 320 px, by touch and by keyboard.

- **Army screen, two small layout faults** *(from 22.20 QA, 2026-12-23; there before)*: the ⋮ menu of a unit just above the bottom bar opens partly out of sight, and scrolls only with the pointer on the menu (moving the list by itself when the menu opens is risky: a second tap could land on "Delete"); a unit name that is one very long word makes the screen scroll sideways (`ArmyUnitRow.tsx`; no real unit has one).
- **Two older pop-ups are not a native `<dialog>`** *(2026-12-23, low)*: the two "copy the text yourself" pop-ups (`ExportArmyControl`, `ExportAllArmiesControl`), so the keyboard can reach what is behind them. The owner looked at them and finds them fine as they look (22.30).
- **Delete pop-up, three small leftovers** *(from 22.20 review and QA, 2026-12-23, low)*: after Cancel on a unit the keyboard focus falls back to the page, not to its ⋮ button; "Delete all armies?" stays open when another tab has just emptied the list; so does a backup's question when another tab removed that backup. The last two were so before.
- **Minor modal & notice cleanups** *(from 8.32 review and QA, 2026-12-17)*: neither `NewArmyModal` nor `EditArmyModal` trims leading/trailing whitespace on army names (`NewArmyModal.tsx` also relies on native `required` `<select>` validation instead of `noValidate` + `getArmyFormError`); and after a lossy migration sets `loadNotice`, running Clear All on Profile removes the retained old copy without auto-clearing `loadNotice` on the Armies tab.
- **Minor UI refresh polish notes** *(from 9.10 screenshots, 2026-12-19)*: `ArmyTopBar`, `UnitDetailTab`, and `BattleModeTab` sticky headers sit inside `<main>`'s `px-4` padding showing 16 px canvas side strips rather than edge-to-edge bars; and dev server logs a single 404 (no `favicon.ico` in repo).
- **A sticky message covers a focused row** *(from 21.95's QA, 2026-12-30, minor; there before)*: on the army screen the scroll margin allows for the top bar only, so while a refusal or notice stands, tabbing backwards can put a focused "Add" button partly under it. The header card's Edit, Export and Download buttons have no margin at all.
- **Long names in an import message aren't shortened** *(from 21.95's QA, 2026-12-30, low; there before)*: a name or option id of 150 characters or more is printed whole in the lost-choices sentence. Only a hand-edited file has one.
- **Three minor `[Crucible]` screen polish notes** *(from 20.30 browser QA, 2026-12-24, minor)*: on `Ghost Warrior [Crucible]` with two `Bright Lance` picks, `Starcannon` is hidden at cap 0 per `20.00` design rather than shown disabled as `20.00-crucible-worked-examples.md` worded it; on `Battlesuit Veteran [Crucible]`, picking `Semi-automatic grenade launcher` alone before `Pulse carbine` shows generic `"Choose: Ranged weapons."` at `1 of 2 chosen`; opening a unit from `ArmyDetailTab` retains `<main>.scrollTop` (pre-existing).
