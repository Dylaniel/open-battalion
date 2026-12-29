import fs from 'node:fs';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import { describe, expect, it } from 'vitest';
import type { Unit } from '../types/army';
import { HAS_PRIVATE_DATA, HAS_REAL_DATA, REAL_DATA_DIR } from '../utils/testRealData';
import { TENTH_COPY_LIMITS } from './tenthCopyLimits';
import { TENTH_UNIQUE_DATASHEETS } from './tenthUniqueDatasheets';

const appNames = (): Set<string> =>
  new Set(
    fs
      .readdirSync(REAL_DATA_DIR)
      .filter((file) => file.endsWith('.json'))
      .flatMap((file) =>
        (JSON.parse(fs.readFileSync(path.join(REAL_DATA_DIR, file), 'utf8')) as Unit[]).map(
          (unit) => unit.name
        )
      )
  );

describe.runIf(HAS_REAL_DATA)('the lists of names against the public data', () => {
  it('names only units that exist, each once', () => {
    const names = appNames();
    const listed = [...TENTH_UNIQUE_DATASHEETS, ...TENTH_COPY_LIMITS.sameNames.flat()];
    expect(listed.filter((name) => !names.has(name))).toEqual([]);
    expect(new Set(TENTH_UNIQUE_DATASHEETS).size).toBe(TENTH_UNIQUE_DATASHEETS.length);
  });
});

/** BSData says unique, print does not: other units bring the last three during play. */
const ONLY_BSDATA = [
  "Hell's Last [Legends]",
  'Mucolid Spores (Sporocyst)',
  'Ripper Swarms (Parasite of Mortrex)',
  'Spore Mines (Biovore)',
];
/** Print says unique; BSData files it as an upgrade, not a unit or a model. */
const ONLY_PRINT = ['X-101 [Legends]'];

type Node = Record<string, unknown>;
const listOf = (node: Node, container: string, tag: string): Node[] =>
  [(node[container] as Node | undefined)?.[tag] ?? []].flat() as Node[];
const isHero = (node: Node): boolean =>
  listOf(node, 'categoryLinks', 'categoryLink').some((c) => c['@_name'] === 'Epic Hero');

/** An Epic Hero (itself or its only model), or at most one in the army. */
const isUniqueEntry = (entry: Node): boolean => {
  const models = [
    ...listOf(entry, 'selectionEntries', 'selectionEntry'),
    ...listOf(entry, 'selectionEntryGroups', 'selectionEntryGroup').flatMap((group) =>
      listOf(group, 'selectionEntries', 'selectionEntry')
    ),
  ].filter((child) => child['@_type'] === 'model');
  const onlyOne = listOf(entry, 'constraints', 'constraint').some(
    (c) =>
      c['@_type'] === 'max' &&
      c['@_value'] === '1' &&
      c['@_field'] === 'selections' &&
      (c['@_scope'] === 'roster' || c['@_scope'] === 'force')
  );
  return isHero(entry) || (models.length === 1 && isHero(models[0])) || onlyOne;
};

const RAW_DIR = path.resolve(process.cwd(), 'raw-data');

const bsdataUniqueNames = (): Set<string> => {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });
  const unique = new Set<string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (node === null || typeof node !== 'object') return;
    Object.entries(node as Node).forEach(([key, value]) => {
      if (key === 'selectionEntry') {
        ([value].flat() as Node[])
          .filter((e) => (e['@_type'] === 'unit' || e['@_type'] === 'model') && isUniqueEntry(e))
          .forEach((e) => unique.add(String(e['@_name'])));
      }
      walk(value);
    });
  };
  fs.readdirSync(RAW_DIR)
    .filter((file) => file.endsWith('.cat'))
    .forEach((file) => walk(parser.parse(fs.readFileSync(path.join(RAW_DIR, file), 'utf8'))));
  return unique;
};

describe.runIf(HAS_PRIVATE_DATA && HAS_REAL_DATA && fs.existsSync(RAW_DIR))(
  'the unique datasheets against BSData',
  () => {
    it('lists what BSData marks as unique, apart from the named differences', () => {
      const marked = bsdataUniqueNames();
      const expected = Array.from(appNames()).filter(
        (name) =>
          !name.includes('[Crucible]') &&
          (ONLY_PRINT.includes(name) || (marked.has(name) && !ONLY_BSDATA.includes(name)))
      );
      expect([...TENTH_UNIQUE_DATASHEETS].sort()).toEqual(expected.sort());
    }, 60000);
  }
);
