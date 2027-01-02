// Builds detachment and Core stratagems (FORMAT.md Q10 wording priority, Q11 no category). Pure.

import type { CsvRow } from '../csv';
import type { JsonObject } from '../json';
import type { KdcRulesStratagem } from '../kdc';
import { compareText, sorted } from '../text';
import { idMaker } from '../unit/ids';
import { cleanName, slugify, wordingKey } from '../unit/notation';
import {
  normalisePhases,
  normaliseTurn,
  numberField,
  ruleMatchKey,
  splitWahaStratagemDescription,
  textField,
  voteString,
} from './match';
import type { RuleNameAliases } from './match';
import type {
  RulesReportItem,
  RulesScope,
  RulesSource,
  RulesSourceRefs,
  Stratagem,
  StratagemPhase,
  StratagemTurn,
} from './types';

/** Q10: the 9 stratagems where Wahapedia wording takes priority over game-datacards. */
export const Q10_WAHA_PRIORITY = new Set<string>(
  [
    'Unstoppable Rampage',
    'Predatory Pursuit',
    'Pounce on the Prey',
    'Aggressive Impulse',
    'Full-Throttle Assault',
    'Ceaseless Onslaught',
    'Carry Forth the Faithful',
    'Persistent Pests',
    'Drawn to the Slaughter',
  ].map(ruleMatchKey)
);

/** The 3 detachments confirmed to have zero stratagems in every source. */
export const ZERO_STRATAGEM_DETACHMENTS = new Set<string>(
  ['Sanctified Orators', 'Brute Bosses', 'Wurrband'].map(ruleMatchKey)
);

export interface StratagemBuildInput {
  scope: RulesScope;
  faction: string;
  /** Detachment official id, or `"core"` for Core Stratagems. */
  ownerOfficialId: string;
  ownerName: string;
  pathPrefix: string;
  kdc: KdcRulesStratagem[];
  gdc: { file: string; record: JsonObject }[];
  waha: CsvRow[];
  aliases: RuleNameAliases;
}

export interface StratagemBuildResult {
  stratagems: Stratagem[];
  items: RulesReportItem[];
}

interface MatchedStratagemGroup {
  key: string;
  kdc?: KdcRulesStratagem;
  gdc?: { file: string; record: JsonObject };
  waha?: CsvRow;
}

function groupStratagems(input: StratagemBuildInput): MatchedStratagemGroup[] {
  const groups = new Map<string, MatchedStratagemGroup>();
  const ensure = (key: string): MatchedStratagemGroup => {
    const existing = groups.get(key) ?? { key };
    groups.set(key, existing);
    return existing;
  };
  for (const row of input.kdc) {
    const g = ensure(ruleMatchKey(row.name));
    if (!g.kdc) g.kdc = row;
  }
  for (const row of input.gdc) {
    const name = textField(row.record, 'name');
    if (!name) continue;
    const g = ensure(ruleMatchKey(name));
    if (!g.gdc) g.gdc = row;
  }
  for (const row of input.waha) {
    if (!row.name.trim()) continue;
    const g = ensure(ruleMatchKey(row.name));
    if (!g.waha) g.waha = row;
  }
  return sorted(groups.keys()).map((key) => groups.get(key)!);
}

export function buildStratagems(input: StratagemBuildInput): StratagemBuildResult {
  const items: RulesReportItem[] = [];
  const groups = groupStratagems(input);

  if (
    groups.length === 0 &&
    input.scope === 'stratagem' &&
    ZERO_STRATAGEM_DETACHMENTS.has(ruleMatchKey(input.ownerName))
  ) {
    items.push({
      scope: 'detachment',
      faction: input.faction,
      unit: input.ownerOfficialId,
      unitName: cleanName(input.ownerName),
      category: 'note',
      kind: 'no-stratagems',
      path: `${input.pathPrefix}`,
      detail: `${cleanName(input.ownerName)} has no stratagems in any source`,
    });
    return { stratagems: [], items };
  }

  const nextId = idMaker();
  const built: Stratagem[] = [];

  for (const group of groups) {
    const gdcName = textField(group.gdc?.record, 'name');
    const wahaName = group.waha?.name ? cleanName(group.waha.name) : null;
    const kdcName = group.kdc?.name ? cleanName(group.kdc.name) : null;
    const name = (gdcName ? cleanName(gdcName) : null) ?? wahaName ?? kdcName ?? group.key;
    const id = nextId(slugify(name));
    const path = `${input.pathPrefix}[${id}]`;
    const unit = input.scope === 'core' ? id : input.ownerOfficialId;
    const unitName = input.scope === 'core' ? name : cleanName(input.ownerName);

    const sourceRefs: RulesSourceRefs = {
      kdc: group.kdc ? `${group.kdc.folder}/${group.kdc.id}` : null,
      gdc: group.gdc ? `${group.gdc.file}:${textField(group.gdc.record, 'id') ?? ''}` : null,
      wahapedia: group.waha ? group.waha.id : null,
    };

    // Presence disagreement if only a subset of available owner sources carry the stratagem.
    const available: Partial<Record<RulesSource, string>> = {};
    if (group.kdc) available.kdc = group.kdc.name;
    if (group.gdc) available.gdc = gdcName ?? name;
    if (group.waha) available.wahapedia = group.waha.name;
    const presentCount = Object.keys(available).length;
    if (presentCount > 0 && presentCount < 3) {
      const hasKdcOwner = input.kdc.length > 0;
      const hasGdcOwner = input.gdc.length > 0;
      const hasWahaOwner = input.waha.length > 0;
      const values: Partial<Record<RulesSource, string>> = {};
      if (hasKdcOwner) values.kdc = group.kdc ? group.kdc.name : '(no row)';
      if (hasGdcOwner) values.gdc = group.gdc ? (gdcName ?? name) : '(no row)';
      if (hasWahaOwner) values.wahapedia = group.waha ? group.waha.name : '(no row)';
      if (Object.values(values).some((v) => v === '(no row)')) {
        items.push({
          scope: input.scope,
          faction: input.faction,
          unit,
          unitName,
          category: 'disagreement',
          kind: 'rules-presence',
          path,
          values,
          result: name,
        });
      }
    }

    // CP cost vote.
    const costStatements: Partial<Record<RulesSource, string>> = {};
    if (group.kdc?.cpCost !== null && group.kdc?.cpCost !== undefined) {
      costStatements.kdc = String(group.kdc.cpCost);
    }
    const gdcCost = numberField(group.gdc?.record, 'cost');
    if (gdcCost !== null) costStatements.gdc = String(gdcCost);
    const wahaCost = group.waha?.cp_cost && /^\d+$/.test(group.waha.cp_cost.trim()) ? Number(group.waha.cp_cost.trim()) : null;
    if (wahaCost !== null) costStatements.wahapedia = String(wahaCost);
    const costVote = voteString(costStatements);
    const cpCost = costVote.value !== null ? Number(costVote.value) : null;
    if (costVote.differs) {
      items.push({
        scope: input.scope,
        faction: input.faction,
        unit,
        unitName,
        category: 'disagreement',
        kind: 'stratagem-cost',
        path: `${path}.cpCost`,
        values: costStatements,
        odd: costVote.odd,
        result: costVote.value,
      });
    }
    if (cpCost === null) {
      items.push({
        scope: input.scope,
        faction: input.faction,
        unit,
        unitName,
        category: 'gap',
        kind: 'stratagem-unknown',
        path: `${path}.cpCost`,
        detail: `could not settle cpCost for "${name}"`,
      });
    }

    // Turn vote.
    const turnStatements: Partial<Record<RulesSource, string>> = {};
    const kdcTurn = normaliseTurn(group.kdc?.playerTurn);
    if (kdcTurn) turnStatements.kdc = kdcTurn;
    const gdcTurn = normaliseTurn(textField(group.gdc?.record, 'turn'));
    if (gdcTurn) turnStatements.gdc = gdcTurn;
    const wahaTurn = normaliseTurn(group.waha?.turn);
    if (wahaTurn) turnStatements.wahapedia = wahaTurn;
    const turnVote = voteString(turnStatements);
    const turn = turnVote.value as StratagemTurn | null;
    if (turnVote.differs) {
      items.push({
        scope: input.scope,
        faction: input.faction,
        unit,
        unitName,
        category: 'disagreement',
        kind: 'stratagem-turn',
        path: `${path}.turn`,
        values: turnStatements,
        odd: turnVote.odd,
        result: turnVote.value,
      });
    }
    if (turn === null) {
      items.push({
        scope: input.scope,
        faction: input.faction,
        unit,
        unitName,
        category: 'gap',
        kind: 'stratagem-unknown',
        path: `${path}.turn`,
        detail: `could not settle turn for "${name}"`,
      });
    }

    // Phases vote (ordered subset of PHASE_ORDER).
    const phaseStatements: Partial<Record<RulesSource, string>> = {};
    const kdcPhases = group.kdc ? normalisePhases(group.kdc.phases) : null;
    if (kdcPhases) phaseStatements.kdc = kdcPhases.join(',');
    const gdcPhases = group.gdc ? normalisePhases(group.gdc.record.phase) : null;
    if (gdcPhases) phaseStatements.gdc = gdcPhases.join(',');
    const wahaPhases = group.waha ? normalisePhases(group.waha.phase) : null;
    if (wahaPhases) phaseStatements.wahapedia = wahaPhases.join(',');
    const phaseVote = voteString(phaseStatements);
    const phases: StratagemPhase[] | null =
      phaseVote.value !== null
        ? (phaseVote.value.split(',') as StratagemPhase[])
        : null;
    if (phaseVote.differs) {
      items.push({
        scope: input.scope,
        faction: input.faction,
        unit,
        unitName,
        category: 'disagreement',
        kind: 'stratagem-phase',
        path: `${path}.phases`,
        values: phaseStatements,
        odd: phaseVote.odd,
        result: phaseVote.value,
      });
    }
    if (phases === null) {
      items.push({
        scope: input.scope,
        faction: input.faction,
        unit,
        unitName,
        category: 'gap',
        kind: 'stratagem-unknown',
        path: `${path}.phases`,
        detail: `could not settle phases for "${name}"`,
      });
    }

    // Text fields: Q10 wording priority.
    const gdcWhen = textField(group.gdc?.record, 'when');
    const gdcTarget = textField(group.gdc?.record, 'target');
    const gdcEffect = textField(group.gdc?.record, 'effect');
    const gdcRestrictions = textField(group.gdc?.record, 'restrictions');
    const gdcSecondaryEffect = textField(group.gdc?.record, 'secondary_effect');
    const gdcSecondaryEffectCost = numberField(group.gdc?.record, 'secondary_effect_cost');

    const wahaSplit = group.waha
      ? splitWahaStratagemDescription(group.waha.description ?? '')
      : { when: null, target: null, effect: null, restrictions: null };
    const hasWahaText = Boolean(wahaSplit.when || wahaSplit.target || wahaSplit.effect);
    const hasGdcText = Boolean(gdcWhen || gdcTarget || gdcEffect);

    const preferWaha = Q10_WAHA_PRIORITY.has(ruleMatchKey(name)) && hasWahaText;
    let textSource: Stratagem['textSource'] = null;
    let when: string | null = null;
    let target: string | null = null;
    let effect: string | null = null;
    let restrictions: string | null = null;
    let secondaryEffect: string | undefined;
    let secondaryEffectCost: number | undefined;

    if (preferWaha || (!hasGdcText && hasWahaText)) {
      textSource = 'wahapedia';
      when = wahaSplit.when;
      target = wahaSplit.target;
      effect = wahaSplit.effect;
      restrictions = wahaSplit.restrictions;
    } else if (hasGdcText) {
      textSource = 'gdc';
      when = gdcWhen;
      target = gdcTarget;
      effect = gdcEffect;
      restrictions = gdcRestrictions;
      if (gdcSecondaryEffect) secondaryEffect = gdcSecondaryEffect;
      if (gdcSecondaryEffectCost !== null) secondaryEffectCost = gdcSecondaryEffectCost;
    }

    if (textSource === null) {
      items.push({
        scope: input.scope,
        faction: input.faction,
        unit,
        unitName,
        category: 'gap',
        kind: 'no-rules-text',
        path,
        detail: `no source provides rules text for stratagem "${name}"`,
      });
    }

    // Wording disagreement checks when both text sources provide wording.
    if (hasGdcText && hasWahaText) {
      const compareField = (field: 'when' | 'target' | 'restrictions', gVal: string | null, wVal: string | null): void => {
        if (!gVal && !wVal) return;
        if (wordingKey(gVal ?? '') !== wordingKey(wVal ?? '')) {
          items.push({
            scope: input.scope,
            faction: input.faction,
            unit,
            unitName,
            category: 'disagreement',
            kind: 'rules-wording',
            path: `${path}.${field}`,
            values: { gdc: gVal ?? '(no row)', wahapedia: wVal ?? '(no row)' },
            result: textSource === 'wahapedia' ? wVal : gVal,
          });
        }
      };
      compareField('when', gdcWhen, wahaSplit.when);
      compareField('target', gdcTarget, wahaSplit.target);
      compareField('restrictions', gdcRestrictions, wahaSplit.restrictions);

      const gCombined = [gdcEffect, gdcSecondaryEffect].filter(Boolean).join('\n');
      if (wordingKey(gCombined) !== wordingKey(wahaSplit.effect ?? '')) {
        items.push({
          scope: input.scope,
          faction: input.faction,
          unit,
          unitName,
          category: 'disagreement',
          kind: 'rules-wording',
          path: `${path}.effect`,
          values: { gdc: gCombined || '(no row)', wahapedia: wahaSplit.effect ?? '(no row)' },
          result: textSource === 'wahapedia' ? wahaSplit.effect : gdcEffect,
        });
      }
    }

    // Q11: NO `category` field, NO `stratagem-category` findings.
    built.push({
      id,
      name,
      cpCost,
      turn,
      phases,
      when,
      target,
      effect,
      ...(restrictions ? { restrictions } : {}),
      ...(secondaryEffect !== undefined ? { secondaryEffect } : {}),
      ...(secondaryEffectCost !== undefined ? { secondaryEffectCost } : {}),
      textSource,
      sourceRefs,
    });
  }

  built.sort((a, b) => compareText(a.id, b.id));
  return { stratagems: built, items };
}
