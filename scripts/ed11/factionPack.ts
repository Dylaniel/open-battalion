// Reader for the official Games Workshop 11th-edition faction packs (`11th/faction-packs/*.txt`).
// Pure: takes file names and raw UTF-8 strings. Never guesses: any line or field that cannot be
// parsed cleanly is recorded in `issues` (`pack-line-not-read`) and falls back.

import { readComposition } from './unit/composition';
import { splitRating } from './unit/fromGdc';
import { cleanName, modelName, nameKey, parseTag, skillValue, statValue } from './unit/notation';
import { isEquipped, isOption, joined } from './unit/printedText';
import type { Sheet, SheetAbility, SheetStatline, SheetWeapon } from './unit/sheet';

export interface PackIssue {
  path: string;
  detail: string;
}

export interface FactionPackFile {
  file: string;
  text: string;
}

export interface FactionPackCard {
  /** File name in `11th/faction-packs/`, e.g. `blood_angels.txt`. */
  file: string;
  /** Official faction slug mapped from `file`. */
  faction: string;
  /** 1-indexed page number of the front page (after splitting on `\f`). */
  frontPage: number;
  /** 1-indexed page number of the back page, or null if none follows. */
  backPage: number | null;
  /** `"<file>:<frontPage>"` for `sourceRefs.factionPack`. */
  ref: string;
  /** Unit name trimmed of any right-hand badge. */
  name: string;
  /** Whether the front-page header/statlines parsed cleanly (true when at least one row parsed). */
  statsClean: boolean;
  /** True when some statline rows were unreadable and skipped (partial statlines kept). */
  statsPartial: boolean;
  /** Whether the card's invulnerable save state (value or absence) was read cleanly. */
  invulnerableClean: boolean;
  /** Whether the card's weapons parsed cleanly (overall, and per kind). */
  weaponsClean: boolean;
  /** Per-kind cleanliness for whole-kind fallback on count mismatch. */
  rangedWeaponsClean: boolean;
  meleeWeaponsClean: boolean;
  /** Whether KEYWORDS parsed cleanly. */
  keywordsClean: boolean;
  /** Whether FACTION KEYWORDS parsed cleanly. */
  factionKeywordsClean: boolean;
  /** Whether ABILITIES parsed cleanly. */
  abilitiesClean: boolean;
  /** Whether UNIT COMPOSITION parsed cleanly. */
  modelsClean: boolean;
  /** Parsed sheet data; fields whose `*Clean` flag is false are not authoritative. */
  sheet: Sheet;
  /** Lines that could not be parsed cleanly (`pack-line-not-read`). */
  issues: PackIssue[];
}

const STAT_HEADER = /^\s*M\s+T\s+S ?V\s+W\s+L ?D\s+O ?C\b/;
const STAT_HEADER_SECOND = /\bOC\s+(M\s+T\s+S ?V\s+W\s+L ?D\s+O ?C\b)/;
const STAT_ROW =
  /^\s*(\d+[+]?"?|N\/A|-)\s+(\d+|-)\s+(\d+\+|N\/A|-)\s+(\d+|-)\s+(\d+\+|N\/A|-)\s+(\d+|-)(?:\s+(.*))?$/i;
const BADGE_TAIL =
  / {3,}(?:WARHAMMER(?:\s+LEGENDS)?|WA\s*R\s*HA\s*M\s*M\s*E\s*R(?:\s+L\s*E\s*G\s*E\s*N\s*D\s*S)?|LEGENDS?|\d+\+\s*\*?\s*INVULNERABLE\s+SAVE.*)$/i;
const WEAPON_STATS_ONLY =
  /^\s*(Melee|\d+(?:"|”|″)?|N[\\/]A|-)\s+(\d*D\d+(?:\+\d+)?|\d+)\s+(\d+\+|N[\\/]A|-)\s+(\d+|N[\\/]A|-|\*)\s+(-?\d+|N[\\/]A)\s+(\d*D\d+(?:\+\d+)?|\d+)\s*$/i;
const FOOTER_NOTE = /^Before selecting targets for this weapon/i;
const BULLET_LEAD = /^[\u25a0\u25aa\u25e6\u25ab\u2022●◦■▪]\s*/;

/** Maps a faction-pack file name to its official faction slug per FORMAT.md. */
export function fileToFaction(file: string): string {
  if (file === 'emperor_s_children.txt') return 'emperors-children';
  if (file === 'adeptus_titanicus.txt') return 'titan-legions';
  return file.replace(/\.txt$/i, '').replace(/_/g, '-');
}

/** Strips `\u0007` and `\u0008` control/kerning characters (and trailing stray space) from `pdftotext`. */
export const stripPackControls = (raw: string): string => raw.replace(/[\u0007\u0008] ?/g, '');

/** Normalises kerning gaps inside capitalised words (e.g. `V ehicle` → `Vehicle`). */
const fixKerning = (text: string): string =>
  text.replace(/(^|,\s*|\s{2,})([A-Z]) ([a-z]{2,})\b/g, '$1$2$3');

const cleanBadge = (line: string): string =>
  line.replace(BADGE_TAIL, '').replace(/\s{3,}.*$/, '').trim();

// Uppercase card labels only — never lowercase prose like "5+ invulnerable save against ranged attacks."
const isStandaloneInvLine = (line: string): boolean =>
  /^\s*(?:\d+\+\s*\*?\s*)?(?:INVULNERABLE SAVE|INSV)\b/.test(line);

function colOf(lines: string[], pattern: RegExp, minCol = 20): number | null {
  for (const line of lines) {
    const match = pattern.exec(line);
    if (match && match.index >= minCol) return match.index;
  }
  return null;
}

function splitAt(lines: string[], col: number): { left: string[]; right: string[] } {
  const left: string[] = [];
  const right: string[] = [];
  for (const line of lines) {
    if (line.length <= col) {
      left.push(line.trimEnd());
      right.push('');
    } else {
      left.push(line.slice(0, col).trimEnd());
      right.push(line.slice(col).trimEnd());
    }
  }
  return { left, right };
}

/**
 * Adjusts a detected right-column heading offset left by up to 8 characters to land in the
 * actual whitespace gutter shared across the body lines (so wrapped right-column lines that
 * begin 1-2 spaces left of the heading do not leak stray letters into the left column).
 */
function snapToGutter(lines: string[], headingCol: number, maxLeft = 2): number {
  const min = Math.max(15, headingCol - maxLeft);
  let bestCol = headingCol;
  let bestHits = -1;
  for (let c = headingCol; c >= min; c -= 1) {
    let midWord = 0;
    let cleanEdge = 0;
    for (const line of lines) {
      if (line.length <= c) continue;
      const before = line[c - 1];
      const at = line[c];
      if (before !== ' ' && at !== ' ') midWord += 1;
      else if (before === ' ' && at !== ' ') cleanEdge += 1;
    }
    if (midWord === 0 && cleanEdge > bestHits) {
      bestHits = cleanEdge;
      bestCol = c;
    }
  }
  return bestCol;
}

interface ParsedInv {
  found: boolean;
  clean: boolean;
  value: string | null;
  condition: string;
}

function parseInvBlock(
  lines: string[],
  file: string,
  page: number,
  issues: PackIssue[]
): ParsedInv {
  // Match uppercase card labels only — never lowercase prose inside ability descriptions.
  const isHeaderInv = (l: string): boolean =>
    /\bINVULNERABLE SAVE\b/.test(l) || /^\s*INSV\s+\d+\+/i.test(l);
  const idx = lines.findIndex(isHeaderInv);
  if (idx < 0) return { found: false, clean: true, value: null, condition: '' };

  const line = lines[idx].trim();
  const findFootnote = (fromIdx: number): string => {
    let fIdx = fromIdx + 1;
    while (fIdx < lines.length && !lines[fIdx].trim()) fIdx += 1;
    const first = (lines[fIdx] ?? '').trim();
    if (!first.startsWith('*')) return '';
    const parts = [first];
    for (let k = fIdx + 1; k < lines.length; k += 1) {
      const t = lines[k].trim();
      if (!t || /^(?:KEYWORDS\b|FACTION KEYWORDS:|RANGED WEAPONS?|MELEE WEAPONS?|ABILITIES\b|\*)/i.test(t)) break;
      parts.push(t);
    }
    return parts.join(' ');
  };

  // Form A: "5+ INVULNERABLE SAVE" or "5+* INVULNERABLE SAVE * Against ranged attacks only"
  // Form B: "5+ *INVULNERABLE SAVE"
  let m = /^(\d+)\+\s*(\*?)\s*\*?\s*INVULNERABLE SAVE\s*(\*?)(.*)$/i.exec(line);
  if (m) {
    let condition = m[4].trim();
    if (!condition && (m[2] || m[3] || line.includes('*'))) {
      condition = findFootnote(idx);
    }
    return {
      found: true,
      clean: true,
      value: m[1],
      condition: condition.replace(/^[*\s]+|[*\s.]+$/g, ''),
    };
  }

  // Form C: "INVULNERABLE SAVE 4+" or "INVULNERABLE SAVE* 6+"
  m = /^INVULNERABLE SAVE\s*(\*?)\s+(\d+)\+\s*(\*?)(.*)$/i.exec(line);
  if (m) {
    let condition = m[4].trim();
    if (!condition && (m[1] || m[3])) condition = findFootnote(idx);
    return {
      found: true,
      clean: true,
      value: m[2],
      condition: condition.replace(/^[*\s]+|[*\s.]+$/g, ''),
    };
  }

  // Form D: "INSV 5+"
  m = /^INSV\s+(\d+)\+\s*(\*?)(.*)$/i.exec(line);
  if (m) {
    let condition = m[3].trim();
    if (!condition && m[2]) condition = findFootnote(idx);
    return {
      found: true,
      clean: true,
      value: m[1],
      condition: condition.replace(/^[*\s]+|[*\s.]+$/g, ''),
    };
  }

  issues.push({ path: 'statlines', detail: `${file}:${page}: ${line}` });
  return { found: true, clean: false, value: null, condition: '' };
}

const KW_LABEL = /\bKEYWORDS(?:\s*[\u2010-\u2015\u2212\-]\s*(?:ALL MODELS|ALL))?\s*:/i;
const KW_LABEL_LINE = /^(?:KEYWORDS(?:\s*[\u2010-\u2015\u2212\-]\s*(?:ALL MODELS|ALL))?\s*:|FACTION KEYWORDS:)/i;

function parseKeywordsFromColumn(lines: string[]): string[] {
  const joinedLines: string[] = [];
  for (const raw of lines) {
    // Trim leading indent first, then drop any right-column prose separated by 6+ spaces
    // (e.g. `Storm of Bolts:`, `suppressed.`, `DAMAGED:` sitting beside `KEYWORDS:`).
    const leftOnly = raw.trim().replace(/\s{6,}.*$/, '').trim();
    if (!leftOnly) {
      if (joinedLines.length > 0) break;
      continue;
    }
    // Wait: lines that started far right (pure right-column continuations) have `raw.search(/\S/) >= 35`.
    if (joinedLines.length > 0 && raw.search(/\S/) >= 35) break;
    joinedLines.push(leftOnly);
  }
  const combined = fixKerning(joinedLines.join(' '));
  // For `KEYWORDS – ALL MODELS: A, B | <MODEL>: C`, take the unit-wide segment before the first `|`.
  const unitWide = combined.split('|')[0];
  const text = unitWide
    .replace(/\b(?:FACTION KEYWORDS|KEYWORDS(?:\s*[\u2010-\u2015\u2212\-]\s*(?:ALL MODELS|ALL))?|ALL MODELS|ALL)\s*:\s*/gi, '')
    .replace(/\.$/, '');
  return text
    .split(/[,;]/)
    .map((part) => cleanName(fixKerning(part.trim())))
    .filter((part) => part.length > 0);
}

function extractKeywordBand(lines: string[], rightAnchorRe?: RegExp): {
  body: string[];
  keywords: string[];
  factionKeywords: string[];
  foundKeywords: boolean;
  foundFactionKeywords: boolean;
} {
  const cleanLines = lines.map((l) => l.replace(/\s{3,}CONTINUED\s*\([^)]*\)\s*$/i, ''));
  const kwIdx = cleanLines.findIndex((l) => KW_LABEL.test(l) && !/\bFACTION KEYWORDS:/i.test(l));
  const fkwIdx = cleanLines.findIndex((l) => /\bFACTION KEYWORDS:/i.test(l));
  const startCandidates = [kwIdx, fkwIdx].filter((i) => i >= 0);
  if (!startCandidates.length) {
    return {
      body: cleanLines,
      keywords: [],
      factionKeywords: [],
      foundKeywords: false,
      foundFactionKeywords: false,
    };
  }
  const start = Math.min(...startCandidates);
  const preBand = cleanLines.slice(0, start);
  const band = cleanLines.slice(start);
  const rawFCol = colOf(band, /\bFACTION KEYWORDS:/i, 10);
  // Snap `fCol` left by at most 2 chars into a clean whitespace gutter (fixes `tyranids.txt:11`
  // `Tyranids` shifted 1 char left of `FACTION KEYWORDS:` after stripping `\b`).
  const fkwBandIdx = band.findIndex((l) => /\bFACTION KEYWORDS:/i.test(l));
  const fCol =
    rawFCol !== null && fkwBandIdx >= 0
      ? snapToGutter(band.slice(fkwBandIdx), rawFCol)
      : rawFCol;
  const rawAnchorCol = rightAnchorRe ? colOf(cleanLines, rightAnchorRe, 20) : null;
  const anchorCol = rawAnchorCol !== null ? snapToGutter(cleanLines, rawAnchorCol) : null;
  // When `KEYWORDS:` sits in the left column beside an ongoing right-column `ABILITIES` /
  // `UNIT COMPOSITION` block (e.g. `blood_angels.txt:6`, `masters-of-the-maelstrom`,
  // `quartermaster-cadre-squad`, `death-rider-commissar`, `lukas-the-trickster`,
  // `remote-sensor-tower`, Titans, Cerastus Knights), preserve the overlapping right-column text
  // (up to `FACTION KEYWORDS:`) in `body`.
  const rightKeepCol =
    anchorCol !== null && (fCol === null || anchorCol <= fCol) ? anchorCol : null;
  const kwLeftCol = rightKeepCol !== null ? rightKeepCol : fCol;
  const leftBand = kwLeftCol !== null ? splitAt(band, kwLeftCol).left : band;
  const rightBand = fCol !== null ? splitAt(band, fCol).right : [];
  const kwStart = leftBand.findIndex((l) => KW_LABEL.test(l) && !/\bFACTION KEYWORDS:/i.test(l));
  const fkwStart = rightBand.findIndex((l) => /\bFACTION KEYWORDS:/i.test(l));
  const bodyTail = band.map((raw, i) => {
    const isBeforeKw = kwStart >= 0 ? i < kwStart : fCol !== null;
    const leftPart = isBeforeKw ? (leftBand[i] ?? '') : '';
    const isBeforeFkw = fkwStart >= 0 ? i < fkwStart : true;
    const rightPart =
      rightKeepCol !== null && isBeforeFkw && raw.length > rightKeepCol
        ? raw.slice(rightKeepCol)
        : '';
    return rightPart ? `${leftPart.padEnd(rightKeepCol!)}${rightPart}` : leftPart;
  });
  const body = [...preBand, ...bodyTail];
  const keywords = kwStart >= 0 ? parseKeywordsFromColumn(leftBand.slice(kwStart)) : [];
  const factionKeywords = fkwStart >= 0 ? parseKeywordsFromColumn(rightBand.slice(fkwStart)) : [];
  return {
    body,
    keywords,
    factionKeywords,
    foundKeywords: kwStart >= 0 && keywords.length > 0,
    foundFactionKeywords: fkwStart >= 0 && factionKeywords.length > 0,
  };
}

function parseSingleStatColumn(
  rows: string[],
  defaultName: string,
  file: string,
  page: number,
  issues: PackIssue[]
): { statlines: SheetStatline[]; clean: boolean } {
  const statlines: SheetStatline[] = [];
  let clean = true;
  let lastModelRaw = '';
  let skippingShiftedModel = false;
  for (let i = 0; i < rows.length; i += 1) {
    const raw = rows[i];
    const trimmed = raw.trim();
    if (!trimmed) {
      if (statlines.length > 0 && lastModelRaw) lastModelRaw = '';
      skippingShiftedModel = false;
      continue;
    }
    if (
      /^(?:RANGED WEAPONS?|MELEE WEAPONS?|ABILITIES|CORE ABILITIES|ARMY RULES|FORTIFICATION\b|KEYWORDS:|FACTION KEYWORDS:)/i.test(
        trimmed
      ) ||
      isStandaloneInvLine(trimmed) ||
      trimmed.startsWith('*')
    ) {
      break;
    }
    const m = STAT_ROW.exec(raw);
    if (!m) {
      const indent = raw.search(/\S/);
      // Shifted OC + model-name line (e.g. `1 SHADOW SPECTRE EXARCH`, `2 KILL TEAM`) belongs to a
      // row whose 5-token stat line sits on an adjacent line; never overwrite the previous row's name.
      if (
        statlines.length > 0 &&
        indent >= 15 &&
        !/\d["+]/.test(trimmed) &&
        /^\d+\s+[A-Z]/.test(trimmed)
      ) {
        lastModelRaw = '';
        skippingShiftedModel = true;
        continue;
      }
      if (
        skippingShiftedModel &&
        indent >= 15 &&
        !/\d["+]/.test(trimmed) &&
        /^[A-Z0-9'’\-\s(),]+$/.test(trimmed)
      ) {
        continue;
      }
      // Wrapped model-name continuation line right beneath a stat row (e.g. "CASSIUS", "TERMINATOR").
      if (
        statlines.length > 0 &&
        lastModelRaw !== '' &&
        indent >= 15 &&
        !/\d["+]/.test(trimmed) &&
        /^[A-Z0-9'’\-\s(),]+$/.test(trimmed)
      ) {
        lastModelRaw = `${lastModelRaw} ${trimmed}`;
        statlines[statlines.length - 1].name = modelName(
          lastModelRaw
            .replace(/^\d+\s+/, '')
            .replace(/\s*\([^()]*\)\s*$/, '')
            .trim()
        );
        continue;
      }
      issues.push({ path: 'statlines', detail: `${file}:${page}: ${trimmed}` });
      clean = false;
      lastModelRaw = '';
      skippingShiftedModel = false;
      continue;
    }
    skippingShiftedModel = false;
    const [, mv, t, sv, w, ld, oc, tail] = m;
    const stats: SheetStatline['stats'] = {};
    const pairs = [
      ['movement', mv, true],
      ['toughness', t, false],
      ['save', sv, false],
      ['wounds', w, false],
      ['leadership', ld, false],
      ['objectiveControl', oc, false],
    ] as const;
    for (const [key, val, isMove] of pairs) {
      const parsed = statValue(val, isMove);
      if (parsed !== null) stats[key] = parsed;
    }
    lastModelRaw = (tail ?? '').trim();
    const rowName = lastModelRaw
      ? modelName(
          lastModelRaw
            .replace(/^\d+\s+/, '')
            .replace(/\s*\([^()]*\)\s*$/, '')
            .trim()
        )
      : defaultName;
    statlines.push({ name: rowName || defaultName, stats, invulnerable: null });
  }
  return { statlines, clean };
}

function expandMultiModelStatlines(rows: SheetStatline[], defaultName: string): SheetStatline[] {
  const out: SheetStatline[] = [];
  for (const row of rows) {
    // Never split a unit's own default name containing "AND" (e.g. Death Company Marines with
    // Boltguns and Jump Packs).
    if (row.name === defaultName) {
      out.push(row);
      continue;
    }
    const parts = row.name
      .split(/,\s*|\s+AND\s+/i)
      .map((p) => modelName(p.trim()))
      .filter(Boolean);
    if (parts.length > 1) {
      for (const name of parts) out.push({ ...row, name });
    } else {
      out.push(row);
    }
  }
  return out;
}

function parseStatlines(
  headerLines: string[],
  defaultName: string,
  file: string,
  page: number,
  issues: PackIssue[]
): { statlines: SheetStatline[]; clean: boolean; consumedEnd: number } {
  const hIdx = headerLines.findIndex((l) => STAT_HEADER.test(l));
  if (hIdx < 0) return { statlines: [], clean: false, consumedEnd: 0 };
  const headerLine = headerLines[hIdx];
  const body = headerLines.slice(hIdx + 1);
  const stopIdx = body.findIndex((raw) => {
    const trimmed = raw.trim();
    return (
      /^(?:RANGED WEAPONS?|MELEE WEAPONS?|ABILITIES|CORE ABILITIES|ARMY RULES|FORTIFICATION\b|KEYWORDS:|FACTION KEYWORDS:)/i.test(
        trimmed
      ) ||
      isStandaloneInvLine(trimmed) ||
      trimmed.startsWith('*')
    );
  });
  const block = stopIdx >= 0 ? body.slice(0, stopIdx) : body;

  // Support 2-column side-by-side statline headers (`M T SV W LD OC    M T SV W LD OC`).
  const secondMatch = STAT_HEADER_SECOND.exec(headerLine);
  if (secondMatch) {
    const secondMCol = secondMatch.index + secondMatch[0].indexOf(secondMatch[1]);
    const { left, right } = splitAt(block, secondMCol);
    const leftRes = parseSingleStatColumn(left, defaultName, file, page, issues);
    const rightRes = parseSingleStatColumn(right, defaultName, file, page, issues);
    const combined = expandMultiModelStatlines([...leftRes.statlines, ...rightRes.statlines], defaultName);
    return {
      statlines: combined,
      clean: leftRes.clean && rightRes.clean && combined.length > 0,
      consumedEnd: hIdx + 1 + block.length,
    };
  }

  const single = parseSingleStatColumn(block, defaultName, file, page, issues);
  const combined = expandMultiModelStatlines(single.statlines, defaultName);
  return {
    statlines: combined,
    clean: single.clean && combined.length > 0,
    consumedEnd: hIdx + 1 + block.length,
  };
}

function splitNameAndTags(rawName: string): { name: string; tags: string[] } {
  const m = /^(.*?)\s*\[([^\]]+)\]\s*$/.exec(rawName.trim());
  if (!m) return { name: cleanName(rawName), tags: [] };
  return {
    name: cleanName(m[1]),
    tags: m[2]
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean),
  };
}

function buildSheetWeapon(
  rawName: string,
  extraTags: string[],
  kind: 'ranged' | 'melee',
  tuple: string[]
): SheetWeapon {
  const { name, tags } = splitNameAndTags(rawName);
  const [range, attacks, skill, strength, ap, damage] = tuple.map((v) =>
    v.replace(/N\\A/i, 'N/A')
  );
  const values: SheetWeapon['values'] = {};
  const cols = [
    ['range', range],
    ['attacks', attacks],
    ['skill', skill],
    ['strength', strength],
    ['armourPenetration', ap],
    ['damage', damage],
  ] as const;
  for (const [key, raw] of cols) {
    const val = key === 'skill' ? skillValue(raw) : statValue(raw);
    if (val !== null) values[key] = val;
  }
  return {
    name,
    kind,
    values,
    tags: [...tags, ...extraTags].map(parseTag).filter((t): t is NonNullable<typeof t> => t !== null),
  };
}

const WEAPON_HEADER_KIND = /\bRANGE\s+A\s+(BS|WS)\s+S\s+AP\s+D\b/i;

function parseWeapons(
  leftLines: string[],
  file: string,
  page: number,
  issues: PackIssue[]
): { weapons: SheetWeapon[]; clean: boolean; rangedClean: boolean; meleeClean: boolean } {
  const splitTags = (raw: string): string[] =>
    raw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

  // Skip inline reminder prose ("One Shot: ...", "[CONVERSION]: ...") and stop before
  // FORTIFICATION rules blocks, keyword bands, or 1-page card sections.
  const bodyLines: string[] = [];
  let inFootnote = false;
  for (const raw of leftLines) {
    const trimmed = raw.trim();
    if (
      KW_LABEL_LINE.test(trimmed) ||
      /^(?:Before selecting|DAMAGED\s*:|FORTIFICATION\b|ORDERS\b|DAEMONIC ALLEGIANCE\b|WARGEAR OPTIONS\b|WARGEAR ABILITIES\b|ABILITIES\s*\(CONTINUED\)|UNIT COMPOSITION\b)/i.test(
        trimmed
      )
    ) {
      break;
    }
    if (/^(?:One Shot\s*:|\[[A-Z0-9\-\s]+\]\s*:)/i.test(trimmed)) {
      const noteText = trimmed.replace(/\s{2,}(?:\d+\+|N[\\/]A|-)\s.*$/i, '');
      inFootnote = !/\.\s*$/.test(noteText);
      continue;
    }
    if (inFootnote) {
      if (!trimmed || /\.\s*$/.test(trimmed)) inFootnote = false;
      continue;
    }
    bodyLines.push(raw);
  }

  // Locate the `RANGE` column so weapon names and stat tuples can be read independently
  // (`pdftotext -layout` slightly shifts their Y positions when a `[TAGS]` line wraps).
  const rangeCols = bodyLines
    .map((l) => WEAPON_HEADER_KIND.exec(l))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => m.index);
  const rangeCol = rangeCols.length ? Math.min(...rangeCols) : null;

  if (rangeCol === null) {
    return { weapons: [], clean: true, rangedClean: true, meleeClean: true };
  }

  // Only consider a line's right side for `Melee` offset if it actually starts with a stat token
  // within 6 chars of `rangeCol`, never cutting into weapon names.
  const statStart = bodyLines
    .map((l) => {
      const from = Math.max(0, rangeCol - 4);
      const slice = l.slice(from);
      if (!/^\s*(?:Melee|\d+"|\d+|N[\\/]A|-)\s+\S/.test(slice)) return null;
      const m = WEAPON_STATS_ONLY.exec(slice);
      if (!m) return null;
      return from + slice.search(/\S/);
    })
    .filter((c): c is number => c !== null);
  const col = statStart.length ? Math.min(rangeCol, ...statStart) : rangeCol;

  const { left: nameCol, right: statsCol } = splitAt(bodyLines, col);

  // 1. Read weapon names and wrapped `[TAGS]` lines per kind (singular or plural header).
  const namesByKind: Record<'ranged' | 'melee', { name: string; tags: string[]; raw: string }[]> = {
    ranged: [],
    melee: [],
  };
  let nameKind: 'ranged' | 'melee' | null = null;
  for (const raw of nameCol) {
    const line = raw.trim();
    if (!line || FOOTER_NOTE.test(line)) continue;
    if (/^RANGED WEAPONS?\b/i.test(line)) {
      nameKind = 'ranged';
      continue;
    }
    if (/^MELEE WEAPONS?\b/i.test(line)) {
      nameKind = 'melee';
      continue;
    }
    if (nameKind === null || line.startsWith('*') || isStandaloneInvLine(line)) continue;
    if (/^One Shot\s*:/i.test(line)) continue;

    const bucket = namesByKind[nameKind];
    // Handle multi-line wrapped `[TAG1,\nTAG2]` blocks.
    if (
      bucket.length > 0 &&
      /^\[/.test(bucket[bucket.length - 1].raw) &&
      !bucket[bucket.length - 1].raw.endsWith(']')
    ) {
      if (line.endsWith(']')) {
        const prev = bucket.pop()!;
        const joinedTags = `${prev.raw} ${line}`.slice(1, -1);
        if (bucket.length > 0) bucket[bucket.length - 1].tags.push(...splitTags(joinedTags));
      } else {
        bucket[bucket.length - 1].raw = `${bucket[bucket.length - 1].raw} ${line}`;
      }
      continue;
    }
    if (line.startsWith('[') && line.endsWith(']')) {
      if (bucket.length > 0) {
        bucket[bucket.length - 1].tags.push(...splitTags(line.slice(1, -1)));
      }
      continue;
    }
    if (
      bucket.length > 0 &&
      bucket[bucket.length - 1].name.includes('[') &&
      !bucket[bucket.length - 1].name.includes(']')
    ) {
      bucket[bucket.length - 1].name = `${bucket[bucket.length - 1].name} ${line}`;
      continue;
    }
    if (/^One Shot\b/i.test(line) || /\.\s*$/.test(line)) continue;

    // Wrapped weapon-name continuation starting with a lowercase letter (e.g. Tesseract Ark:
    // "Tesseract singularity chamber – particle\nhurricane [IGNORES COVER, TORRENT]").
    if (/^[a-z]/.test(line) && bucket.length > 0) {
      bucket[bucket.length - 1].name = `${bucket[bucket.length - 1].name} ${line}`;
      bucket[bucket.length - 1].raw = `${bucket[bucket.length - 1].raw} ${line}`;
      continue;
    }

    bucket.push({ name: line, tags: [], raw: line });
  }

  // 2. Read stat tuples per kind from the right sub-column.
  const statsByKind: Record<'ranged' | 'melee', { tuple: string[]; raw: string }[]> = {
    ranged: [],
    melee: [],
  };
  let statKind: 'ranged' | 'melee' = 'ranged';
  const badStatLine: Record<'ranged' | 'melee', boolean> = { ranged: false, melee: false };
  for (const raw of statsCol) {
    const line = raw.trim();
    if (!line || line.startsWith('*') || isStandaloneInvLine(line)) continue;
    const headerMatch = WEAPON_HEADER_KIND.exec(line);
    if (headerMatch) {
      statKind = headerMatch[1].toUpperCase() === 'WS' ? 'melee' : 'ranged';
      continue;
    }
    const splitHeader = /^A\s+(BS|WS)\s+S\s+AP\s+D\b/i.exec(line);
    if (splitHeader) {
      statKind = splitHeader[1].toUpperCase() === 'WS' ? 'melee' : 'ranged';
      continue;
    }
    if (/^RANGE$/i.test(line)) continue;
    const tupleMatch = WEAPON_STATS_ONLY.exec(line);
    if (tupleMatch) {
      const tuple = tupleMatch.slice(1, 7);
      const kind: 'ranged' | 'melee' = /^melee$/i.test(tuple[0])
        ? 'melee'
        : /\d/.test(tuple[0])
          ? 'ranged'
          : statKind;
      statsByKind[kind].push({ tuple, raw: line });
      continue;
    }
    if (!FOOTER_NOTE.test(line)) {
      badStatLine[statKind] = true;
    }
  }

  // 3. Pair each kind 1-to-1 when counts match; otherwise fall back that entire kind cleanly
  // with ONE canonical count-mismatch note (no per-fragment spam).
  const weapons: SheetWeapon[] = [];
  const kindClean: Record<'ranged' | 'melee', boolean> = {
    ranged: !badStatLine.ranged,
    melee: !badStatLine.melee,
  };
  for (const kind of ['ranged', 'melee'] as const) {
    const names = namesByKind[kind];
    const stats = statsByKind[kind];
    if (badStatLine[kind] || names.length !== stats.length) {
      issues.push({
        path: 'weapons',
        detail: `${file}:${page}: ${kind} count mismatch: ${names.length} names vs ${stats.length} stat rows`,
      });
      kindClean[kind] = false;
      continue;
    }
    for (let i = 0; i < names.length; i += 1) {
      weapons.push(buildSheetWeapon(names[i].name, names[i].tags, kind, stats[i].tuple));
    }
  }
  return {
    weapons,
    clean: kindClean.ranged && kindClean.melee,
    rangedClean: kindClean.ranged,
    meleeClean: kindClean.melee,
  };
}

function parseAbilitySection(lines: string[], defaultType: 'datasheet' | 'wargear'): SheetAbility[] {
  const abilities: SheetAbility[] = [];
  let current: SheetAbility | null = null;
  let mode: 'normal' | 'wargear' = defaultType === 'wargear' ? 'wargear' : 'normal';
  let inDesignerNote = false;

  const commit = (): void => {
    if (!current) return;
    current.text = current.text ? joined(current.text) : null;
    abilities.push(current);
    current = null;
  };

  for (const raw of lines) {
    const line = fixKerning(raw.trim());
    if (!line) {
      inDesignerNote = false;
      continue;
    }
    if (/^(?:ABILITIES(?:\s*\(CONTINUED\))?|FACTION KEYWORDS:|KEYWORDS:)$/i.test(line)) continue;
    if (/^WARGEAR ABILITIES\b/i.test(line)) {
      commit();
      inDesignerNote = false;
      mode = 'wargear';
      continue;
    }
    if (
      /^(?:ATTACHED UNIT|LEADER|SUPPORT|UNIT COMPOSITION|TRANSPORT|ORDERS)\b$/i.test(line) ||
      /^ABILITIES\s+CONTINUED\s+ON\s+NEXT\s+PAGE/i.test(line) ||
      FOOTER_NOTE.test(line)
    ) {
      commit();
      break;
    }
    if (isStandaloneInvLine(line) || /^\*\s+/.test(line)) {
      commit();
      inDesignerNote = false;
      continue;
    }
    if (/^Designer[’']s Note\s*:/i.test(line)) {
      commit();
      inDesignerNote = true;
      continue;
    }
    if (/^CORE ABILITIES\s+/i.test(line)) {
      commit();
      inDesignerNote = false;
      const rest = line.replace(/^CORE ABILITIES\s+/i, '');
      for (const item of rest.split(',').map((s) => s.trim()).filter(Boolean)) {
        const rated = splitRating(cleanName(item));
        abilities.push({ type: 'core', ...rated, name: cleanName(rated.name), text: null });
      }
      continue;
    }
    if (/^ARMY RULES\s+/i.test(line)) {
      commit();
      inDesignerNote = false;
      const rest = line.replace(/^ARMY RULES\s+/i, '');
      for (const item of rest.split(',').map((s) => s.trim()).filter(Boolean)) {
        abilities.push({ type: 'faction', name: cleanName(item), text: null });
      }
      continue;
    }
    if (/^CORE:\s*/i.test(line)) {
      commit();
      inDesignerNote = false;
      const rest = line.replace(/^CORE:\s*/i, '');
      for (const item of rest.split(',').map((s) => s.trim()).filter(Boolean)) {
        const rated = splitRating(cleanName(item));
        abilities.push({ type: 'core', ...rated, name: cleanName(rated.name), text: null });
      }
      continue;
    }
    if (/^FACTION:\s*/i.test(line)) {
      commit();
      inDesignerNote = false;
      const rest = line.replace(/^FACTION:\s*/i, '');
      for (const item of rest.split(',').map((s) => s.trim()).filter(Boolean)) {
        abilities.push({ type: 'faction', name: cleanName(item), text: null });
      }
      continue;
    }
    if (/^DAMAGED:\s*/i.test(line)) {
      commit();
      inDesignerNote = false;
      const range = cleanName(line.replace(/^DAMAGED:\s*/i, ''));
      current = { type: 'damaged', name: `Damaged: ${range}`, text: '' };
      continue;
    }

    const heading = /^([A-Z][A-Za-z0-9'’\-\s(),!]{1,65}?):\s*(.*)$/.exec(line);
    const continuedMidSentence =
      current !== null &&
      ((!heading?.[2].trim() && Boolean(current.text && !/[.!?"”']$/.test(current.text))) ||
        Boolean(heading && /\b(?:roll\s+(?:one|a|\d*D\d+)|D\d+)$/i.test(heading[1].trim())));
    if (
      heading &&
      !continuedMidSentence &&
      !heading[1].includes('.') &&
      !/^(?:On a|If|While|Each|When|At the|In your|Before|After|Once|Until|This|That|Select|Roll|You|For (?:each|every|any|all))\b/.test(
        heading[1]
      )
    ) {
      commit();
      inDesignerNote = false;
      const name = cleanName(heading[1]);
      if (mode === 'wargear') {
        current = { type: 'wargear', name, wargear: name, text: heading[2] };
      } else {
        current = { type: 'datasheet', name, text: heading[2] };
      }
      continue;
    }

    if (inDesignerNote) continue;
    if (current) {
      current.text = current.text ? `${current.text} ${line}` : line;
    }
  }
  commit();
  return abilities;
}

const ALL_CAPS_RULE_HEADING =
  /^(?!WARGEAR(?:\s+OPTIONS)?$|OR$|AND$|NONE\.?$)[A-Z][A-Z0-9'’\- ]{2,}$/;

const OPTION_PROFILE_NOTE =
  /^(?:\*\s*The profile for\b|\*{1,2}\s*T\s*his drone[’']s rules can be found\b)/i;

/** Parses one single-column list of `WARGEAR OPTIONS` bullets. */
function parseOptionsColumn(lines: string[]): string[] {
  const bullets: string[] = [];
  let inProfileNote = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      inProfileNote = false;
      continue;
    }
    if (
      KW_LABEL_LINE.test(line) ||
      /^(?:WARGEAR OPTIONS|WARGEAR|ATTACHED UNIT|UNIT COMPOSITION|WARGEAR ABILITIES|ABILITIES\s*\(CONTINUED\)|DEPLOYMENT|TRANSPORT|LEADER|SUPPORT)$/i.test(
        line
      ) ||
      ALL_CAPS_RULE_HEADING.test(line)
    ) {
      if (!/^(?:WARGEAR OPTIONS|WARGEAR)$/i.test(line)) break;
      continue;
    }
    if (OPTION_PROFILE_NOTE.test(line)) {
      inProfileNote = !/\.\s*$/.test(line);
      continue;
    }
    if (inProfileNote) {
      if (/\.\s*$/.test(line)) inProfileNote = false;
      continue;
    }
    if (/^[\u25a0\u2022●]/.test(line) || (bullets.length === 0 && /^▪/.test(line))) {
      bullets.push(line.replace(BULLET_LEAD, '').trim());
    } else if (/^[\u25e6\u25ab◦▪]/.test(line) && bullets.length > 0) {
      bullets[bullets.length - 1] = `${bullets[bullets.length - 1]} \u25e6 ${line.replace(BULLET_LEAD, '').trim()}`;
    } else if (/^\*{3}\s+/.test(line)) {
      bullets.push(line);
    } else if (bullets.length > 0) {
      bullets[bullets.length - 1] = `${bullets[bullets.length - 1]} ${line}`;
    }
  }
  return Array.from(new Set(bullets.map(joined).filter(isOption)));
}

/**
 * Joins wrapped bullet lines (`■ ...` and nested `◦ ...`) from `WARGEAR OPTIONS` or `WARGEAR`.
 * Splits 2-sub-column option layouts (e.g. Fortis Kill Team, Nemesis Claw) vertically when lines
 * carry a second top-level `■` bullet separated by 2+ spaces, reading left then right top-to-bottom.
 */
function parseOptions(lines: string[]): string[] {
  const secondCols: number[] = [];
  for (const raw of lines) {
    const m = /\S\s{2,}([\u25a0\u2022●])\s/.exec(raw);
    if (m) secondCols.push(m.index + m[0].indexOf(m[1]));
  }
  if (secondCols.length > 0) {
    const rawSubCol = Math.min(...secondCols);
    // Snap left by at most 2 chars only for a clean gutter without cutting words.
    const subCol = snapToGutter(lines, rawSubCol);
    const { left, right } = splitAt(lines, subCol);
    return Array.from(new Set([...parseOptionsColumn(left), ...parseOptionsColumn(right)]));
  }
  return parseOptionsColumn(lines);
}

const COMP_STOP =
  /^(?:ATTACHED UNIT|ATTACH[EÉ]S|LEADER|SUPPORT|WARGEAR OPTIONS|WARGEAR ABILITIES|FACTION KEYWORDS:|TRANSPORT|ORDERS|[A-Z\u00c0-\u00de][A-Z\u00c0-\u00de0-9'’\-. ]{2,})$/;

/** Joins wrapped lines from `UNIT COMPOSITION` into model bullets and `is equipped with:` sentences. */
function parseCompositionBlock(lines: string[]): { compLines: string[]; loadoutLines: string[] } {
  const entries: string[] = [];
  let inDesignerNote = false;
  let inSubRoster = false;
  let sawBlank = false;
  for (const raw of lines) {
    const line = fixKerning(raw.trim()).replace(/^(\d+)([A-Z])/, '$1 $2');
    if (!line) {
      inDesignerNote = false;
      sawBlank = true;
      continue;
    }
    if (/^UNIT COMPOSITION$/i.test(line)) {
      sawBlank = false;
      continue;
    }
    if (KW_LABEL_LINE.test(line) || COMP_STOP.test(line)) {
      break;
    }
    if (/^Designer[’']s Note\s*:/i.test(line)) {
      inDesignerNote = true;
      continue;
    }
    if (inDesignerNote) continue;
    const afterBlankSentence =
      sawBlank && entries.length > 0 && /[.!?]$/.test(entries[entries.length - 1]);
    sawBlank = false;
    // Skip named-member sub-bullets (`◦ Vael Donatus`) beneath a roster count (`■ 8 Kill Team Veterans:`).
    if (/^[\u25e6\u25ab◦▪]/.test(line) && inSubRoster) continue;
    if (/^[\u25a0\u2022●]/.test(line)) {
      inSubRoster = /:\s*$/.test(line);
      entries.push(line.replace(BULLET_LEAD, '').trim().replace(/^(\d+)([A-Z])/, '$1 $2'));
    } else if (/^[\u25e6\u25ab◦▪]/.test(line)) {
      entries.push(line.replace(BULLET_LEAD, '').trim().replace(/^(\d+)([A-Z])/, '$1 $2'));
    } else if (
      entries.length === 0 ||
      afterBlankSentence ||
      (isEquipped(line) &&
        !(
          entries[entries.length - 1] !== undefined &&
          /\b(?:the|a|an|using|with)$/i.test(entries[entries.length - 1])
        ))
    ) {
      inSubRoster = false;
      entries.push(line);
    } else if (entries[entries.length - 1].endsWith(';') || !/^(?:OR|or:|One of the following:)$/i.test(line)) {
      entries[entries.length - 1] = `${entries[entries.length - 1]} ${line}`;
    } else {
      inSubRoster = false;
      entries.push(line);
    }
  }
  const compLines: string[] = [];
  const loadoutLines: string[] = [];
  for (const entry of entries.map(joined)) {
    if (isEquipped(entry)) loadoutLines.push(entry);
    else compLines.push(entry);
  }
  return { compLines, loadoutLines };
}

function sectionSlice(lines: string[], startRe: RegExp, stopRe: RegExp): string[] {
  const start = lines.findIndex((l) => startRe.test(l.trim()));
  if (start < 0) return [];
  const rest = lines.slice(start);
  const end = rest.slice(1).findIndex((l) => stopRe.test(l.trim()));
  return end < 0 ? rest : rest.slice(0, end + 1);
}

const isFrontPageText = (text: string): boolean => {
  const nonEmpty = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  return nonEmpty.slice(0, 12).some((l) => STAT_HEADER.test(l));
};

/** Parses one faction pack `.txt` file into all 1-page and 2-page datasheet cards it contains. */
export function parseFactionPack(file: string, rawText: string): FactionPackCard[] {
  const faction = fileToFaction(file);
  const text = stripPackControls(rawText);
  const nonBlank = text
    .split('\f')
    .map((pageText, index) => ({ page: index + 1, text: pageText }))
    .filter((p) => p.text.trim().length > 0);

  const cards: FactionPackCard[] = [];
  for (let i = 0; i < nonBlank.length; i += 1) {
    const front = nonBlank[i];
    const lines = front.text.split(/\r?\n/);
    const nonEmpty = lines.filter((l) => l.trim().length > 0);
    const headerIdxNe = nonEmpty.slice(0, 12).findIndex((l) => STAT_HEADER.test(l));
    if (headerIdxNe < 0) continue;

    // Name is the non-empty line immediately above the header (skipping a standalone invuln line).
    let nameIdx = headerIdxNe - 1;
    while (nameIdx >= 0 && isStandaloneInvLine(nonEmpty[nameIdx])) nameIdx -= 1;
    const rawName = nameIdx >= 0 ? nonEmpty[nameIdx] : '';
    const name = cleanName(cleanBadge(rawName));
    if (!name) continue;

    // 1-page datasheets (e.g. aeldari.txt:12-15) carry UNIT COMPOSITION on the front page itself;
    // do not consume the next page as their back page. Otherwise pair with the following non-blank
    // page only when it does not start a new datasheet.
    const isOnePage = /\bUNIT COMPOSITION\b/.test(front.text);
    const candidateBack = !isOnePage ? (nonBlank[i + 1] ?? null) : null;
    const back = candidateBack && !isFrontPageText(candidateBack.text) ? candidateBack : null;
    const issues: PackIssue[] = [];

    // Front page: extract keyword band first (preserving overlapping right-column ABILITIES),
    // then split body horizontally at ABILITIES.
    const frontKw = extractKeywordBand(lines, /\b(?:CORE ABILITIES|ARMY RULES|ABILITIES)\b/);
    const headerLineIdx = frontKw.body.findIndex((l) => STAT_HEADER.test(l));
    const preBody = frontKw.body.slice(0, headerLineIdx);
    const statAndRest = frontKw.body.slice(headerLineIdx);
    const bodyStart = statAndRest.findIndex(
      (l, idx) =>
        idx > 0 &&
        /^\s*(?:RANGED WEAPONS?|MELEE WEAPONS?|FORTIFICATION\b)/i.test(l)
    );
    const fallbackBodyStart =
      bodyStart > 0
        ? bodyStart
        : statAndRest.findIndex(
            (l, idx) => idx > 0 && /\b(?:CORE ABILITIES|ARMY RULES|ABILITIES)\b/.test(l)
          );
    const headerBand = fallbackBodyStart > 0 ? statAndRest.slice(0, fallbackBodyStart) : statAndRest;
    const mainBody = fallbackBodyStart > 0 ? statAndRest.slice(fallbackBodyStart) : [];

    // When ABILITIES sits beside the header/statline band (e.g. INQUISITOR OSTROMANDEUS, FORTIS
    // KILL TEAM), split headerBand at that column too so right-column ability prose never appends
    // to model names or produces bogus statlines notes.
    const headerAbCol = colOf(headerBand, /\b(?:CORE ABILITIES|ARMY RULES|ABILITIES)\b/, 25);
    const { left: statBand, right: headerAbilities } =
      headerAbCol !== null ? splitAt(headerBand, headerAbCol) : { left: headerBand, right: [] };

    const parsedStats = parseStatlines(statBand, name, file, front.page, issues);

    // Split mainBody at ABILITIES / CORE ABILITIES / ARMY RULES column (falling back to headerAbCol
    // when ABILITIES started up in headerBand). Allow at most 2 chars leftward snap into a clean
    // whitespace gutter (fixes `equipped` starting 1 char left of `ABILITIES` on 1-page cards
    // without slicing through `D` or `FACTION:`).
    const rawAbCol =
      colOf(mainBody, /\b(?:CORE ABILITIES|ARMY RULES|ABILITIES)\b/, 25) ?? headerAbCol;
    const dEndCols = mainBody
      .map((l) => /\bRANGE\s+A\s+(?:BS|WS)\s+S\s+AP\s+D\b/i.exec(l))
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => m.index + m[0].length + 2);
    const minFrontCol = dEndCols.length ? Math.max(...dEndCols) : 25;
    let abCol = rawAbCol;
    if (rawAbCol !== null) {
      const floor = Math.max(minFrontCol, rawAbCol - 2);
      for (let c = rawAbCol; c >= floor; c -= 1) {
        const cleanBoundary = mainBody.every(
          (l) => l.length <= c || l[c - 1] === ' ' || l[c] === ' '
        );
        if (cleanBoundary) abCol = c;
      }
    }
    const { left: frontLeft, right: bodyRight } =
      abCol !== null ? splitAt(mainBody, abCol) : { left: mainBody, right: [] };
    const frontRight = [...headerAbilities, ...bodyRight];

    const parsedWeapons = parseWeapons(frontLeft, file, front.page, issues);

    // Invulnerable save: check preBody (e.g. SHADOW SPECTRES), statBand, and frontRight.
    let inv = parseInvBlock([...preBody, ...statBand], file, front.page, issues);
    if (!inv.found && frontRight.length > 0) {
      inv = parseInvBlock(frontRight, file, front.page, issues);
    }
    const statlines: SheetStatline[] = parsedStats.statlines.map((row) => ({
      ...row,
      invulnerable:
        inv.found && inv.clean && inv.value !== null
          ? { value: inv.value, condition: inv.condition }
          : null,
      statesNone: !inv.found && inv.clean,
    }));

    const abilities = parseAbilitySection(frontRight, 'datasheet');

    // Front-page left-column DAMAGED:, ABILITIES (CONTINUED), and WARGEAR ABILITIES.
    const frontExtraAbStop =
      /^(?:WARGEAR ABILITIES\b|ABILITIES\s*\(CONTINUED\)|DAMAGED\s*:|FORTIFICATION\b|UNIT COMPOSITION\b|ATTACHED UNIT\b|LEADER\b|SUPPORT\b|WARGEAR OPTIONS\b|WARGEAR$|DEPLOYMENT\b|KEYWORDS(?:\s*[\u2010-\u2015\u2212\-]\s*(?:ALL MODELS|ALL))?\s*:|FACTION KEYWORDS:|TRANSPORT\b|ORDERS\b|Before selecting)/i;
    const frontDamagedAb = sectionSlice(frontLeft, /^DAMAGED\s*:/i, frontExtraAbStop);
    if (frontDamagedAb.length > 0) {
      abilities.push(...parseAbilitySection(frontDamagedAb, 'datasheet'));
    }
    const frontContAb = sectionSlice(frontLeft, /^ABILITIES\s*\(CONTINUED\)$/i, frontExtraAbStop);
    if (frontContAb.length > 0) {
      abilities.push(...parseAbilitySection(frontContAb, 'datasheet'));
    }
    const frontWargearAb = sectionSlice(frontLeft, /^WARGEAR ABILITIES$/i, frontExtraAbStop);
    if (frontWargearAb.length > 0) {
      abilities.push(...parseAbilitySection(frontWargearAb, 'wargear'));
    }

    // Back page: split at UNIT COMPOSITION or WARGEAR ABILITIES column.
    let options: string[] = [];
    let loadout: string[] = [];
    let compLines: string[] = [];
    let backKw = {
      keywords: [] as string[],
      factionKeywords: [] as string[],
      foundKeywords: false,
      foundFactionKeywords: false,
    };

    const backPageSource = back ? back.text.split(/\r?\n/) : isOnePage ? frontLeft : null;
    const backPageNum = back?.page ?? front.page;

    if (backPageSource) {
      const kwExtracted = back
        ? extractKeywordBand(backPageSource, /\b(?:UNIT COMPOSITION|WARGEAR ABILITIES)\b/)
        : { body: backPageSource, keywords: [] as string[], factionKeywords: [] as string[], foundKeywords: false, foundFactionKeywords: false };
      if (back) backKw = kwExtracted;
      const rightCols = back
        ? [
            colOf(kwExtracted.body, /\bUNIT COMPOSITION\b/, 20),
            colOf(kwExtracted.body, /\bWARGEAR ABILITIES\b/, 20),
          ].filter((c): c is number => c !== null)
        : [];
      const rawBackCol = rightCols.length ? Math.min(...rightCols) : null;
      const backCol = rawBackCol !== null ? snapToGutter(kwExtracted.body, rawBackCol, 4) : null;
      const { left: backLeft, right: backRight } = back
        ? backCol !== null
          ? splitAt(kwExtracted.body, backCol)
          : { left: kwExtracted.body, right: [] }
        : { left: kwExtracted.body, right: kwExtracted.body };

      // Move any right-column bullet stranded at the end of a left-column line back to backRight
      // (fixes `"None ■"` options and missing `■ 1 Death Guard Cultist Champion` bullets).
      if (back && backCol !== null) {
        for (let r = 0; r < backLeft.length; r += 1) {
          const m = /\s{2,}([\u25a0\u25e6\u25ab\u2022●◦▪])$/.exec(backLeft[r]);
          if (m) {
            backLeft[r] = backLeft[r].slice(0, m.index).trimEnd();
            backRight[r] = `${m[1]} ${backRight[r].trimStart()}`;
          }
        }
      }

      const wargearOptLines = sectionSlice(
        backLeft,
        /^(?:WARGEAR OPTIONS|WARGEAR)$/i,
        /^(?:UNIT COMPOSITION\b|WARGEAR ABILITIES\b|ABILITIES\s*\(CONTINUED\)|ATTACHED UNIT\b|DEPLOYMENT\b|KEYWORDS(?:\s*[\u2010-\u2015\u2212\-]\s*(?:ALL MODELS|ALL))?\s*:|FACTION KEYWORDS:|TRANSPORT\b|LEADER\b|SUPPORT\b|ORDERS\b)/i
      );
      const rawOptions = parseOptions(wargearOptLines);
      const movedFromOptions = rawOptions.filter(isEquipped);
      options = rawOptions.filter((line) => !isEquipped(line));

      const compSection = sectionSlice(
        backRight,
        /^UNIT COMPOSITION$/i,
        /^(?:ATTACHED UNIT\b|LEADER\b|SUPPORT\b|WARGEAR ABILITIES\b|WARGEAR OPTIONS\b|DEPLOYMENT\b|KEYWORDS(?:\s*[\u2010-\u2015\u2212\-]\s*(?:ALL MODELS|ALL))?\s*:|FACTION KEYWORDS:|TRANSPORT\b|ORDERS\b)/i
      );
      const parsedComp = parseCompositionBlock(compSection);
      compLines = parsedComp.compLines;
      loadout = Array.from(new Set([...parsedComp.loadoutLines, ...movedFromOptions]));

      const wargearAbStop =
        /^(?:UNIT COMPOSITION\b|ATTACHED UNIT\b|LEADER\b|SUPPORT\b|WARGEAR OPTIONS\b|WARGEAR$|ABILITIES\s*\(CONTINUED\)|DEPLOYMENT\b|KEYWORDS(?:\s*[\u2010-\u2015\u2212\-]\s*(?:ALL MODELS|ALL))?\s*:|FACTION KEYWORDS:|TRANSPORT\b|ORDERS\b)/i;
      const wargearAbRight = sectionSlice(backRight, /^WARGEAR ABILITIES$/i, wargearAbStop);
      const wargearAbLeft = back
        ? sectionSlice(backLeft, /^WARGEAR ABILITIES$/i, wargearAbStop)
        : [];
      for (const sec of [wargearAbLeft, wargearAbRight]) {
        if (sec.length > 0) abilities.push(...parseAbilitySection(sec, 'wargear'));
      }
      if (back) {
        const backContAb = sectionSlice(backLeft, /^ABILITIES\s*\(CONTINUED\)$/i, wargearAbStop);
        if (backContAb.length > 0) {
          abilities.push(...parseAbilitySection(backContAb, 'datasheet'));
        }
      }
    }

    const { models, unread } = readComposition(compLines, loadout);
    for (const line of unread) {
      issues.push({
        path: 'models',
        detail: `${file}:${backPageNum}: ${line}`,
      });
    }

    const keywords = frontKw.foundKeywords ? frontKw.keywords : backKw.keywords;
    const factionKeywords = frontKw.foundFactionKeywords
      ? frontKw.factionKeywords
      : backKw.factionKeywords;
    const keywordsClean = frontKw.foundKeywords || backKw.foundKeywords;
    const factionKeywordsClean = frontKw.foundFactionKeywords || backKw.foundFactionKeywords;

    cards.push({
      file,
      faction,
      frontPage: front.page,
      backPage: back?.page ?? null,
      ref: `${file}:${front.page}`,
      name,
      statsClean: parsedStats.statlines.length > 0,
      statsPartial: !parsedStats.clean && parsedStats.statlines.length > 0,
      invulnerableClean: inv.clean && parsedStats.statlines.length > 0,
      weaponsClean: parsedWeapons.clean,
      rangedWeaponsClean: parsedWeapons.rangedClean,
      meleeWeaponsClean: parsedWeapons.meleeClean,
      keywordsClean,
      factionKeywordsClean,
      abilitiesClean: abilities.length > 0,
      modelsClean: models.length > 0 && unread.length === 0,
      sheet: {
        source: 'faction-pack',
        name,
        statlines,
        weapons: parsedWeapons.weapons,
        models,
        unread: unread.length ? unread : undefined,
        keywords,
        factionKeywords,
        abilities,
        options,
        loadout,
      },
      issues,
    });
  }
  return cards;
}

/** Reads every faction pack file. */
export function readFactionPacks(files: FactionPackFile[]): FactionPackCard[] {
  return files.flatMap(({ file, text }) => parseFactionPack(file, text));
}

/**
 * Applies the `TITANICUS TRAITORIS` rule from `adeptus_titanicus.txt` for a Chaos Titan matched
 * to its loyalist card: replaces ordinary keyword `Imperium` with `Chaos` and faction keyword
 * `Adeptus Titanicus` with `Titanicus Traitoris`.
 */
export function chaosTitanPackCard(card: FactionPackCard, chaosName: string): FactionPackCard {
  const keywords = card.sheet.keywords.map((k) =>
    nameKey(k) === 'imperium' ? 'Chaos' : k
  );
  const factionKeywords = card.sheet.factionKeywords.map((k) =>
    nameKey(k) === 'adeptus titanicus' ? 'Titanicus Traitoris' : k
  );
  return {
    ...card,
    name: chaosName,
    sheet: {
      ...card.sheet,
      name: chaosName,
      keywords,
      factionKeywords,
    },
  };
}
