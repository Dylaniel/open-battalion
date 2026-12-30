import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { describe, expect, it } from 'vitest';

import type { SharedLimit, Unit } from '@/types/army';
import { unprintedMinimums } from './testRemovalOracle';
import { collectFindings } from './typeFindings';
import type { Finding } from './typeFindings';
import { getUnitGearWarnings } from './unitGear';
import { getUnitTypeWarnings } from './unitTypeWargear';
import { createArmyUnit, normalizeModelGroupComposition } from './unitUtils';
import { getUnitWarnings } from './unitWarnings';
import { effectiveWargear } from './wargearSelection';
import type { WargearCounts } from './wargearSelection';
import { HAS_REAL_DATA, REAL_DATA_DIR } from './testRealData';

/**
 * Parity of the structured findings (`typeFindings.ts`) and the type warnings (`typeWarnings.ts`)
 * with the per-group engine's own warnings (`getUnitWarnings`: model counts and
 * `getWargearWarnings`), over every real unit and random over-limit states: random model counts
 * (too many, too few) and random picks, including picks on groups with no models and counts above
 * every cap, so most states carry warnings. Deterministic: the seed is the unit's file, id and
 * position. For each state it compares
 * - the numbers of the old limit warnings ("N models, over its limit of M", the same for groups,
 *   options and unit-wide caps, and "below its minimum of M") with the findings' (count, limit)
 *   pairs, as sorted lists, not only their number;
 * - the unpicked choices ("Choose ... (N more)") with the findings' `missing` sum;
 * - the number of limit sentences and the presence of "Choose" between `getUnitWarnings` and
 *   `getUnitTypeWarnings`.
 * The warning for a unit above its largest size is the type screen's own (task 21.00), so it is
 * left out of the comparison.
 * No data carries shared limits yet (task 21.11), so each unit gets made-up ones here (a maximum
 * over its first options, a maximum and a minimum over its first model group): their sentences
 * are compared as the other limit warnings are.
 */

const DATA = REAL_DATA_DIR;
const STATES_PER_UNIT = 30;

const rng = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const hash = (text: string): number => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
};

const madeUpShared = (sheet: Unit): SharedLimit[] => {
  const groups = Object.values(sheet.modelGroups ?? {});
  const refs = groups
    .flatMap((g) => g.availableOptions.map((o) => ({ modelGroupId: g.id, optionId: o.id })))
    .slice(0, 3);
  const limits: SharedLimit[] = [
    {
      id: 'models',
      name: 'Made-up models',
      count: [{ kind: 'models', modelGroupIds: [groups[0].id] }],
      min: 1,
      max: 3,
    },
  ];
  if (refs.length > 0) {
    limits.push({ id: 'picks', name: 'Made-up picks', count: [{ kind: 'option', refs }], max: 1 });
  }
  return limits;
};

const OVER = /(\d+)(?: models| in the unit| chosen)?,? over its limit of (\d+)/;
const UNDER = /(\d+) (?:models|in the unit), below its minimum of (\d+)/;
const MISSING = / \((\d+) more\)/;

const pair = (a: number, b: number): string => `${a}/${b}`;
const sorted = (list: string[]): string[] => list.slice().sort();

/** The numbers of the old warnings: over pairs, under pairs and the unpicked total. */
const oldNumbers = (
  warnings: string[]
): { over: string[]; under: string[]; missing: number; limits: number } => {
  const over: string[] = [];
  const under: string[] = [];
  let missing = 0;
  let limits = 0;
  warnings.forEach((w) => {
    if (w.startsWith('Choose')) {
      const n = MISSING.exec(w);
      missing += n === null ? 1 : Number(n[1]);
      return;
    }
    limits += 1;
    const o = OVER.exec(w);
    const u = UNDER.exec(w);
    if (o !== null) over.push(pair(Number(o[1]), Number(o[2])));
    else if (u !== null) under.push(pair(Number(u[1]), Number(u[2])));
  });
  return { over: sorted(over), under: sorted(under), missing, limits };
};

const findingNumbers = (
  findings: Finding[]
): { over: string[]; under: string[]; missing: number } => {
  const over: string[] = [];
  const under: string[] = [];
  let missing = 0;
  findings.forEach((f) => {
    if (
      f.kind === 'modelsOver' ||
      f.kind === 'optionOver' ||
      f.kind === 'unitOptionOver' ||
      f.kind === 'sharedOver'
    ) {
      over.push(pair(f.count, f.limit));
    } else if (f.kind === 'groupOver') over.push(pair(f.total, f.limit));
    else if (f.kind === 'modelsUnder' || f.kind === 'sharedUnder')
      under.push(pair(f.count, f.limit));
    else if (f.kind === 'choose') missing += f.missing;
  });
  return { over: sorted(over), under: sorted(under), missing };
};

describe.runIf(HAS_REAL_DATA)(
  'findings and type warnings against the per-group warnings (real units)',
  () => {
    it('agree on every random over-limit state of every unit', () => {
      let states = 0;
      let withLimitWarnings = 0;
      let withChoose = 0;
      let withShared = 0;
      const failures: string[] = [];
      readdirSync(DATA)
        .filter((f) => f.endsWith('.json'))
        .sort()
        .forEach((file) => {
          const list = JSON.parse(readFileSync(join(DATA, file), 'utf8')) as Unit[];
          list.forEach((sheet, index) => {
            if (sheet.modelGroups === undefined) return;
            const random = rng(hash(`parity|${file}|${sheet.id}|${index}`));
            const base = { ...createArmyUnit(sheet), sharedLimits: madeUpShared(sheet) };
            const groups = Object.values(sheet.modelGroups);
            for (let n = 0; n < STATES_PER_UNIT; n += 1) {
              const composition: Record<string, number> = {};
              groups.forEach((g) => {
                composition[g.id] = Math.floor(random() * (g.maxQuantity + 4));
              });
              const wargear: WargearCounts = {};
              groups.forEach((g) => {
                if (g.availableOptions.length === 0 || random() < 0.5) return;
                const picks: Record<string, number> = {};
                const count = 1 + Math.floor(random() * 3);
                for (let i = 0; i < count; i += 1) {
                  const option =
                    g.availableOptions[Math.floor(random() * g.availableOptions.length)];
                  picks[option.id] = (picks[option.id] ?? 0) + 1 + Math.floor(random() * 3);
                }
                wargear[g.id] = picks;
              });
              const unit: Unit = { ...base, composition, wargear };
              const normal = normalizeModelGroupComposition(unit, composition);
              const oldW = getUnitWarnings(unit);
              const typeW = getUnitTypeWarnings(unit);
              const unitGearW = new Set(
                getUnitGearWarnings(unit, normal, effectiveWargear(unit, normal, wargear))
              );
              const scopedTypeW = typeW.filter((w) => !unitGearW.has(w));
              const findings = collectFindings(unit, normal, wargear);
              if (findings.some((f) => f.kind === 'sharedOver' || f.kind === 'sharedUnder')) {
                withShared += 1;
              }
              const found = findingNumbers(findings);
              const old = oldNumbers(oldW);
              states += 1;
              if (old.limits > 0) withLimitWarnings += 1;
              if (old.missing > 0) withChoose += 1;
              const where = `${file}/${sheet.id} #${n}`;
              if (JSON.stringify(found.over) !== JSON.stringify(old.over)) {
                failures.push(`${where}: over ${found.over} vs ${old.over}`);
              }
              if (JSON.stringify(found.under) !== JSON.stringify(old.under)) {
                failures.push(`${where}: under ${found.under} vs ${old.under}`);
              }
              if (found.missing !== old.missing) {
                failures.push(`${where}: missing ${found.missing} vs ${old.missing}`);
              }
              const typeChoose = /^(?:Vector \d+: )?Choose/;
              const typeLimits = scopedTypeW.filter(
                (w) => !typeChoose.test(w) && !w.startsWith('Unit: ')
              ).length;
              // The type screen leaves out minimums no datasheet prints (task 21.93).
              const printed = old.limits - unprintedMinimums(unit, normal, findings);
              if (typeLimits !== printed) {
                failures.push(`${where}: limit sentences ${typeLimits} vs ${printed}`);
              }
              if (scopedTypeW.some((w) => typeChoose.test(w)) !== old.missing > 0) {
                failures.push(`${where}: Choose presence differs`);
              }
            }
          });
        });
      // eslint-disable-next-line no-console
      console.log(
        `parity states: ${states}, with limit warnings ${withLimitWarnings}, with Choose ${withChoose}, with shared ${withShared}`
      );
      expect(failures.slice(0, 10)).toEqual([]);
      expect(states).toBeGreaterThan(49000);
      expect(withShared).toBeGreaterThan(states / 4);
      // The states must really carry warnings, or the comparison proves nothing.
      // The floor was states / 4 until task 16.10: a random pick of a default option in a group
      // its defaults fill is one of those copies, not one over the limit (9,831 states, 19.8%).
      expect(withLimitWarnings).toBeGreaterThan(states / 6);
      // Tasks 8.12 and 16.10 gave required groups a default, so fewer states are missing a pick
      // (804 of 49,590, 1.6%). The floor was states / 25, then states / 30.
      expect(withChoose).toBeGreaterThan(states / 80);
    }, 120_000);
    // The 5 s default is too tight: 1,788 units x 30 states, each judged three ways.
  }
);
