/**
 * Writes the prose-free public 11th-edition data (task 28.60) from the private library.
 *
 *   npm run export:public-11e -- [--source <dir>] [--out <dir>] [--check]
 *
 *   --source <dir>  The data repo root or its `11th/` folder. Without it, resolves the data repo
 *                   via `resolveDataSource` from `scripts/link-data.mjs` (never hardcodes a path).
 *   --out <dir>     Default `<repo>/src/data/public`. Gets `11th/factions/<slug>.json` and
 *                   `11th/rules.json`.
 *   --check         Write nothing; exit 1 and list files that differ or are stale.
 */
import * as fs from 'fs';
import * as path from 'path';

import { parseGwPage } from './ed11/gwPage';
import {
  buildPublic11eExport,
  CHAPTER_NAMES_11E,
  Public11eExportError,
  type Public11eExportFile,
  type Public11eExportReport,
  type Raw11eCoreData,
  type Raw11eFactionData,
  type Raw11eRulesData,
} from './ed11/publicExport11e';
import { getFactionDataSlug } from '../src/utils/unitUtils';
import { resolveDataSource } from './link-data.mjs';

const DEFAULT_ROOT = path.resolve(__dirname, '..');
const ELEVENTH_DIR = '11th';
const FACTIONS_DIR = path.join(ELEVENTH_DIR, 'factions');

const USAGE = `Usage: npm run export:public-11e -- [--source <dir>] [--out <dir>] [--check]
  --source <dir>  data repo root or its 11th/ folder (default: resolveDataSource sibling/env)
  --out <dir>     default src/data/public
  --check         write nothing; exit 1 and list files that differ or are stale
`;

class UsageError extends Error {}

interface Args {
  source?: string;
  out?: string;
  check: boolean;
  help: boolean;
}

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

const isValid11eDir = (dir: string): boolean =>
  fs.existsSync(path.join(dir, 'factions')) &&
  fs.existsSync(path.join(dir, 'rules')) &&
  fs.existsSync(path.join(dir, 'rules', 'core.json'));

const resolve11eSource = (repoRoot: string, explicitSource?: string): string => {
  if (explicitSource !== undefined) {
    const resolved = path.resolve(explicitSource);
    if (isValid11eDir(resolved)) return resolved;
    const nested = path.join(resolved, '11th');
    if (isValid11eDir(nested)) return nested;
    throw new UsageError(
      `Could not locate 11th-edition data under ${resolved} (needs factions/ and rules/core.json).`
    );
  }
  const tenthDir = resolveDataSource(repoRoot) as string;
  const candidate = path.resolve(tenthDir, '..', '11th');
  if (isValid11eDir(candidate)) return candidate;
  throw new UsageError(
    `Could not locate 11th-edition data at ${candidate} (needs factions/ and rules/core.json).`
  );
};

const lstatOrNull = (target: string): fs.Stats | null => {
  try {
    return fs.lstatSync(target);
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return null;
    throw err;
  }
};

const readJson = <T>(file: string): T => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch (err) {
    throw new UsageError(`Could not read ${file}: ${err instanceof Error ? err.message : err}`);
  }
};

const staleFiles = (out: string, files: Public11eExportFile[]): string[] => {
  const dir = path.join(out, FACTIONS_DIR);
  if (lstatOrNull(dir) === null) return [];
  const produced = new Set(files.map((f) => f.path));
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .map((entry) => `11th/factions/${entry.name}`)
    .filter((rel) => !produced.has(rel))
    .sort();
};

const describeReport = (report: Public11eExportReport): string =>
  [
    `${report.factionFiles} faction files`,
    `${report.units} units (${report.legendsUnits} legends, ${report.paidWargearUnits} paid wargear, ${report.nullCompositionTiers} null-comp tiers)`,
    `${report.factionsTopLevel} factions + ${report.subFactions} chapters`,
    `${report.detachments} detachments`,
    `${report.enhancements} enhancements`,
    `${report.stratagems} stratagems + ${report.coreStratagems} core`,
    `${report.allies} ally rules`,
    `${report.conditionsStripped} save conditions stripped`,
  ].join('; ');

export const runExport11e = (
  argv: string[],
  io: { stdout: (text: string) => void; stderr: (text: string) => void },
  repoRoot: string = DEFAULT_ROOT
): number => {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      io.stdout(USAGE);
      return 0;
    }
    const sourceDir = resolve11eSource(repoRoot, args.source);
    const out =
      args.out === undefined ? path.join(repoRoot, 'src', 'data', 'public') : path.resolve(args.out);

    const factionFiles = fs
      .readdirSync(path.join(sourceDir, 'factions'), { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.json'))
      .map((e) => e.name)
      .sort()
      .map((name) => ({
        slug: name.slice(0, -'.json'.length),
        data: readJson<Raw11eFactionData>(path.join(sourceDir, 'factions', name)),
      }));

    const ruleFiles = fs
      .readdirSync(path.join(sourceDir, 'rules'), { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.json') && e.name !== 'core.json')
      .map((e) => e.name)
      .sort()
      .map((name) => ({
        slug: name.slice(0, -'.json'.length),
        data: readJson<Raw11eRulesData>(path.join(sourceDir, 'rules', name)),
      }));

    const core = readJson<Raw11eCoreData>(path.join(sourceDir, 'rules', 'core.json'));

    const officialChapterUnitIds: Record<string, string[]> = {};
    const htmlDir = path.join(sourceDir, 'sources', 'gw-40k-rules', 'html');
    for (const chapterName of CHAPTER_NAMES_11E) {
      const slug = getFactionDataSlug(chapterName);
      const htmlPath = path.join(htmlDir, `${slug}.html`);
      if (lstatOrNull(htmlPath) !== null) {
        const page = parseGwPage(fs.readFileSync(htmlPath, 'utf8'), slug);
        officialChapterUnitIds[slug] = page.units.map((u) => u.id);
      }
    }

    let built: { files: Public11eExportFile[]; report: Public11eExportReport };
    try {
      built = buildPublic11eExport({
        factions: factionFiles,
        rules: ruleFiles,
        core,
        officialChapterUnitIds,
      });
    } catch (err) {
      if (!(err instanceof Public11eExportError)) throw err;
      io.stderr(`Public 11th export failed; nothing was written.\n  ${err.problems.join('\n  ')}\n`);
      return 1;
    }

    const { files, report } = built;
    const stale = staleFiles(out, files);

    if (args.check) {
      const differing = files
        .filter((file) => {
          const target = path.join(out, file.path);
          const stat = lstatOrNull(target);
          return (
            stat === null ||
            !stat.isFile() ||
            !fs.readFileSync(target).equals(Buffer.from(file.text, 'utf8'))
          );
        })
        .map((file) => `differs: ${file.path}`);
      const lines = [...differing, ...stale.map((name) => `stale: ${name}`)];
      if (lines.length === 0) {
        io.stdout(`Public 11th data in ${out} is up to date (${describeReport(report)}).\n`);
        return 0;
      }
      io.stderr(`Public 11th data in ${out} is out of date:\n  ${lines.join('\n  ')}\n`);
      return 1;
    }

    fs.mkdirSync(path.join(out, FACTIONS_DIR), { recursive: true });
    for (const rel of stale) fs.unlinkSync(path.join(out, rel));
    for (const file of files) {
      const target = path.join(out, file.path);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, file.text, 'utf8');
    }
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
  process.exitCode = runExport11e(process.argv.slice(2), {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
}
