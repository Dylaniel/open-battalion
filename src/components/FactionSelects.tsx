'use client';

import { useId } from 'react';
import {
  FactionFormValue,
  changeFaction,
  changeSubFaction,
  getDetachmentMetaList,
  getDetachmentOptions,
  getSubFactions,
} from '../utils/subFactions';
import { getEdition } from '../editions/registry';
import { ArmyEdition, BattleSize } from '../types/army';
import DetachmentPicker from './DetachmentPicker';
import FormSelect from './FormSelect';
import { FORM_LABEL_CLASS } from './formStyles';

interface FactionSelectsProps {
  /** Whose factions, chapters and detachments are offered. */
  edition: ArmyEdition;
  value: FactionFormValue;
  onChange: (next: FactionFormValue) => void;
  /** 11th-edition battle size preset for DP budget checks. */
  battleSize?: BattleSize;
  /** 11th-edition parsed points limit for DP budget checks. */
  points?: number;
}

/** Faction, then sub-faction (only if the faction has any), then detachment(s). */
export default function FactionSelects({
  edition,
  value,
  onChange,
  battleSize,
  points = 2000,
}: FactionSelectsProps) {
  const idPrefix = useId();
  const isEleventh = edition === '11th';
  const subFactions: string[] = getSubFactions(value.faction, edition);
  const detachments: string[] = getDetachmentOptions(value.faction, value.subFaction, edition);
  // Keep a detachment saved before this list existed selectable instead of silently blanking it.
  const showCurrent = value.detachment !== '' && !detachments.includes(value.detachment);
  const selectedDetachments: string[] =
    value.detachments ?? (value.detachment !== '' ? [value.detachment] : []);

  return (
    <>
      <div className="flex items-center mb-2">
        <label className={FORM_LABEL_CLASS} htmlFor={`${idPrefix}-faction`}>
          Faction
        </label>
        <FormSelect
          id={`${idPrefix}-faction`}
          name="faction"
          value={value.faction}
          onChange={(e) => onChange(changeFaction(e.target.value, isEleventh))}
          required
        >
          <option value="" disabled>
            Select a Faction...
          </option>
          {getEdition(edition).factions.map((faction) => (
            <option key={faction} value={faction}>
              {faction}
            </option>
          ))}
        </FormSelect>
      </div>
      {subFactions.length > 0 && (
        <div className="flex items-center mb-2">
          <label className={FORM_LABEL_CLASS} htmlFor={`${idPrefix}-subFaction`}>
            Sub-faction
          </label>
          <FormSelect
            id={`${idPrefix}-subFaction`}
            name="subFaction"
            value={value.subFaction ?? ''}
            onChange={(e) => onChange(changeSubFaction(value, e.target.value, edition))}
          >
            <option value="">None</option>
            {subFactions.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </FormSelect>
        </div>
      )}
      {isEleventh ? (
        <DetachmentPicker
          faction={value.faction}
          selected={selectedDetachments}
          options={detachments}
          metaList={getDetachmentMetaList(value.faction, value.subFaction, edition)}
          battleSize={battleSize}
          points={points}
          onChange={(next) =>
            onChange({
              ...value,
              detachment: next[0] ?? '',
              detachments: next,
            })
          }
        />
      ) : (
        <div className="flex items-center mb-2">
          <label className={FORM_LABEL_CLASS} htmlFor={`${idPrefix}-detachment`}>
            Detachment
          </label>
          <FormSelect
            id={`${idPrefix}-detachment`}
            name="detachment"
            value={value.detachment}
            onChange={(e) => onChange({ ...value, detachment: e.target.value })}
            required
            disabled={!value.faction}
          >
            <option value="" disabled>
              Select a Detachment...
            </option>
            {showCurrent && <option value={value.detachment}>{value.detachment}</option>}
            {detachments.map((det) => (
              <option key={det} value={det}>
                {det}
              </option>
            ))}
          </FormSelect>
        </div>
      )}
    </>
  );
}
