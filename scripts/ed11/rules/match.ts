// Pure matching, alias tracking, normalisation, and Q8 text-completion helpers for rules files.

import type { RuleName } from '../aliases';
import { isObject } from '../json';
import type { JsonObject } from '../json';
import { cleanName, looseKey, nameKey, wordingKey } from '../unit/notation';
import { PHASE_ORDER } from './types';
import type { RulesSource, StratagemPhase, StratagemTurn } from './types';

/**
 * FORMAT.md match key: `nameKey`, stripping any `(...)` remarks, stripping a trailing word
 * `upgrade`, stripping a leading word `the`, then `looseKey`, then removing all spaces.
 */
export function ruleMatchKey(name: string): string {
  const withoutParens = cleanName(name).replace(/\([^()]*\)/g, '');
  const stripped = nameKey(withoutParens)
    .replace(/\bupgrade$/, '')
    .replace(/^the\b/, '')
    .trim();
  return looseKey(stripped).replace(/ /g, '');
}

/** Cleans an enhancement's display name: strips `(Upgrade)` and `(one per army)`, keeps `(Aura)`. */
export function cleanEnhancementName(officialName: string): string {
  return cleanName(officialName)
    .replace(/\(upgrade\)/gi, '')
    .replace(/\(one per army\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isUpgradeName(officialName: string): boolean {
  return /\(upgrade\)/i.test(officialName);
}

export function isOnePerArmyName(officialName: string): boolean {
  return /\(one per army\)/i.test(officialName);
}

/** Tracks `aliases.json` `ruleNames` lookups and reports unused entries. */
export class RuleNameAliases {
  private readonly byKey = new Map<string, RuleName>();
  private readonly used = new Set<RuleName>();

  constructor(private readonly entries: readonly RuleName[]) {
    for (const entry of entries) {
      this.byKey.set(`${entry.officialId}\0${entry.source}`, entry);
    }
  }

  /** Checks if `sourceName` matches `officialId` directly or via a `ruleNames` entry. */
  matches(officialId: string, source: RulesSource, officialName: string, sourceName: string): boolean {
    if (ruleMatchKey(sourceName) === ruleMatchKey(officialName)) return true;
    const entry = this.byKey.get(`${officialId}\0${source}`);
    if (entry && ruleMatchKey(entry.sourceName) === ruleMatchKey(sourceName)) {
      this.used.add(entry);
      return true;
    }
    return false;
  }

  /** Returns the aliased `sourceName` key for an `(officialId, source)` if configured, marking it used on match. */
  lookup(officialId: string, source: RulesSource): RuleName | undefined {
    return this.byKey.get(`${officialId}\0${source}`);
  }

  markUsed(entry: RuleName): void {
    this.used.add(entry);
  }

  unused(): RuleName[] {
    return this.entries.filter((entry) => !this.used.has(entry));
  }
}

export interface GdcRuleText {
  text: string;
  hasEmptyTitledPart: boolean;
}

/** Joins ordered non-`image` game-datacards rule parts' non-empty `title`, `subTitle`, `text` with `\n`. */
export function joinGdcRuleParts(partsRaw: unknown): GdcRuleText {
  if (!Array.isArray(partsRaw)) return { text: '', hasEmptyTitledPart: false };
  const parts = partsRaw
    .filter(isObject)
    .slice()
    .sort((a, b) => {
      const ao = typeof a.order === 'number' ? a.order : 0;
      const bo = typeof b.order === 'number' ? b.order : 0;
      return ao - bo;
    });
  const lines: string[] = [];
  let hasEmptyTitledPart = false;
  for (const part of parts) {
    if (part.type === 'image') continue;
    const title = typeof part.title === 'string' ? part.title.trim() : '';
    const subTitle = typeof part.subTitle === 'string' ? part.subTitle.trim() : '';
    const text = typeof part.text === 'string' ? part.text.trim() : '';
    if (title && !text) hasEmptyTitledPart = true;
    if (title) lines.push(title);
    if (subTitle) lines.push(subTitle);
    if (text) lines.push(text);
  }
  return { text: lines.join('\n'), hasEmptyTitledPart };
}

/**
 * Q8 incomplete-text check: returns true when game-datacards has a part with a non-empty `title`
 * and empty `text`, OR game-datacards' normalised wording is a strict substring of Wahapedia's
 * longer normalised wording.
 */
export function shouldCompleteFromWahapedia(
  gdcText: string,
  wahaText: string,
  hasEmptyTitledPart = false
): boolean {
  if (!wahaText.trim()) return false;
  if (hasEmptyTitledPart) return true;
  if (!gdcText.trim()) return true;
  const gKey = wordingKey(gdcText);
  const wKey = wordingKey(wahaText);
  if (!gKey || !wKey) return false;
  return wKey.length > gKey.length && wKey.includes(gKey);
}

/** Normalises turn values from 40kdc, game-datacards, and Wahapedia. */
export function normaliseTurn(raw: string | null | undefined): StratagemTurn | null {
  if (!raw) return null;
  const key = raw.toLowerCase().replace(/[\u2018\u2019']/g, '').replace(/\s+/g, ' ').trim();
  if (key === 'your' || key === 'your-turn' || key === 'your turn') return 'your';
  if (
    key === 'opponent' ||
    key === 'opponents' ||
    key === 'opponent-turn' ||
    key === 'opponents turn'
  ) {
    return 'opponent';
  }
  if (
    key === 'either' ||
    key === 'either-turn' ||
    key === 'either players turn' ||
    key === 'either player' ||
    key === 'any'
  ) {
    return 'either';
  }
  return null;
}

/** Normalises phase lists from 40kdc (`string[]`), game-datacards (`string[]`), or Wahapedia (text). */
export function normalisePhases(raw: unknown): StratagemPhase[] | null {
  const found = new Set<StratagemPhase>();
  const addText = (text: string): void => {
    const lower = text.toLowerCase();
    if (lower.includes('any')) {
      for (const phase of PHASE_ORDER) found.add(phase);
      return;
    }
    for (const phase of PHASE_ORDER) {
      if (new RegExp(`\\b${phase}\\b`).test(lower)) found.add(phase);
    }
  };
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === 'string') addText(entry);
    }
  } else if (typeof raw === 'string') {
    addText(raw);
  }
  if (!found.size) return null;
  return PHASE_ORDER.filter((phase) => found.has(phase));
}

export interface SplitWahaStratagem {
  when: string | null;
  target: string | null;
  effect: string | null;
  restrictions: string | null;
}

/** Splits Wahapedia's single HTML stratagem `description` at `WHEN:`, `TARGET:`, `EFFECT:`, `RESTRICTION(S):`. */
export function splitWahaStratagemDescription(description: string): SplitWahaStratagem {
  const out: SplitWahaStratagem = { when: null, target: null, effect: null, restrictions: null };
  if (!description.trim()) return out;
  const heading = /(?:<b>\s*)?(WHEN|TARGET|EFFECT|RESTRICTIONS?):\s*(?:<\/b>)?/gi;
  const matches = Array.from(description.matchAll(heading));
  if (!matches.length) {
    out.effect = description.trim();
    return out;
  }
  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i];
    const label = match[1].toUpperCase();
    const start = (match.index ?? 0) + match[0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? description.length) : description.length;
    const value = description.slice(start, end).trim();
    if (!value) continue;
    if (label === 'WHEN') out.when = out.when ? `${out.when}\n${value}` : value;
    else if (label === 'TARGET') out.target = out.target ? `${out.target}\n${value}` : value;
    else if (label === 'EFFECT') out.effect = out.effect ? `${out.effect}\n${value}` : value;
    else if (label === 'RESTRICTION' || label === 'RESTRICTIONS') {
      out.restrictions = out.restrictions ? `${out.restrictions}\n${value}` : value;
    }
  }
  return out;
}

/** Extracts a string from a JSON field if present and non-empty. */
export function textField(record: JsonObject | null | undefined, key: string): string | null {
  if (!record) return null;
  const value = record[key];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/** Extracts a finite integer/number from a JSON field or numeric string. */
export function numberField(record: JsonObject | null | undefined, key: string): number | null {
  if (!record) return null;
  const value = record[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const m = /^[-+]?\d+$/.exec(value.trim());
    if (m) return Number(m[0]);
  }
  return null;
}

/** Majority vote across speaking sources (at least 2 sharing a value). */
export function voteString(statements: Partial<Record<RulesSource, string>>): {
  value: string | null;
  odd: RulesSource[];
  differs: boolean;
} {
  const order: RulesSource[] = ['kdc', 'gdc', 'wahapedia'];
  const speaking = order.filter((s) => statements[s] !== undefined);
  const distinct = new Set(speaking.map((s) => statements[s]!));
  if (distinct.size <= 1) {
    return {
      value: speaking.length >= 2 ? statements[speaking[0]]! : speaking.length === 1 ? statements[speaking[0]]! : null,
      odd: [],
      differs: false,
    };
  }
  for (const s of speaking) {
    const val = statements[s]!;
    const sharing = speaking.filter((o) => statements[o] === val);
    if (sharing.length >= 2) {
      return {
        value: val,
        odd: speaking.filter((o) => statements[o] !== val),
        differs: true,
      };
    }
  }
  return { value: null, odd: [], differs: true };
}
