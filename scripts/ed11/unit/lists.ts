// Keywords and faction keywords, voted one at a time.

import { sorted } from '../text';
import type { Findings } from './findings';
import { cleanName, nameKey } from './notation';
import type { PackSheet, Sheet } from './sheet';
import type { Source, Statements } from './vote';

export interface KeywordList {
  agreed: string[];
  unresolved: string[];
}

const MINOR_WORDS = new Set(['of', 'the', 'and', 'in', 'on', 'to', 'with']);

/** Formats an ALL-CAPS or all-lowercase pack-only keyword as Title Case. */
function titleCaseKeyword(raw: string): string {
  const cleaned = cleanName(raw);
  const isAllCaps = cleaned === cleaned.toUpperCase() && /[A-Z]/.test(cleaned);
  const isAllLower = cleaned === cleaned.toLowerCase() && /[a-z]/.test(cleaned);
  if (!isAllCaps && !isAllLower) return cleaned;
  return cleaned
    .toLowerCase()
    .split(' ')
    .map((word, index) =>
      index > 0 && MINOR_WORDS.has(word)
        ? word
        : word.replace(/(^|-)[a-z]/g, (m) => m.toUpperCase())
    )
    .join(' ');
}

export function voteKeywords(
  sheets: Sheet[],
  field: 'keywords' | 'factionKeywords',
  findings: Findings,
  pack?: PackSheet
): KeywordList {
  const packClean =
    pack !== undefined &&
    (field === 'keywords' ? pack.keywordsClean : pack.factionKeywordsClean);
  const packList = packClean ? pack!.sheet[field].filter((k) => nameKey(k)) : [];
  const listed = new Map(sheets.map((s) => [s, s[field].filter((k) => nameKey(k))]));
  const speakers = sheets.filter((s) => listed.get(s)!.length);
  const out: KeywordList = { agreed: [], unresolved: [] };
  const keys = sorted(
    new Set([
      ...packList.map(nameKey),
      ...speakers.flatMap((s) => listed.get(s)!.map(nameKey)),
    ])
  );
  if (!speakers.length && !packList.length) {
    findings.gap(`no-${field}`, field, 'no source lists any');
  }
  for (const key of keys) {
    const statements: Statements = {};
    let shown = '';
    const packFound = packList.find((k) => nameKey(k) === key);
    for (const sheet of speakers) {
      const found = listed.get(sheet)!.find((k) => nameKey(k) === key);
      statements[sheet.source as Source] = found === undefined ? 'absent' : 'present';
      // Prefer display spelling from the first unofficial source (gdc, wahapedia, kdc).
      shown ||= found === undefined ? '' : cleanName(found);
    }
    if (!shown && packFound !== undefined) shown = titleCaseKeyword(packFound);
    const packVal = packClean
      ? { value: packFound === undefined ? 'absent' : 'present', file: pack!.file }
      : undefined;
    const value = findings.settle('keyword', `${field}[${key}]`, statements, packVal);
    if (value === 'present') out.agreed.push(shown);
    else if (value === null) out.unresolved.push(shown);
  }
  return out;
}
