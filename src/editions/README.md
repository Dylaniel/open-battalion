# `src/editions/`

What differs between Warhammer 40,000 10th and 11th edition. `getEdition(edition)` gives an `EditionDefinition`: factions, sub-factions, detachments, chapter overlays, the faction file importer, generic units, the army total, the limits on copies of a datasheet (`copyLimits`), the Warlord and exclusion rules (`armyRules`), allied unit limits (`allyRules`) and the composition warnings. 10th is complete; 11th is hydrated from `src/data/public/11th/` and selectable (`selectable: true`). Every army names its edition (`Army.edition`) and everything about it is read from that definition. `selectable` is the one switch: import refuses an edition that is not selectable, and accepts it as soon as it is. A stored army loads as its own edition either way.

## Files

| File | Owns |
|---|---|
| `types.ts` | `EditionDefinition` (incl. optional `detachmentMeta`, `explicitSubFactionDetachments`, `allyOptions11e`) and `FileImporter` |
| `registry.ts` | `getEdition`, `EDITIONS` (in chooser order), `isArmyEdition`, `DEFAULT_LEGACY_EDITION` (what a missing edition means; never changes, and is used only where a stored or imported `edition` is read) and `DEFAULT_NEW_ARMY_EDITION` |
| `tenth.ts` | The 10th definition, including the faction file importer and `getGenericUnits` (which excludes `src/data/units.json` when `NODE_ENV === 'production'`). Its tables are the `src/data/` objects themselves, not copies |
| `tenthCopyLimits.ts` | 10th's `copyLimits`: the numbers, the names that count as one datasheet (each a print or same-character pair), the datasheets a Warlord makes Battleline (`warlordBattleline`) and `selfBattleline` (Belisarius Cawl). A module of its own so the composition warnings can read it without a cycle |
| `tenthUniqueDatasheets.ts` | Names of the datasheets an army may hold once. Its test compares them with BSData; after a data update that adds or renames a character, update this list |
| `tenthWarlordRules.ts` | 10th's `armyRules`: units that must or can't be Warlord (some only in one faction, one lifted by a detachment) and units that exclude others. Made by hand from print (some faction bars and the lift from BSData only); its test checks the names against the data and BSData, and that every Character a faction bar shares with the faction it comes from is barred or excepted with a reason. A module of its own, like `tenthCopyLimits.ts` |
| `tenthAllyRules.ts` | 10th's `allyRules` (`AllyRules`, task 21.42): Unaligned Forces points caps by army points limit, the Titan count (one per Imperium/Chaos army, none beside an Unaligned unit), and `factionAllyCaps` (combined points caps for Legions of Excess, Harlequins and Anhrathe, Blood/Plague/Scintillating Legions). `tenth.ts` passes it to `getArmyCompositionWarnings` |
| `eleventh.ts` | The 11th definition (`selectable: true`; hydrated from `src/data/public/11th/rules.json` and `src/data/public/11th/factions/` with `chapterOverlays` composing the 5 Space Marine chapters over `space-marines.json`; `explicitSubFactionDetachments: true`; `copyLimits`, `armyRules` and `allyRules` null; `calculateArmyPoints` uses `calculateScaledArmyPoints`; `getCompositionWarnings` uses `get11thCompositionWarnings`). Shares no tables or importers with 10th |
| `chapterOverlays.ts` | `ChapterOverlay` and `parseChapterOverlays`, which narrows an overlay JSON file |
| `armyPoints.ts` | `sumArmyUnitPoints`, the plain-sum army total used by 10th edition |

Who reads the definitions: `utils/subFactions.ts`, `utils/chapterRoster.ts` and `utils/rosterLoader.ts` take the edition as a required argument; `utils/armyLimits.ts` (`getArmyTotalPoints`, the copy and exclusion limits), `utils/armyActions.ts` and `utils/rosterConversion.ts` (`armyRules`), `ArmyDetailTab` (warnings), `FactionSelects` (faction list) and `utils/armyIO.ts` (import checks) use the army's or the file's; `utils/editionView.ts` (the Armies tab's toggle) reads the labels and `selectable`; `ArmyCard`, `ArmyHeaderCard` and `EditArmyModal` show a label; `hooks/factionUnitsDecision.ts` takes the generic units.

Stored chapters of an edition with no factions yet: see `isStoredChapter` in `.claude/rules/persistence.md`.

## Import rule

No cycles, so imports go one way:

- A definition may import `src/data/*`, `utils/unitUtils.ts`, `utils/armyPricing.ts`, `utils/armyDefinitions.ts` and `utils/armyCompositionWarnings.ts`. None of those may import the registry. `armyCompositionWarnings.ts` imports `tenthCopyLimits.ts` and `tenthWarlordRules.ts`, which import only types and names.
- `utils/subFactions.ts`, `chapterRoster.ts`, `rosterLoader.ts`, `armyLimits.ts`, `armyActions.ts`, `armyIO.ts`, `storedArmyShape.ts` and `editionView.ts` import the registry, so nothing in this folder may import them.

## Adding an edition

1. Add its id to `ArmyEdition` (`types/army.ts`).
2. Write its definition file, with empty tables for whatever it has no data for.
3. Add it to `registry.ts`: the lookup, `EDITIONS` and `isArmyEdition`.
4. Cover it in `registry.test.ts`, including that it shares nothing with another edition by accident.
