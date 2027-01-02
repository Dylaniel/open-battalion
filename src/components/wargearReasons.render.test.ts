import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Unit } from '../types/army';
import { HAS_REAL_DATA, loadRealFactionSync } from '../utils/testRealData';
import { getHeaderReasons } from '../utils/typeReasons';
import {
  applyTypeCountChange,
  applyTypeItemChange,
  applyTypeWargearChange,
  getUnitTypeView,
} from '../utils/unitTypeWargear';
import { createArmyUnit } from '../utils/unitUtils';
import WargearEffectNote from './WargearEffectNote';
import WargearGroupBlock from './WargearGroupBlock';
import WargearItemRow from './WargearItemRow';
import WargearTypeBlock from './WargearTypeBlock';

const real = (faction: string, id: string): Unit =>
  createArmyUnit((loadRealFactionSync(faction) as Unit[]).find((u) => u.id === id) as Unit);

const noop = () => {};

describe('WargearEffectNote (Note 3)', () => {
  it('omits +/- sign when withSign is false and pluralizes counts > 1', () => {
    const html = renderToStaticMarkup(
      React.createElement(WargearEffectNote, {
        id: 'note-1',
        sign: '+',
        withSign: false,
        effects: [{ key: 'model:grenadier', name: 'Grenadier', delta: -2 }],
      })
    );
    expect(html).toContain('>also removes 2 Grenadiers<');
    expect(html).not.toContain('+ also');
    expect(html).not.toContain('− also');
  });

  it('keeps +/- sign by default for counter buttons', () => {
    const html = renderToStaticMarkup(
      React.createElement(WargearEffectNote, {
        id: 'note-2',
        sign: '+',
        effects: [{ key: 'flamer', name: 'Flamer', delta: 1 }],
      })
    );
    expect(html).toContain('>+ also adds 1 Flamer<');
  });
});

describe.runIf(HAS_REAL_DATA)('wargear reason rendering (Notes 1b, 2c, 3, 4b, 5, 6)', () => {
  it('Note 1b & 4b: WargearTypeBlock sets tabIndex={-1} for focus fallback and renders visible reasons', () => {
    const base = real('adeptus-mechanicus', 'sicarian-infiltrators');
    const unit: Unit = {
      ...base,
      composition: {
        'sicarian-infiltrator-power-weapon-stubcarbine': 3,
        'sicarian-infiltrator-taser-goad-flechette-blaster': 0,
        'sicarian-infiltrator-princeps-power-weapon-stub-carbine': 1,
        'sicarian-infiltrator-princeps-taser-goad-flechette-blaster': 1,
      },
    };
    const views = getUnitTypeView(unit);
    const princeps = views.find((v) => v.id === 'sicarian-infiltrator-princeps')!;
    const reasons = getHeaderReasons(unit, views)[princeps.id];
    const html = renderToStaticMarkup(
      React.createElement(WargearTypeBlock, {
        view: princeps,
        label: 'Sicarian Infiltrator Princeps',
        reasons,
        onItemChange: noop,
        onCountChange: noop,
        onGroupChange: noop,
      })
    );
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain('Add another model or remove a weapon first');
    expect(html).not.toContain('class="sr-only">Add another model or remove a weapon first');
  });

  it('Note 3: Death Korps Heavy Weapons Team checkbox hint has no leading +/- and pluralizes', () => {
    const unit = real('astra-militarum', 'death-korps-grenadier-squad-legends');
    const hwt = getUnitTypeView(unit).find((v) => v.id === 'heavy-weapons-team')!;
    const html = renderToStaticMarkup(
      React.createElement(WargearTypeBlock, {
        view: hwt,
        label: 'Heavy Weapons Team',
        reasons: getHeaderReasons(unit, getUnitTypeView(unit))[hwt.id],
        onItemChange: noop,
        onCountChange: noop,
        onGroupChange: noop,
      })
    );
    expect(html).toContain('>also removes 2 Grenadiers<');
  });

  it('Note 4b: WargearItemRow renders visible muted reason text linked by aria-describedby', () => {
    let unit = real('aeldari', 'corsair-skyreavers');
    unit = applyTypeItemChange(unit, 'skyreaver', 'corsair blaster', 'add');
    unit = applyTypeItemChange(unit, 'skyreaver', 'flamer', 'add');
    const fusion = getUnitTypeView(unit)
      .find((v) => v.id === 'skyreaver')!
      .items.find((i) => i.key === 'fusion gun')!;
    const html = renderToStaticMarkup(
      React.createElement(WargearItemRow, {
        item: fusion,
        typeLabel: 'Skyreaver',
        onChange: noop,
      })
    );
    expect(html).toContain('Press &quot;-&quot; on Close Combat Weapon first');
    expect(html).not.toContain('class="sr-only">Press');
    expect(html).toContain('aria-describedby=');
  });

  it('Note 2c & 4b: Crisis Fireknife Shas’vre disabled "-" has title, aria-describedby, and visible reason', () => {
    const unit = real('t-au-empire', 'crisis-fireknife-battlesuits');
    const weapons = getUnitTypeView(unit)
      .find((v) => v.id === 'crisis-fireknife-shasvre')!
      .groups!.find((g) => g.id === 'weapons')!;
    const html = renderToStaticMarkup(
      React.createElement(WargearGroupBlock, {
        group: weapons,
        ownerLabel: "Crisis Fireknife Shas'vre",
        onChange: noop,
      })
    );
    expect(html).toContain('Add 1 Plasma rifle instead');
    expect(html).toContain('Add 1 Missile pod instead');
    expect(html).toContain('title="Add 1 Plasma rifle instead"');
    expect(html).toContain('aria-describedby=');
    expect(html).not.toContain('class="sr-only"');
  });

  it('Note 5: Krieg Command Squad Bolt pistol shows visible Select Laspistol first reason', () => {
    const base = real('astra-militarum', 'krieg-command-squad');
    const unit = applyTypeWargearChange(
      base,
      'veteran-guardsman-w-chainsword',
      'laspistol-plasma-pistol',
      'select'
    );
    const group = getUnitTypeView(unit)
      .find((v) => v.id === 'veteran-guardsman-w-chainsword')!
      .groups!.find((g) => g.id === 'laspistol')!;
    const html = renderToStaticMarkup(
      React.createElement(WargearGroupBlock, {
        group,
        ownerLabel: 'Veteran Guardsman',
        onChange: noop,
      })
    );
    expect(html).toContain('Select Laspistol first');
    expect(html).not.toContain('class="sr-only"');
  });

  it('Note 6: Broadside Shas’vre shows shared cap context and explicit None radio option', () => {
    const raw = (loadRealFactionSync('t-au-empire') as Unit[]).find(
      (u) => u.id === 'broadside-battlesuits'
    ) as Unit;
    let unit = createArmyUnit(raw);
    unit = applyTypeWargearChange(
      unit,
      'broadside-shasvre',
      'support-systems-0-2-weapon-support-system',
      'add'
    );
    unit = applyTypeWargearChange(
      unit,
      'broadside-shasvre',
      'secondary-weapons-twin-plasma-rifle',
      'select'
    );
    const vre = getUnitTypeView(unit).find((v) => v.id === 'broadside-shasvre')!;
    const support = vre.groups!.find((g) => g.id === 'support-systems-0-2')!;
    const secondary = vre.groups!.find((g) => g.id === 'secondary-weapons')!;

    const supportHtml = renderToStaticMarkup(
      React.createElement(WargearGroupBlock, {
        group: support,
        ownerLabel: "Broadside Shas'vre",
        onChange: noop,
      })
    );
    expect(supportHtml).toContain('1 of 2 (2 of 2 shared)');
    expect(supportHtml).toContain('1 slot used by Secondary Weapons');

    const secondaryHtml = renderToStaticMarkup(
      React.createElement(WargearGroupBlock, {
        group: secondary,
        ownerLabel: "Broadside Shas'vre",
        onChange: noop,
      })
    );
    expect(secondaryHtml).toContain('>None<');
    const names = Array.from(secondaryHtml.matchAll(/name="([^"]+)"/g)).map((m) => m[1]);
    expect(names.length).toBe(3); // None + 2 weapon options
    expect(new Set(names).size).toBe(1); // all share the same unique radio group name
  });

  it('Finding 1: hides None radio when required===0 and selected option cannot be removed', () => {
    const cases: Array<[string, string, string, string]> = [
      ['leagues-of-votann', 'einhyr-hearthguard', 'hesyr', 'exchange-melee-weapon-for-hammer'],
      ['space-wolves', 'venerable-dreadnought', 'venerable-dreadnought', 'replace-assault-cannon'],
      ['aeldari', 'ynnari-wyches', 'hekatrix', 'pistol-choice'],
    ];
    for (const [faction, unitId, typeId, groupId] of cases) {
      const unit = real(faction, unitId);
      const group = getUnitTypeView(unit)
        .find((v) => v.id === typeId)!
        .groups!.find((g) => g.id === groupId)!;
      const html = renderToStaticMarkup(
        React.createElement(WargearGroupBlock, {
          group,
          ownerLabel: unit.name,
          onChange: noop,
        })
      );
      expect(html, `${faction}/${unitId}/${groupId}`).not.toContain('>None<');
    }
  });

  it('Finding 4: no dangling aria-describedby on counter + when addReason === removeReason', () => {
    const html = renderToStaticMarkup(
      React.createElement(WargearGroupBlock, {
        group: {
          id: 'unavailable-counter',
          name: 'Unavailable Counter',
          kind: 'counter',
          total: 1,
          limit: 1,
          required: 1,
          unavailable: true,
          options: [
            {
              id: 'opt-a',
              name: 'Option A',
              count: 1,
              canAdd: false,
              canRemove: false,
            },
          ],
        },
        ownerLabel: 'Test Owner',
        onChange: noop,
      })
    );
    const ids = new Set(Array.from(html.matchAll(/\bid="([^"]+)"/g)).map((m) => m[1]));
    const refs = Array.from(html.matchAll(/aria-describedby="([^"]+)"/g)).flatMap((m) =>
      m[1].split(/\s+/)
    );
    expect(refs.length).toBeGreaterThanOrEqual(2);
    for (const ref of refs) {
      expect(ids.has(ref), `dangling aria-describedby="${ref}"`).toBe(true);
    }
  });

  it('QA D2: Deathwatch Veterans (10 vets, 0 sgt) shows Remove another model first while Talonstrike HI stays unavailable', () => {
    const dvBase = real('deathwatch', 'deathwatch-veterans');
    const dv: Unit = {
      ...dvBase,
      composition: {
        ...dvBase.composition,
        'veteran-w-boltgun-and-power-weapon': 10,
        'sgt-w-boltgun-and-power-weapon': 0,
      },
    };
    const dvViews = getUnitTypeView(dv);
    const sgt = dvViews.find((v) => v.id === 'sgt')!;
    const dvHtml = renderToStaticMarkup(
      React.createElement(WargearTypeBlock, {
        view: sgt,
        label: 'Watch Sergeant',
        reasons: getHeaderReasons(dv, dvViews)[sgt.id],
        onItemChange: noop,
        onCountChange: noop,
        onGroupChange: noop,
      })
    );
    expect(dvHtml).toContain('Remove another model first');
    expect(dvHtml).not.toContain('Not available with the current choices.');

    let ts = real('deathwatch', 'talonstrike-kill-team');
    for (let i = 0; i < 20; i += 1) {
      const inc = getUnitTypeView(ts).find((v) => v.id === 'intercessor' && v.canIncrease);
      if (!inc) break;
      ts = applyTypeCountChange(ts, inc.id, 1);
    }
    const tsViews = getUnitTypeView(ts);
    const heavyIntercessor = tsViews.find((v) => v.id === 'heavy-intercessor')!;
    const tsHtml = renderToStaticMarkup(
      React.createElement(WargearTypeBlock, {
        view: heavyIntercessor,
        label: 'Heavy Intercessor',
        reasons: getHeaderReasons(ts, tsViews)[heavyIntercessor.id],
        onItemChange: noop,
        onCountChange: noop,
        onGroupChange: noop,
      })
    );
    expect(tsHtml).toContain('Not available with the current choices.');
  });
});
