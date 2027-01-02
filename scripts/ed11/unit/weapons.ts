// Weapon profiles: pairs the sources' rows by name and melee or ranged, then votes each
// characteristic and each ability tag.

import type { WeaponName } from '../aliases';
import { compareText, sorted } from '../text';
import type { Findings } from './findings';
import { NO_ROW } from './findings';
import { idMaker } from './ids';
import { formatTag, looseKey, nameKey, outputValue, slugify } from './notation';
import { WEAPON_KEYS } from './sheet';
import type { PackSheet, Sheet, SheetSource, SheetWeapon } from './sheet';
import { SOURCES } from './vote';
import type { ReportStatements, Source, Statements } from './vote';

export interface Weapon {
  id: string;
  name: string;
  /** The weapon's name, for one of several profiles of one weapon. */
  profileGroup?: string;
  range: number | string | null;
  attacks: number | string | null;
  ballisticSkill?: number | string | null;
  weaponSkill?: number | string | null;
  strength: number | string | null;
  armourPenetration: number | string | null;
  damage: number | string | null;
  abilities: string[];
  /** Tags one source has and the other lacks, with no third to settle it. */
  unresolvedAbilities?: string[];
  /** 40kdc weapon ids this profile belongs to. */
  itemIds: string[];
}

type Rows = Partial<Record<SheetSource, SheetWeapon>>;

const content = (row: SheetWeapon): string =>
  JSON.stringify([row.values, row.tags.map(formatTag).sort(compareText)]);

/**
 * How alike two rows are, most telling first: characteristics shared, tags shared, then (as a
 * negative) tags only one of them has.
 */
function likeness(a: SheetWeapon, b: SheetWeapon): number[] {
  const theirs = new Set(b.tags.map(formatTag));
  const shared = a.tags.filter((tag) => theirs.has(formatTag(tag))).length;
  return [
    WEAPON_KEYS.filter((key) => a.values[key] === b.values[key]).length,
    shared,
    2 * shared - a.tags.length - b.tags.length,
  ];
}

const closestFirst = (a: number[], b: number[]): number =>
  b[0] - a[0] || b[1] - a[1] || b[2] - a[2];

interface Group {
  rows: Rows;
  itemIds: Set<string>;
}

/**
 * The rows of one name, one group per distinct profile. A source repeating a profile is read
 * once; differing profiles of one name are paired with the closest of the other sources'.
 */
function groupsOf(sheets: Sheet[], rows: Map<SheetSource, SheetWeapon[]>): Group[] {
  const groups: Group[] = [];
  for (const { source } of sheets) {
    const distinct = new Map<string, SheetWeapon[]>();
    for (const row of rows.get(source) ?? []) {
      const list = distinct.get(content(row));
      if (list) list.push(row);
      else distinct.set(content(row), [row]);
    }
    // The closest pairs are taken first, so an extra row cannot take another row's partner.
    const lists = Array.from(distinct.values());
    const pairs = lists
      .flatMap((same) =>
        groups.map((group) => ({
          same,
          group,
          score: likeness(same[0], Object.values(group.rows)[0]),
        }))
      )
      .sort((a, b) => closestFirst(a.score, b.score));
    const partner = new Map<SheetWeapon[], Group>();
    const taken = new Set<Group>();
    for (const { same, group } of pairs) {
      if (partner.has(same) || taken.has(group)) continue;
      partner.set(same, group);
      taken.add(group);
    }
    for (const same of lists) {
      let best = partner.get(same);
      if (!best) {
        best = { rows: {}, itemIds: new Set() };
        groups.push(best);
      }
      best.rows[source] = same[0];
      for (const row of same) if (row.itemId) best.itemIds.add(row.itemId);
    }
  }
  return groups;
}

const describe = (row: SheetWeapon): string =>
  [
    ...WEAPON_KEYS.map((k) => `${k} ${row.values[k] ?? '?'}`),
    `[${row.tags.map(formatTag).join(', ')}]`,
  ].join(', ');

const WEAPON_SOURCE_NAMES: Record<SheetSource, string> = {
  'faction-pack': 'official faction pack',
  kdc: '40kdc',
  gdc: 'game-datacards',
  wahapedia: 'Wahapedia',
};

function weapon(
  id: string,
  paired: Group,
  sheets: Sheet[],
  kind: SheetWeapon['kind'],
  findings: Findings,
  pack?: PackSheet,
  aliasedRows?: ReadonlySet<SheetWeapon>
): Weapon {
  const path = `weapons[${id}]`;
  const { rows } = paired;
  // Names are taken from the text sources first: `sheets` is in that order.
  const unofficialSheets = sheets.filter((s) => s.source !== 'faction-pack');
  const have = unofficialSheets.map((s) => s.source as Source).filter((s) => rows[s]);
  // Whole-kind fallback: only use pack values for a kind that parsed cleanly.
  const kindClean =
    pack !== undefined &&
    (kind === 'ranged'
      ? (pack.rangedWeaponsClean ?? pack.weaponsClean)
      : (pack.meleeWeaponsClean ?? pack.weaponsClean));
  const packRow = kindClean ? rows['faction-pack'] : undefined;
  const allHave = sheets.map((s) => s.source).filter((s) => rows[s]);
  // Display name precedence: gdc -> wahapedia -> kdc -> factionPack (prefer non-aliased rows).
  const canonicalHave = have.filter((s) => !aliasedRows?.has(rows[s]!));
  const canonicalAllHave = allHave.filter((s) => !aliasedRows?.has(rows[s]!));
  const name =
    canonicalHave.length > 0
      ? rows[canonicalHave[0]]!.name
      : canonicalAllHave.length > 0
        ? rows[canonicalAllHave[0]]!.name
        : have.length > 0
          ? rows[have[0]]!.name
          : rows[allHave[0]]!.name;
  const lacking = unofficialSheets.map((s) => s.source as Source).filter((s) => !rows[s]);
  if (lacking.length || (kindClean && !packRow)) {
    const shown: ReportStatements = {
      ...Object.fromEntries(have.map((s) => [s, rows[s]!.name])),
      ...Object.fromEntries(lacking.map((s) => [s, NO_ROW])),
      ...(kindClean && { factionPack: packRow ? packRow.name : NO_ROW }),
    };
    findings.differ('weapon-missing', path, shown);
  }
  const single = !packRow && have.length < 2;
  if (single) {
    findings.gap('weapon-single-source', path, 'only one source has this weapon profile', {
      [have[0]]: describe(rows[have[0]]!),
    });
  }
  const values = {} as Record<(typeof WEAPON_KEYS)[number], string | null>;
  for (const key of WEAPON_KEYS) {
    const statements: Statements = {};
    for (const source of SOURCES) {
      const value = rows[source]?.values[key];
      if (value !== undefined) statements[source] = value;
    }
    const packVal =
      packRow && packRow.values[key] !== undefined
        ? { value: packRow.values[key]!, file: pack!.file }
        : undefined;
    values[key] = single
      ? null
      : findings.settle('weapon-value', `${path}.${key}`, statements, packVal);
  }
  const tags: string[] = [];
  const unresolved: string[] = [];
  const keys = sorted(
    new Set([
      ...(packRow ? packRow.tags.map((t) => t.key) : []),
      ...have.flatMap((s) => rows[s]!.tags.map((t) => t.key)),
    ])
  );
  for (const key of keys) {
    const statements: Statements = {};
    const shown = new Map<SheetSource, string>();
    const packTag = packRow?.tags.find((t) => t.key === key);
    if (packTag) shown.set('faction-pack', formatTag(packTag));
    for (const source of have) {
      const tag = rows[source]!.tags.find((t) => t.key === key);
      statements[source] = tag ? tag.value || 'present' : 'absent';
      if (tag) shown.set(source, formatTag(tag));
    }
    const packVal = packRow
      ? { value: packTag ? packTag.value || 'present' : 'absent', file: pack!.file }
      : undefined;
    const value = single
      ? null
      : findings.settle('weapon-ability', `${path}.abilities[${key}]`, statements, packVal);
    if (value === null) unresolved.push(Array.from(shown.values())[0]);
    else if (value !== 'absent')
      tags.push(formatTag({ key, value: value === 'present' ? '' : value }));
  }
  const skill = values.skill === '-' ? undefined : outputValue(values.skill);
  const [group, profile] = name.split(' - ');
  return {
    id,
    name,
    ...(profile && { profileGroup: group }),
    range: outputValue(values.range),
    attacks: outputValue(values.attacks),
    ...(skill !== undefined && { [kind === 'melee' ? 'weaponSkill' : 'ballisticSkill']: skill }),
    strength: outputValue(values.strength),
    armourPenetration: outputValue(values.armourPenetration),
    damage: outputValue(values.damage),
    abilities: tags,
    ...(unresolved.length && { unresolvedAbilities: unresolved }),
    itemIds: sorted(paired.itemIds),
  };
}

/**
 * A sheet's rows with a trailing " - Ranged" or " - Melee" of their own kind off their names,
 * unless a row of that kind with another name has a name key starting with that of what would be
 * left.
 */
export function bareNames(rows: SheetWeapon[]): SheetWeapon[] {
  return rows.map((row) => {
    const suffix = row.kind === 'melee' ? / - melee$/i : / - ranged$/i;
    if (!suffix.test(row.name)) return row;
    const left = row.name.replace(suffix, '');
    const shared = rows.some(
      (other) =>
        other.kind === row.kind &&
        nameKey(other.name) !== nameKey(row.name) &&
        nameKey(other.name).startsWith(nameKey(left))
    );
    return shared ? row : { ...row, name: left };
  });
}

export function buildWeapons(
  sheets: Sheet[],
  findings: Findings,
  pack?: PackSheet,
  weaponNames: WeaponName[] = []
): Weapon[] {
  const cleanPackWeapons = pack
    ? pack.sheet.weapons.filter((w) =>
        w.kind === 'ranged'
          ? (pack.rangedWeaponsClean ?? pack.weaponsClean)
          : (pack.meleeWeaponsClean ?? pack.weaponsClean)
      )
    : [];
  const allSheets =
    pack && cleanPackWeapons.length > 0
      ? [{ ...pack.sheet, weapons: cleanPackWeapons }, ...sheets]
      : sheets;
  // Pre-strip `- Ranged` / `- Melee` suffixes so weaponNames match post-strip names.
  const strippedSheets = allSheets.map((sheet) => ({
    source: sheet.source,
    rows: bareNames(sheet.weapons),
  }));
  const presentKeys = new Set<string>();
  for (const { rows } of strippedSheets) {
    for (const row of rows) presentKeys.add(`${row.kind}/${looseKey(row.name)}`);
  }
  const aliasByKey = new Map<string, WeaponName>();
  for (const entry of weaponNames) aliasByKey.set(looseKey(entry.alias), entry);
  const usedAliases = new Map<WeaponName, Set<SheetSource>>();
  const aliasedRows = new Set<SheetWeapon>();
  // Rows are grouped by melee or ranged and the loose name (so names differing only in number
  // fall together); within a group, profiles are paired by their values.
  const byName = new Map<
    string,
    { kind: SheetWeapon['kind']; rows: Map<SheetSource, SheetWeapon[]> }
  >();
  for (const { source, rows } of strippedSheets) {
    for (const row of rows) {
      let groupNameKey = looseKey(row.name);
      const aliasEntry = aliasByKey.get(groupNameKey);
      if (aliasEntry) {
        const canonicalKey = looseKey(aliasEntry.name);
        if (presentKeys.has(`${row.kind}/${canonicalKey}`)) {
          groupNameKey = canonicalKey;
          aliasedRows.add(row);
          const sources = usedAliases.get(aliasEntry) ?? new Set<SheetSource>();
          sources.add(source);
          usedAliases.set(aliasEntry, sources);
        }
      }
      const key = `${row.kind}/${groupNameKey}`;
      const entry = byName.get(key) ?? { kind: row.kind, rows: new Map() };
      byName.set(key, entry);
      const list = entry.rows.get(source);
      if (list) list.push(row);
      else entry.rows.set(source, [row]);
    }
  }
  const NAME_ORDER: SheetSource[] = ['gdc', 'wahapedia', 'kdc', 'faction-pack'];
  const found = sorted(byName.keys()).flatMap((key) => {
    const { kind, rows } = byName.get(key)!;
    return groupsOf(allSheets, rows).map((group) => {
      const canonical = NAME_ORDER.find((s) => group.rows[s] && !aliasedRows.has(group.rows[s]!));
      const source = canonical ?? NAME_ORDER.find((s) => group.rows[s])!;
      return { kind, group, slug: slugify(group.rows[source]!.name) };
    });
  });
  const nextId = idMaker();
  const built = found.map(({ kind, group, slug }) => {
    const bothKinds = found.some((o) => o.slug === slug && o.kind !== kind);
    return weapon(
      nextId(bothKinds ? `${slug}-${kind}` : slug),
      group,
      allSheets,
      kind,
      findings,
      pack,
      aliasedRows
    );
  });
  for (const [entry, sources] of Array.from(usedAliases)) {
    findings.weaponNamesUsed.add(entry);
    const where = sorted(Array.from(sources, (s) => WEAPON_SOURCE_NAMES[s])).join(' and ');
    findings.note(
      'weapon-name',
      'weapons',
      `"${entry.alias}" in ${where} is taken as "${entry.name}": ${entry.reason}`
    );
  }
  return built;
}
