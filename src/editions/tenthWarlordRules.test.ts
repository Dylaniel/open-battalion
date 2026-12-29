import fs from 'node:fs';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import { describe, expect, it } from 'vitest';
import { FACTION_DETACHMENTS } from '../data/detachments';
import { SUPPORTED_FACTIONS } from '../data/factions';
import type { Unit } from '../types/army';
import { HAS_PRIVATE_DATA, HAS_REAL_DATA, REAL_DATA_DIR } from '../utils/testRealData';
import { TENTH_ARMY_RULES } from './tenthWarlordRules';

let cached: Unit[] | null = null;
/** Every unit of the public data, read once: the files are megabytes. */
const allUnits = (): Unit[] =>
  (cached ??= fs
    .readdirSync(REAL_DATA_DIR)
    .filter((file) => file.endsWith('.json'))
    .flatMap(
      (file) => JSON.parse(fs.readFileSync(path.join(REAL_DATA_DIR, file), 'utf8')) as Unit[]
    ));

const { mustBeWarlord, neverWarlord, neverWarlordIn, warlordBarLiftedBy, exclusions } =
  TENTH_ARMY_RULES;
const warlordNames = [...mustBeWarlord, ...neverWarlord, ...Object.values(neverWarlordIn).flat()];

describe.runIf(HAS_REAL_DATA)(
  'the Warlord rules against the public data',
  { timeout: 60000 },
  () => {
    it('names only units that exist', () => {
      const names = new Set(allUnits().map((unit) => unit.name));
      const listed = [
        ...warlordNames,
        ...exclusions.flatMap(({ units, excludes }) => [...units, ...excludes]),
      ];
      expect(listed.filter((name) => !names.has(name))).toEqual([]);
    });

    it('names only Characters as Warlords, barred or bound', () => {
      const units = allUnits();
      const others = warlordNames.filter((name) =>
        units.some((unit) => unit.name === name && unit.role !== 'HQ')
      );
      expect(others).toEqual([]);
    });

    it('lists a faction bar under a faction that offers the unit, and no name twice', () => {
      for (const [faction, names] of Object.entries(neverWarlordIn)) {
        expect(SUPPORTED_FACTIONS).toContain(faction);
        expect(
          names.filter((n) => !allUnits().some((u) => u.name === n && u.faction === faction))
        ).toEqual([]);
        expect(new Set(names).size).toBe(names.length);
      }
      expect(new Set(mustBeWarlord).size).toBe(mustBeWarlord.length);
      expect(mustBeWarlord.filter((name) => neverWarlord.includes(name))).toEqual([]);
    });
  }
);

type Node = Record<string, unknown>;
const RAW_DIR = path.resolve(process.cwd(), 'raw-data');
const SAYS = /this (model|unit)[^.]*(cannot|can't|must)( be)?( selected (to be|as))? your warlord/i;

describe('the detachments that lift a bar', () => {
  it('are detachments the app offers that faction, lifting barred units', () => {
    for (const [faction, detachments] of Object.entries(warlordBarLiftedBy)) {
      for (const [detachment, names] of Object.entries(detachments)) {
        expect(FACTION_DETACHMENTS[faction]).toContain(detachment);
        expect(names.filter((name) => !neverWarlord.includes(name))).toEqual([]);
      }
    }
  });
});

/** Every text under `node`, not descending into the entries nested inside it. */
const ownTexts = (node: unknown, out: string[] = []): string[] => {
  if (typeof node === 'string') out.push(node.replace(/[*^]/g, ''));
  else if (node !== null && typeof node === 'object') {
    Object.entries(node).forEach(([key, value]) => {
      if (key !== 'selectionEntry') ownTexts(value, out);
    });
  }
  return out;
};

const bsdataMarkedNames = (): Set<string> => {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });
  const marked = new Set<string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (node === null || typeof node !== 'object') return;
    Object.entries(node as Node).forEach(([key, value]) => {
      if (key === 'selectionEntry') {
        ([value].flat() as Node[])
          .filter((e) => e['@_type'] === 'unit' || e['@_type'] === 'model')
          .filter((e) => ownTexts(e).some((text) => SAYS.test(text)))
          .forEach((e) => marked.add(String(e['@_name'])));
      }
      walk(value);
    });
  };
  fs.readdirSync(RAW_DIR)
    .filter((file) => file.endsWith('.cat'))
    .forEach((file) => walk(parser.parse(fs.readFileSync(path.join(RAW_DIR, file), 'utf8'))));
  return marked;
};

describe.runIf(HAS_PRIVATE_DATA && HAS_REAL_DATA && fs.existsSync(RAW_DIR))(
  'the Warlord rules against BSData',
  () => {
    it('lists every unit whose BSData text says it must or cannot be Warlord', () => {
      const marked = bsdataMarkedNames();
      const listed = new Set(
        [...mustBeWarlord, ...neverWarlord].map((n) => n.replace(' [Legends]', ''))
      );
      const missing = Array.from(new Set(allUnits().map((unit) => unit.name))).filter(
        (name) => marked.has(name) && !listed.has(name.replace(' [Legends]', ''))
      );
      expect(marked.size).toBeGreaterThan(15);
      expect(missing).toEqual([]);
    }, 60000);
  }
);
