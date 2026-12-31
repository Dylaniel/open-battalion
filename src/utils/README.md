# `src/utils/` and `src/hooks/`

Business logic lives here, not in components. Components render and call these functions. This file is a map: which file owns what, and what to check when you change it. The detail is elsewhere, once:

- **How a module works:** its header comment. Read it before changing the module.
- **Storage, import, points:** `.claude/rules/persistence.md`, `army-import.md` and `points-and-unit-size.md`. Each loads by itself when you open a file it covers.
- **Why:** `designs/6.19-stored-army-references.md` (stored armies), `8.00-wargear-by-model-type.md` (the unit screen) and `21.90-army-limits.md` (what an army may hold).

## Files

### Units, points and rosters

| File | Owns |
|---|---|
| `armyDefinitions.ts` | The unit categories (`CATEGORIES`, checked against `Army` and `StoredArmy`), `getArmyUnits`, `isValidPoints` and `inListOrder` (the card order). Imports types only, so any module may import it |
| `unitUtils.ts` | Points, model counts, minimum size, `hasSizeRaisedMin`, unit ids, `SUPPORTED_FACTIONS` (re-exported from `data/factions.ts`), `createArmyUnit`, `copyArmyUnit` (Duplicate), `describeUnitComposition` (the roster line: one entry per type name, so same-named types are added up), `getStartingComposition` (a new unit's models). Imports the type layer (`typeItems.ts`, `modelTypes.ts`) to price paid wargear, so neither may import it, nor anything that does |
| `resolveUnit.ts` | A [Crucible] character as its picks make it: `resolveUnit` (statlines, abilities, weapons), `describePickChanges`, `getStatlines`. For drawing only |
| `itemEffects.ts` | What held items change on the statlines (`ModelGroup.itemEffects`, `Unit.itemEffects`; types in `../types/itemEffect.ts`): `drawItemEffects` (numbers, notes, marks per statline), the picker's default squad and Battle Mode's item save cards. A type with no models shows what its first model would have. For drawing only |
| `crucibleView.ts` | [Crucible] unit screen helpers: pick change/keyword/weapon-profile lines, companion limit notes, `weaponStep` footers, empty-section text, ordered `getCrucibleSections` |
| `pointTiers.ts`, `itemPrice.ts` | Leaf modules both sides import: the usable point tiers; an item's key and the price of one copy (`Unit.wargearPoints`) |
| `unitNormalize.ts` | `normalizeStoredUnit`: repairs one unit built from storage or a file; leaves a `missingDatasheet` stub alone |
| `rosterLoader.ts` | `loadRoster(roster, edition)`: a faction's or chapter's units plus the generic ones, cached per edition; `isKnownRoster`; `rosterKey` and `formatRosterName` (a roster name means nothing without its edition); `loadPickerUnits` (generic units when a load fails) |
| `chapterRoster.ts` | `composeChapterRoster`: base faction units plus a chapter's overlay; `getChapterOverlay` |
| `subFactions.ts` | Faction and chapter rules: `getRosterName`, `unitMatchesArmy`, `resolveFactionSelection`, `getDetachmentOptions`. Tables come from `../editions/`, for the edition each call passes |
| `factionChange.ts` | A change of faction or chapter: refused while the army holds a datasheet the new roster doesn't have (matched by name; one the picker hides still counts), or when that roster can't be loaded; the warning for an army that already holds one |
| `rosterConversion.ts` | After that change every unit takes the new roster's datasheet, with the same models: picks kept by id, or by item name where there is room, the rest removed and named in a notice; standard gear the new version only offers becomes a pick; the edit is refused if a unit can't keep its models or weapons (judged on findings, not warning words) or an army limit breaks. An unchanged roster converts nothing. Also the army list's notice (`shownListNotice`) |
| `unitChanges.ts` | `isUnitChanged`: whether an army unit differs from a freshly added one, so delete asks first |
| `uniqueDatasheets.ts` | `dedupeIdenticalDatasheets`: the picker lists identical datasheets once; `withoutInPlayOnly`: it leaves out `inPlayOnly` ones |
| `armyCategories.ts` | Category name to unit roles and army arrays, `isOfferedUnder` (allied units by `allyGroup` under Allied Units only), and the inverse: `moveUnitsToRoleSections` moves a saved or imported unit to its datasheet's section, with the message for it |
| `armyLimits.ts` | The 4,000-point ceiling, the 10-army limit (with the per-edition counts shown when full), `getArmyTotalPoints`, and the army limits on adding (`keepWithinArmyLimits`: [Crucible], copies of a datasheet, units kept apart, allied units, `armyMax`, ceiling) |
| `allyLimits.ts` | Allied unit limits (`Unit.allyGroup`, task 21.42): Unaligned points cap by army points limit, Titan count, and no Titan beside an Unaligned unit. Refusals (`getAllyGrowthError`) and warnings (`getAllyBreaches`) share the same rules from the edition's `allyRules` |
| `armyActions.ts` | What add, Duplicate, Make Warlord and delete do to an army: the new army, why it was refused, and what else changed (the Warlord mark moved) |
| `armyRules.ts` | Which units must be the Warlord, can't be (allied units always barred), or can't be in an army together: refusals, breaches and the automatic mark. Names come from the edition's `armyRules` |
| `unitCopyLimits.ts` | Copies of a datasheet (3, 6, or 1 for a unique one): which names count together, which datasheets the army's Warlord makes Battleline, the counts and the refusal line. Numbers and names come from the edition's `copyLimits` |
| `armyForm.ts` | Army form checks, `buildNewArmy`, `applyArmyEdit` (keeps the id and the edition), reading typed points (digits only, never rounded) |
| `armyCompositionWarnings.ts` | Non-blocking 10th-edition warnings: Warlord, Battleline, allied units (via optional `allyRules` from the edition definition, default `null`), and loaded or imported armies that break a Warlord or exclusion rule or are over a copies, [Crucible] or `armyMax` limit |
| `characteristics.ts` | How statline and weapon values are shown (`—` none, `?` unknown, inch mark, roll `+`, `N/A` for a 10th weapon with no skill), which units get the INV column, grouping of weapon profiles |
| `invulnerableSave.ts` | How the invulnerable save is shown, built from the statline fields: the starred value, the lines under a statline, the picker's lines where models differ or only an extra statline has one, Battle Mode's cards, and which ability lines the number replaces. Why: `designs/21.30-names-and-numbers-shown.md` |
| `abilityDisplay.ts` | `abilityParts`: a rule's name and trimmed text, omitting text when absent or blank so views print `Name:` only when text exists and never invent filler |
| `chapterRule.ts` | `shownAbilities`: the abilities to list for a unit in an army. A Space Marines datasheet can list both Oath of Moment and Templar Vows; only the chapter's one is shown, in place of the other where a datasheet lists just that. Every view that lists a unit's abilities goes through it, so it also leaves out the Transport and Orders lines whose number is shown and, in 10th, the invulnerable save line |
| `unitNumbers.ts` | The line under the statlines, "Transport capacity" (of the current picks) and "Orders", and the ability lines it replaces |
| `battleModeRules.ts`, `rulePhases.ts` | What Battle Mode lists in a phase (unit rules and detachment bonuses, the no-phase group, 11th Core Stratagems); which phases a rule's text says it is used in |
| `editionView.ts` | The edition toggle: which armies show and can be opened, what an import does to it, the Reference tab's own choice, the header pill, the hidden-armies line |
| `referenceData.ts` | `getReferenceGuide(edition)` (guides in `../data/editions/`), the search inside its cards, and the note shown above either guide |

### Wargear and the unit screen

The screen works by model type; the per-group modules underneath judge every limit.

| File | Owns |
|---|---|
| `wargearLimits.ts` | Effective limits from a datasheet's `limitModifiers` and the unit's state (`effectiveModelBounds`, `effectiveGroupBounds`, `effectiveOptionLimits`, `effectiveUnitGroupBounds`, `effectiveUnitOptionLimits`). The parser imports it too: keep its imports type-only, and run `repro-check.mjs` (`data-audit`) after changing what it computes, because the point tiers rest on it |
| `wargearSelection.ts` | The per-group engine: stored picks, derived defaults (which give way to a lowered cap), starting picks (`startingWargear`), `carrierCount` for bundle child groups (`parentOptionId`), `changeWargear` (every click takes off the picks over a cap it lowered), warnings, and `dropImpossiblePicks` ([Crucible] only: picks over a lowered cap, and every pick whose cap is 0) |
| `sharedLimits.ts` | Limits over several model groups or options together (`Unit.sharedLimits`): counts, breaches, warning text. Read by both engines. The header "+"'s way out of a dead end is `countByAnyModel` (`typeWargear.ts`; `sharedLimits.reach.test.ts`; its cost, `sharedLimits.cost.test.ts`), only for a type with header buttons |
| `unitGear.ts` | The unit-level gear and keyword choice engine (task 21.22): `effectiveUnitWargear`, `stripRedundantUnitDefaults`, `changeUnitWargear`, `buildUnitGearView`, `collectUnitGearFindings`, `formatUnitGearWarning`, `getUnitGearWarnings`. Never imports `unitUtils.ts` |
| `modelTypes.ts` | Which model groups are one model type, its kind and its base member |
| `typeItems.ts`, `typeFindings.ts` | Internals of the type layer: a type's items and their counts (`countUnitItems`, which pricing reads); what breaks a limit (model, per-group wargear, and unit-level gear), a required model that is missing included |
| `typeWargear.ts` | The type screen's view and clicks: `getTypeViews`, `changeTypeItem`, `changeTypeCount` ("-": `removeTypeModel`; the swap between two make-ups of `Unit.modelSwap`: its header) |
| `typeRemoval.ts` | What a click takes away: which model leaves on a "-", which picks come off with a lowered limit, and the names to show, the "-" hint's included (sweep: `typeRemoval.sweep.test.ts`) |
| `unitTypeWargear.ts` | The same over an army unit, plus unit-level gear (`getUnitGearView`, `applyUnitGearChange`) and the line for what a click took away (`describeRemovedPicks`, `nextRemovedPicks`). The screen calls this one |
| `typeWarnings.ts`, `typeLabels.ts`, `typeReasons.ts` | The screen's warnings, type names and disabled-button reasons |
| `unitWargear.ts`, `unitWarnings.ts` | The older per-group screen modules. No screen calls them; tests check the type layer against them |

### Storage

| File | Owns |
|---|---|
| `storedArmies.ts` | Every read and write of saved armies: load, save, back up |
| `types/storedArmy.ts` | The stored types, `ARMIES_V2_KEY`, `ARMIES_SCHEMA_VERSION` |
| `storedArmyShape.ts` | The one sanitizer for the stored format, shared by storage and import |
| `storedArmyHydration.ts` | Stored to in-memory and back (`toStoredArmy`, `hydrateArmies`), stubs, `compareArmyChoices` |
| `armyId.ts`, `armyUnitIds.ts` | New army ids; unique unit ids inside an army |
| `saveOutcome.ts` | Decides one run of the save effect: saved, skipped, or refused and undone |
| `readOnlyList.ts` | What is allowed while the list is read-only or saving is blocked |
| `latestRequest.ts` | Keeps an older, slower load from replacing a newer one |
| `browserStorage.ts`, `storageUsage.ts` | Safe access to `localStorage`; the estimate of space used |
| `backupDisplay.ts` | Wording for backups |

### Import, export, hooks and test helpers

| File | Owns |
|---|---|
| `armyIO.ts` | Export, and the sync half of import: untrusted text to stored armies plus warnings |
| `armyImport.ts` | The async half: hydrate, check the ceiling, collect warnings. Never rejects |
| `armyFileName.ts` | Safe download file names |
| `hooks/useFactionUnits.ts`, `hooks/factionUnitsDecision.ts` | The unit picker's list, over `loadRoster`; which roster it wants, the load (and whether it failed), and whether the loaded units are current. The whole roster comes beside the list (`rosterUnits`) |
| `hooks/useArmyViewState.ts`, `hooks/armyViewDecision.ts` | Which army is open or being edited, by id; when a view must close |
| `hooks/useRemovedPicks.ts` | The unit screen's "Removed" line: cleared when the stored list is put back or replaced |
| `fakeStorage.ts`, `testRealData.ts`, `testEditions.ts`, `testPaidUnit.ts`, `testSharedUnit.ts`, `testMakeupUnits.ts`, `testRemovalOracle.ts` | Tests only: an in-memory `Storage`; `REAL_DATA_DIR` / `HAS_REAL_DATA` (the tracked prose-free `src/data/public/`) and `PRIVATE_DATA_DIR` / `HAS_PRIVATE_DATA` (optional private link for `raw-data/` or verbatim prose tests); made-up 11th edition data put into the registry for one test; a made-up unit with paid items; made-up units with shared limits; made-up units for `pointsByType` and `modelSwap`; `testCrucibleUnit.ts`: a made-up [Crucible] character; `testItemUnit.ts`: made-up units whose items change a statline; independent model/name oracle for `typeRemoval.sweep.test.ts` |

## Data flow

- **Catalogue:** `factions-v3/<slug>.json` -> `loadRoster(roster, edition)` -> `useFactionUnits(edition, faction, subFaction)`. The faction file importer and generic units are the edition's own (`../editions/`). `loadRoster` returns a new array each call but shares the unit objects, so never mutate them. It rejects when a faction file fails to load, and a retry then works; the hook turns that into generic units only, with `failed`.
- **Adding a unit:** `createArmyUnit` starts at the minimum size (a unit with `modelSwap` at the standard make-up, `getStartingComposition`) with the datasheet's starting picks, prices it, and gives it a fresh `id`. It records `datasheetId` (the catalogue id) and `roster` (the faction or chapter name), which storage saves as the unit's reference.
- **In memory:** `OpenForgeApp` holds `Army[]` with full `Unit` copies and passes `setArmies` down.
- **Saved, exported and imported** armies are references: the player's choices only, never prices or datasheet text. A unit's `roster` is stored only when it is not the army's own, and is a roster of the army's `edition`. Loading rebuilds each unit from the current datasheet, found by id, else by an exact name that matches one unit. A unit with no datasheet becomes a 0-point stub that saves back the same choices.
- **Order on load and import:** sanitize (`storedArmyShape.ts`) -> hydrate (`storedArmyHydration.ts`) -> repair and reprice (`normalizeStoredUnit`) -> compare and warn -> move units to their section (`moveUnitsToRoleSections`; after the comparison, which matches by section and position).

## Invariants

The rules files hold the storage, import and points invariants. Also:

- `parseStoredEnvelope`, `saveArmiesToStorage`, `getBrowserStorage`, `parseAndValidateArmyJson` and `importArmy` never throw or reject.
- `getSafeUnitPoints` returns a finite number of at least 0 for any data; `getUnitMinModels` is at least 1.
- A refused click in the type layer, and a refused change in `keepWithinCeiling`, returns the same object, so `===` means nothing changed.
- Lookups by id from data or files use own properties only, so a key such as `__proto__` is harmless.
- `useFactionUnits` returns no units while a changed faction or edition is loading.
- A result of `resolveUnit` or `drawItemEffects` never goes into army state: draw with it, and click, price and store the unit as it is. The click functions of `unitTypeWargear.ts` refuse one.
- Only the picker hides duplicate and `inPlayOnly` datasheets. Rosters and saved armies keep every id, so never use the hook's `units` to look up a datasheet by id.

## Before you change X, also check Y

- **`Unit` shape (`types/army.ts`):** a unit's own choice is stored and imported only through `sanitizeStoredUnit` and `toStoredUnit`. Also check `normalizeStoredUnit` and `src/data/README.md`.
- **`Army` shape:** `sanitizeStoredArmy` keeps unknown fields, but `parseAndValidateArmyJson` lists fields by hand. `EditArmyModal` must not send an `id`.
- **Stored unit shape:** `sanitizeStoredUnit`, `toStoredUnit` and `hydrateUnit` must read and write the same fields. A new field bumps `ARMIES_SCHEMA_VERSION`.
- **A new unit category:** add it to `CATEGORIES`, `Army` and `StoredArmy`. The type check then finds the objects that build an army field by field, but not the mappings from category names and unit roles: `armyCategories.ts`, and the category list in `ArmyDetailTab`.
- **A [Crucible] pick's `effect`** changes what is drawn, never a limit (`limitModifiers` do) or a price (`wargearPoints`, `weaponStep`). A new screen that shows a unit's stats, abilities or weapons calls `resolveUnit` first.
- **Item effects** (`itemEffects.ts`) read the composition, the carried items and their caps, and never change a stored unit. A new screen that shows a statline or a save calls `drawItemEffects` after `resolveUnit`; one that lists saves with no statline passes `heldOnly`, so a type with no models adds none. The units, items and fixed holders the data has are pinned in `itemEffects.sweep.test.ts`: a data change that adds or drops one updates the pins.
- **Model types:** `typeId` / `typeName` are not saved (picks are keyed by group id), so changing them in the data leaves saved armies as they are. `moveModel` (`unitUtils.ts`) is the only way a model changes group inside a type. It refuses a move that load would clamp away (`getPotentialBounds`).
- **What counts as a default or a limit** (`wargearSelection.ts`, `wargearLimits.ts`, `getModelGroupBounds`): changes warnings and counters on saved armies at the next load, and the price of a unit with paid items.
- **Limit helpers** are repeated on purpose in `typeFindings.ts` and `wargearSelection.ts`; `typeFindings.parity.test.ts` checks they agree.
- **Pricing or minimum size (`unitUtils.ts`), or how items are counted (`typeItems.ts`, `modelTypes.ts`):** load and import reprice every unit, so saved armies change price silently.
- **Unit ids:** they are unique within an army and mean nothing (`generateArmyUnitId`, `ensureUniqueUnitIds`): never read a datasheet or anything else out of one. `deleteUnit` filters by id, so a duplicate id would delete both units.
- **Faction or chapter data:** `subFactions.ts` is used by load, import, `useFactionUnits`, the picker and `factionChange.ts`. A datasheet renamed in one roster only is no longer the same one to `factionChange.ts`. After a data change, `rosterConversion.sweep.test.ts` names units that can no longer be carried between rosters.
- **Storage key or format:** also the `storage` listener in `OpenForgeApp`, `useArmyViewState` and the backup key prefix.
- **Export format:** files at every `schemaVersion` up to the current one must keep importing (`army-import.md`). A file with no `format` is refused.

## Easy mistakes

- Reading a stored unit's `roster` directly: it is missing for the army's own. Use `withRoster`.
- Using `army.faction` as the roster name. A chapter army is `faction: 'Space Marines'` plus `subFaction`: use `getRosterName` or `unitMatchesArmy`.
- Calling `localStorage` for armies anywhere except `storedArmies.ts`.
- Pricing per model or from `basePoints`, which is only the fallback for a unit with no `pointTiers`.
- Treating 0 points as missing. Some units are free.
- Counting a lossless repair as a loss. Only dropped or defaulted data triggers a backup.
- Mutating inputs. Army and unit objects are replaced, never edited in place.

## Tests

- Tests sit next to the file they cover (`AGENTS.md` §6): `storedArmies.ts` -> `storedArmies.test.ts`. Run `npm test`.
- Test at the boundaries: minimum size, tier round-up, non-finite and negative points, unreadable stored text, oversize or hostile import.
- Use `FakeStorage` (set `quota` or `failSet` to refuse writes), never the real `localStorage`.
- For real units use `testRealData.ts`: `HAS_REAL_DATA` reads the tracked `src/data/public/` dataset (always present on a public clone); gate only tests that need `raw-data/` or verbatim prose on `HAS_PRIVATE_DATA`. Give a test over every unit its own timeout: 5 seconds is too short on a loaded machine.
- `typeWargear.property.test.ts` and `typeRemoval.sweep.test.ts` walk every real unit and take about 30 seconds each. `SWEEP=full` adds states and checks every "-" (about 2 minutes); any `SWEEP` value prints the sweep's numbers.
