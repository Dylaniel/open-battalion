/**
 * A unit's weapon list, read from the weapon profiles anywhere beneath its
 * datasheet. No side effects, so tests can import it.
 */

import type { Weapon } from '../../src/types/army';
import {
  CTAN_POWERS_PROFILE,
  MELEE_PROFILE,
  RANGED_PROFILE,
  attr,
  profilesOf,
  slug,
  toNumber,
  uniqueId,
  walkSubtree,
} from './common';
import type { RunDiagnostics, SourceIndex, XmlNode } from './common';
import { correctCharacteristics } from './corrections';
import type { Correction, CorrectionRun } from './corrections';
import { characteristics } from './modelEntries';

const DISTANCE_RE = /^[1-9]\d*(?:"|″)?$/;
const DICE_EXPR_RE = /^([1-9]\d*)?D[36](\+[1-9]\d*)?$/;
const POSITIVE_INT_RE = /^[1-9]\d*$/;
const AP_RE = /^(-|0|-[1-9]\d*)$/;
const SKILL_RE = /^[2-6]\+?$/;

/** Upper-cases the dice letter `d` in dice expressions (e.g. "2d6+2" -> "2D6+2"). */
export const normalizeDice = (raw: string): string => {
  const trimmed = raw.trim();
  return /^([1-9]\d*)?[Dd][36](\+[1-9]\d*)?$/.test(trimmed) ? trimmed.replace(/d/g, 'D') : trimmed;
};

/**
 * Normalizes known BSData weapon keyword spelling and casing differences in one place (tasks 21.81,
 * 27.20):
 * - `Twin Linked` / `Twin-Linked` -> `Twin-linked`
 * - `Anti <target> <N>(+)` -> `Anti-<TARGET> <N>+` (adds missing hyphen/`+`, upper-cases target)
 * - Uniform Title Case for `Devastating Wounds`, `Ignores Cover`, `Rapid Fire <X>`, `Sustained Hits <X>`
 */
export const normalizeWeaponKeyword = (raw: string): string => {
  const kw = raw.trim().replace(/\s+/g, ' ');
  if (/^twin[\s-]+linked$/i.test(kw)) return 'Twin-linked';
  const antiMatch = /^anti[\s-]+([a-z][a-z -]*?)\s+([1-6])(\+)?$/i.exec(kw);
  if (antiMatch !== null) {
    return 'Anti-' + antiMatch[1].toUpperCase() + ' ' + antiMatch[2] + '+';
  }
  if (/^devastating wounds$/i.test(kw)) return 'Devastating Wounds';
  if (/^ignores cover$/i.test(kw)) return 'Ignores Cover';
  const rapidMatch = /^rapid fire\s+(\S+)$/i.exec(kw);
  if (rapidMatch !== null) return 'Rapid Fire ' + normalizeDice(rapidMatch[1]);
  const sustainedMatch = /^sustained hits\s+(\S+)$/i.exec(kw);
  if (sustainedMatch !== null) return 'Sustained Hits ' + normalizeDice(sustainedMatch[1]);
  return kw;
};

const unreadable = (context: string, name: string, profileId: string | undefined, field: string, raw: string | undefined): never => {
  throw new Error(
    context +
      ': unreadable weapon ' +
      field +
      ' on ' +
      name +
      (profileId === undefined ? '' : ' (' + profileId + ')') +
      ': ' +
      JSON.stringify(raw)
  );
};

const parseDiceValue = (
  raw: string | undefined,
  context: string,
  name: string,
  profileId: string | undefined,
  field: string
): number | string => {
  if (raw === undefined) return unreadable(context, name, profileId, field, raw);
  const normalized = normalizeDice(raw);
  if (POSITIVE_INT_RE.test(normalized)) return parseInt(normalized, 10);
  if (DICE_EXPR_RE.test(normalized)) return normalized;
  return unreadable(context, name, profileId, field, raw);
};

const parseRange = (
  raw: string | undefined,
  melee: boolean,
  context: string,
  name: string,
  profileId: string | undefined
): number | 'Melee' | 'N/A' => {
  if (raw === undefined) return unreadable(context, name, profileId, 'Range', raw);
  const trimmed = raw.trim();
  if (melee) {
    if (!/^melee$/i.test(trimmed)) unreadable(context, name, profileId, 'Range', raw);
    return 'Melee';
  }
  if (/^n\/a$/i.test(trimmed)) return 'N/A';
  if (DISTANCE_RE.test(trimmed)) {
    const num = toNumber(trimmed);
    if (num !== undefined && num >= 1) return num;
  }
  return unreadable(context, name, profileId, 'Range', raw);
};

const parseAp = (
  raw: string | undefined,
  context: string,
  name: string,
  profileId: string | undefined
): number => {
  if (raw === undefined) return unreadable(context, name, profileId, 'AP', raw);
  const trimmed = raw.trim();
  if (!AP_RE.test(trimmed)) unreadable(context, name, profileId, 'AP', raw);
  return trimmed === '-' || trimmed === '0' ? 0 : parseInt(trimmed, 10);
};

const parseSkill = (
  raw: string | undefined,
  context: string,
  name: string,
  profileId: string | undefined,
  field: 'WS' | 'BS'
): number | undefined => {
  if (raw === undefined) return unreadable(context, name, profileId, field, raw);
  const trimmed = raw.trim();
  if (/^n\/a$/i.test(trimmed)) return undefined;
  if (!SKILL_RE.test(trimmed)) unreadable(context, name, profileId, field, raw);
  return parseInt(trimmed.replace(/\+$/, ''), 10);
};

const WEAPON_TYPE_KEYWORDS: { keyword: string; type: Weapon['type'] }[] = [
  { keyword: 'pistol', type: 'Pistol' },
  { keyword: 'grenade', type: 'Grenade' },
  { keyword: 'rapid fire', type: 'Rapid Fire' },
  { keyword: 'assault', type: 'Assault' },
  { keyword: 'heavy', type: 'Heavy' },
];

const parseKeywords = (rawKeywords: string | undefined, ctanPower: boolean): string[] => {
  const list =
    rawKeywords === undefined || rawKeywords === '-' || rawKeywords === ''
      ? []
      : rawKeywords
          .split(',')
          .map((k) => normalizeWeaponKeyword(k))
          .filter((k) => k !== '' && k !== '-');
  if (ctanPower && !list.some((k) => k.toLowerCase() === "c'tan power")) {
    list.push("C'tan Power");
  }
  return list;
};

const weaponFromProfile = (
  profile: XmlNode,
  melee: boolean,
  ctanPower: boolean,
  swappedFromRanged: boolean,
  c: Map<string, string>,
  diagnostics: RunDiagnostics,
  context: string
): Weapon | undefined => {
  const name = attr(profile, 'name');
  if (name === undefined) return undefined;
  const profileId = attr(profile, 'id');
  diagnostics.totalWeaponProfiles += 1;

  const abilities = parseKeywords(c.get('Keywords'), ctanPower);

  let type: Weapon['type'];
  if (melee) {
    type = 'Melee';
  } else {
    const lower = abilities.join(', ').toLowerCase();
    let matched: Weapon['type'] | undefined;
    for (let i = 0; i < WEAPON_TYPE_KEYWORDS.length && matched === undefined; i += 1) {
      if (lower.indexOf(WEAPON_TYPE_KEYWORDS[i].keyword) !== -1) matched = WEAPON_TYPE_KEYWORDS[i].type;
    }
    if (matched === undefined) {
      // 10th edition has no weapon "type"; the schema field is a 9th-edition
      // holdover. When the source carries no type-like keyword we fall back to
      // 'Assault' and count it rather than inventing a classification.
      diagnostics.weaponTypeFallbacks += 1;
      type = 'Assault';
    } else {
      type = matched;
    }
  }

  const range = parseRange(c.get('Range'), melee, context, name, profileId);
  const attacks = parseDiceValue(c.get('A'), context, name, profileId, 'A');
  const strength = parseDiceValue(c.get('S'), context, name, profileId, 'S');
  if (typeof strength === 'string') diagnostics.nonNumericStrength += 1;
  const ap = parseAp(c.get('AP'), context, name, profileId);
  const damage = parseDiceValue(c.get('D'), context, name, profileId, 'D');

  const weapon: Weapon = {
    id: slug(name),
    name,
    type,
    range,
    attacks,
    strength,
    armourPenetration: ap,
    damage,
    abilities,
  };

  const skillField: 'WS' | 'BS' = melee ? 'WS' : 'BS';
  const rawSkill = swappedFromRanged ? (c.get('WS') ?? c.get('BS')) : c.get(skillField);
  const skill = parseSkill(rawSkill, context, name, profileId, skillField);
  if (skill !== undefined) {
    if (melee) weapon.weaponSkill = skill;
    else weapon.ballisticSkill = skill;
  }
  return weapon;
};

/** The profiles held for one name slug: the first met, and the first of the other kind. */
interface Halves {
  first: Weapon;
  firstIsMelee: boolean;
  other?: Weapon;
}

/** What a [Crucible] datasheet's weapons are read with (task 20.20). */
export interface CrucibleWeapons {
  /** The datasheet the corrections are scoped by, where `datasheet` is one of its picks. */
  datasheetId?: string;
  /** A profile's characteristics with the datasheet's own modifiers on them. */
  read?: (profile: XmlNode) => Map<string, string>;
  /** Modified characteristics per profile id from `collectWeaponModifiers` (non-Crucible). */
  modifiers?: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

/**
 * The weapons in the order first met. A weapon that both shoots and fights has a ranged and a melee
 * profile under one name: both are kept, the second directly after the first with `-melee` or
 * `-ranged` on its id. Of two profiles of the same kind under one slug, the first wins.
 * `corrections` changes the numbers BSData has wrong (`corrections.ts`) before they are read; a row
 * counts as used only when the profile it changed is one of the weapons kept. `extra` are entries
 * from outside the datasheet whose profiles belong to it, read after its own.
 */
export const collectWeapons = (
  index: SourceIndex,
  datasheet: XmlNode,
  diagnostics: RunDiagnostics,
  corrections?: { run: CorrectionRun; unit: string },
  extra: XmlNode[] = [],
  crucible: CrucibleWeapons = {}
): Weapon[] => {
  const bySlug = new Map<string, Halves>();
  const datasheetId = crucible.datasheetId ?? attr(datasheet, 'id');
  const context = corrections?.unit ?? attr(datasheet, 'name') ?? datasheetId ?? 'unknown';
  const note = (name: string, melee: boolean, applied: Correction[]): void => {
    if (corrections === undefined) return;
    const weapon = name + ' (' + (melee ? 'melee' : 'ranged') + ')';
    applied.forEach((row) => {
      corrections.run.used.add(row);
      // Two datasheets of a faction can share a name, and a weapon's two halves do.
      corrections.run.applied.set(
        [corrections.unit, datasheetId, weapon, row.characteristic].join('|'),
        corrections.unit + ': ' + weapon + ' - ' + row.characteristic
      );
    });
  };
  const add = (profile: XmlNode, profileIsMelee: boolean, ctanPower = false): void => {
    const profileId = attr(profile, 'id');
    const baseChars =
      crucible.read !== undefined
        ? crucible.read(profile)
        : (profileId !== undefined ? crucible.modifiers?.get(profileId) : undefined) ?? characteristics(profile);
    const read = new Map(baseChars);
    // The profile's own name can be corrected like a characteristic.
    read.set('name', attr(profile, 'name') ?? '');
    const corrected = correctCharacteristics(
      corrections?.run.rows ?? [],
      profileId,
      datasheetId,
      read,
      profileIsMelee
    );
    corrected.problems.forEach((problem) => corrections?.run.problems.add(problem));
    const name = corrected.characteristics.get('name');
    if (name === undefined) return;
    const weaponId = slug(name);
    const rawRange = corrected.characteristics.get('Range');
    const swappedFromRanged = !profileIsMelee && rawRange !== undefined && /^melee$/i.test(rawRange.trim());
    const melee = profileIsMelee || swappedFromRanged;

    // Only parse & strictly validate profiles that will actually be kept.
    const held = bySlug.get(weaponId);
    if (held !== undefined && (held.other !== undefined || held.firstIsMelee === melee)) return;

    const named = name === read.get('name') ? profile : { ...profile, '@_name': name };
    const w = weaponFromProfile(named, melee, ctanPower, swappedFromRanged, corrected.characteristics, diagnostics, context);
    if (w === undefined) return;
    if (held === undefined) bySlug.set(w.id, { first: w, firstIsMelee: melee });
    else bySlug.set(w.id, { ...held, other: w });
    note(w.name, melee, corrected.applied);
  };
  [datasheet, ...extra].forEach((root) =>
    walkSubtree(index, root, diagnostics, 8, (node) => {
      const ranged = profilesOf(node, RANGED_PROFILE, index);
      for (let i = 0; i < ranged.length; i += 1) add(ranged[i], false);
      const ctan = profilesOf(node, CTAN_POWERS_PROFILE, index);
      for (let i = 0; i < ctan.length; i += 1) add(ctan[i], false, true);
      const melee = profilesOf(node, MELEE_PROFILE, index);
      for (let i = 0; i < melee.length; i += 1) add(melee[i], true);
    })
  );

  // Every first half's id is reserved before any suffix is chosen, so none of them can change.
  const used = new Set<string>(bySlug.keys());
  const weapons: Weapon[] = [];
  bySlug.forEach(({ first, firstIsMelee, other }) => {
    weapons.push(first);
    if (other === undefined) return;
    const suffix = firstIsMelee ? '-ranged' : '-melee';
    weapons.push({ ...other, id: uniqueId(other.id + suffix, used) });
  });
  return weapons;
};
