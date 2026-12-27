import fs from 'node:fs';
import path from 'node:path';
import type { ArmyEdition, Unit } from '../types/army';
import { createRosterLoader, type RosterLoader } from './rosterLoader';

const PUBLIC_ROOT: string = path.resolve(process.cwd(), 'src', 'data', 'public');
const PRIVATE_ROOT: string = path.resolve(process.cwd(), 'src', 'data');
const FALLBACK_ROOT: string = path.resolve(process.cwd(), 'src', 'data', 'fallback');

const hasPair = (dir: string): boolean =>
  fs.existsSync(path.join(dir, 'factions-v3', 'space-marines.json')) &&
  fs.existsSync(path.join(dir, 'chapterOverlays.json'));

export const PUBLIC_DATA_DIR: string = path.join(PUBLIC_ROOT, 'factions-v3');
export const PRIVATE_DATA_DIR: string = path.join(PRIVATE_ROOT, 'factions-v3');
export const HAS_PRIVATE_DATA: boolean = hasPair(PRIVATE_ROOT);

// Mirrors scripts/dataDirs.mjs resolution order: public -> linked -> fallback.
const resolvedRoot: string = hasPair(PUBLIC_ROOT)
  ? PUBLIC_ROOT
  : HAS_PRIVATE_DATA
    ? PRIVATE_ROOT
    : FALLBACK_ROOT;

export const REAL_DATA_DIR: string = path.join(resolvedRoot, 'factions-v3');
export const REAL_OVERLAYS_FILE: string = path.join(resolvedRoot, 'chapterOverlays.json');

export const HAS_REAL_DATA: boolean = resolvedRoot !== FALLBACK_ROOT;

/** Reads one faction JSON from `REAL_DATA_DIR` (public or linked), or returns `[]` when unavailable. */
export const loadRealFactionSync = (slug: string): Unit[] => {
  if (!HAS_REAL_DATA) return [];
  const filePath = path.join(REAL_DATA_DIR, `${slug}.json`);
  if (!fs.existsSync(filePath)) return [];
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as Unit[];
};

/** Roster loader backed by `REAL_DATA_DIR` files (for real-data tests only). */
export const createRealDataLoader = (): RosterLoader =>
  createRosterLoader(async (slug: string, edition: ArmyEdition): Promise<unknown> => {
    if (edition !== '10th') throw new Error(`No real ${edition} edition data.`);
    const filePath = path.join(REAL_DATA_DIR, `${slug}.json`);
    return { default: JSON.parse(fs.readFileSync(filePath, 'utf8')) as Unit[] };
  });

/** Finds a unit by id inside a real faction array, throwing if missing. */
export const findRealUnit = (units: Unit[], id: string): Unit => {
  const found = units.find((u: Unit) => u.id === id);
  if (found === undefined) throw new Error(`no unit ${id}`);
  return found;
};
