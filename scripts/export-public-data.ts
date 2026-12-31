/**
 * Writes the prose-free public data (task 25.20, design 25.00 §4) from the private library.
 *
 *   npm run export:public-data -- [--source <dir>] [--out <dir>] [--check]
 *
 *   --source <dir>  The data repo root or its `10th/` folder (as `link:data` takes it). Without it:
 *                   $OPENBATTALION_DATA_DIR, then the sibling `warhammerEditionData` folders. It never
 *                   reads this checkout's `src/data/factions-v3` link.
 *   --out <dir>     Default `<repo>/src/data/public`. Gets `factions-v3/<slug>.json` and
 *                   `chapterOverlays.json`.
 *   --check         Write nothing; list files that differ from what would be written, and stale
 *                   `*.json` files in `<out>/factions-v3`.
 *
 * Exit codes: 0 done (or `--check` clean), 1 a unit failed validation or has prose (nothing is
 * written) or `--check` found a difference, 2 usage, source or safety error. Files are written
 * only after every one has built and validated. Only individual `*.json` files in
 * `<out>/factions-v3` are ever deleted, never a folder. The pure work is `bsdata/publicExport.ts`.
 */
import * as fs from 'fs';
import * as path from 'path';

import { loadSchemaCheck } from './bsdata/schema';
import type { SchemaCheck } from './bsdata/schema';
import {
  buildPublicExport,
  PublicExportError,
  type PublicExportFile,
  type PublicExportReport,
} from './bsdata/publicExport';
import { resolveDataSource } from './link-data.mjs';

const DEFAULT_ROOT = path.resolve(__dirname, '..');
const FACTIONS = 'factions-v3';

const USAGE = `Usage: npm run export:public-data -- [--source <dir>] [--out <dir>] [--check]
  --source <dir>  data repo root or its 10th/ folder (default: OPENBATTALION_DATA_DIR, then siblings)
  --out <dir>     default src/data/public
  --check         write nothing; exit 1 and list files that differ or are stale
`;

export interface CliIo {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

export interface CliOptions {
  repoRoot?: string;
  /** The schema check; the unit schema by default. */
  check?: SchemaCheck;
}

interface Args {
  source?: string;
  out?: string;
  check: boolean;
  help: boolean;
}

/** Thrown for a problem with the arguments, the source or the output folder: exit code 2. */
class UsageError extends Error {}

const parseArgs = (argv: string[]): Args => {
  const args: Args = { check: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = (name: string): string => {
      const inline = arg.startsWith(name + '=') ? arg.slice(name.length + 1) : undefined;
      if (inline !== undefined && inline !== '') return inline;
      const next = inline === undefined ? argv[i + 1] : undefined;
      if (next === undefined || next === '' || next.startsWith('--')) {
        throw new UsageError(`Option ${name} requires a directory path.`);
      }
      i += 1;
      return next;
    };
    if (arg === '-h' || arg === '--help') args.help = true;
    else if (arg === '--check') args.check = true;
    else if (arg === '--source' || arg.startsWith('--source=')) args.source = value('--source');
    else if (arg === '--out' || arg.startsWith('--out=')) args.out = value('--out');
    else throw new UsageError(`Unknown option: ${arg}`);
  }
  return args;
};

const lstatOrNull = (target: string): fs.Stats | null => {
  try {
    return fs.lstatSync(target);
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return null;
    throw err;
  }
};

/** The real path of the nearest existing ancestor (or itself), with the missing rest appended. */
const realPathOfNearest = (target: string): string => {
  const rest: string[] = [];
  let current = path.resolve(target);
  while (lstatOrNull(current) === null) {
    const parent = path.dirname(current);
    if (parent === current) break;
    rest.unshift(path.basename(current));
    current = parent;
  }
  return path.join(fs.realpathSync(current), ...rest);
};

const isInside = (child: string, parent: string): boolean => {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};

/** Refuses an output folder that is, holds or sits in a link, or overlaps the source. */
const checkOutputSafe = (out: string, sourceDir: string): void => {
  const folder = path.join(out, FACTIONS);
  for (const target of [out, folder]) {
    const stat = lstatOrNull(target);
    if (stat?.isSymbolicLink() === true) {
      throw new UsageError(`Refusing to use ${target}: it is a symlink or junction.`);
    }
    if (stat !== null && !stat.isDirectory()) {
      throw new UsageError(`Refusing to use ${target}: it is not a directory.`);
    }
  }
  const overlays = lstatOrNull(path.join(out, 'chapterOverlays.json'));
  if (overlays !== null && (overlays.isSymbolicLink() || overlays.nlink > 1)) {
    throw new UsageError(`Refusing to write ${path.join(out, 'chapterOverlays.json')}: it is linked.`);
  }
  const realOut = realPathOfNearest(out);
  const realSource = realPathOfNearest(sourceDir);
  if (isInside(realOut, realSource) || isInside(realSource, realOut)) {
    throw new UsageError(`Refusing to use ${out}: it overlaps the source ${sourceDir}.`);
  }
};

const readJson = (file: string): unknown => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
  } catch (err) {
    throw new UsageError(`Could not read ${file}: ${err instanceof Error ? err.message : err}`);
  }
};

const readSource = (sourceDir: string): { slug: string; units: unknown[] }[] => {
  const dir = path.join(sourceDir, FACTIONS);
  const names = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => entry.name)
    .sort();
  return names.map((name) => {
    const units = readJson(path.join(dir, name));
    if (!Array.isArray(units)) throw new UsageError(`${path.join(dir, name)} is not an array.`);
    return { slug: name.slice(0, -'.json'.length), units: units as unknown[] };
  });
};

/** Existing `*.json` files in `<out>/factions-v3` that the export does not produce. */
const staleFiles = (out: string, files: PublicExportFile[]): string[] => {
  const dir = path.join(out, FACTIONS);
  if (lstatOrNull(dir) === null) return [];
  const produced = new Set(files.map((file) => file.path));
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => `${FACTIONS}/${entry.name}`)
    .filter((name) => !produced.has(name))
    .sort();
};

const describeReport = (report: PublicExportReport): string =>
  [
    `${report.files} files, ${report.units} units`,
    `${report.abilitiesPlain} abilities collapsed to names`,
    `${report.abilitiesPhased} abilities kept with phase`,
    `${report.pickAbilities} pick abilities`,
    `${report.bonuses} detachment bonuses`,
    `${report.conditionsStripped} save conditions stripped`,
  ].join('; ');

/** Runs the CLI and returns its exit code. Never calls `process.exit`. */
export const runExport = (argv: string[], io: CliIo, options: CliOptions = {}): number => {
  const repoRoot = options.repoRoot ?? DEFAULT_ROOT;
  try {
    const args = parseArgs(argv);
    if (args.help) {
      io.stdout(USAGE);
      return 0;
    }
    let sourceDir: string;
    try {
      sourceDir = resolveDataSource(repoRoot, args.source) as string;
    } catch (err) {
      throw new UsageError(err instanceof Error ? err.message : String(err));
    }
    const out = args.out === undefined ? path.join(repoRoot, 'src', 'data', 'public') : path.resolve(args.out);
    checkOutputSafe(out, sourceDir);

    const input = {
      factions: readSource(sourceDir),
      overlays: readJson(path.join(sourceDir, 'chapterOverlays.json')),
    };
    const check = options.check ?? loadSchemaCheck();
    let built: { files: PublicExportFile[]; report: PublicExportReport };
    try {
      built = buildPublicExport(input, check);
    } catch (err) {
      if (!(err instanceof PublicExportError)) throw err;
      io.stderr(`Public export failed; nothing was written.\n  ${err.problems.join('\n  ')}\n`);
      return 1;
    }
    const { files, report } = built;
    const stale = staleFiles(out, files);

    if (args.check) {
      const differing = files
        .filter((file) => {
          const existing = lstatOrNull(path.join(out, file.path));
          return (
            existing === null ||
            !existing.isFile() ||
            !fs.readFileSync(path.join(out, file.path)).equals(Buffer.from(file.text, 'utf8'))
          );
        })
        .map((file) => `differs: ${file.path}`);
      const lines = [...differing, ...stale.map((name) => `stale: ${name}`)];
      if (lines.length === 0) {
        io.stdout(`Public data in ${out} is up to date (${describeReport(report)}).\n`);
        return 0;
      }
      io.stderr(`Public data in ${out} is out of date:\n  ${lines.join('\n  ')}\n`);
      return 1;
    }

    fs.mkdirSync(path.join(out, FACTIONS), { recursive: true });
    for (const name of stale) fs.unlinkSync(path.join(out, name));
    for (const file of files) fs.writeFileSync(path.join(out, file.path), file.text, 'utf8');
    io.stdout(`Wrote ${out}: ${describeReport(report)}.\n`);
    if (stale.length > 0) io.stdout(`Deleted ${stale.length} stale file(s): ${stale.join(', ')}\n`);
    return 0;
  } catch (err) {
    if (err instanceof UsageError) {
      io.stderr(`ERROR: ${err.message}\n${USAGE}`);
    } else {
      io.stderr(`ERROR: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    }
    return 2;
  }
};

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  process.exitCode = runExport(process.argv.slice(2), {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
}
