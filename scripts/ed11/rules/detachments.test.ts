import { describe, expect, it } from 'vitest';
import type { GwDetachment, GwPage } from '../gwPage';
import { resolveDetachments } from './detachments';
import { buildEnhancements } from './enhancements';
import { RuleNameAliases } from './match';

const det = (id: string, name: string, dp: number, price: number): GwDetachment => ({
  id,
  name,
  detachmentPoints: dp,
  forceDispositions: ['DISRUPTION'],
  uniqueTags: ['TEST'],
  notices: [],
  enhancements: [{ id: 'e1', name: 'Lamp', points: price, change: null, price: `${price} pts` }],
});

const page = (slug: string, detachments: GwDetachment[]): GwPage => ({
  page: slug,
  units: [],
  detachments,
  problems: [],
});

describe('resolveDetachments', () => {
  it('assigns ownership to space-marines and lists shared detachments on chapters', () => {
    const res = resolveDetachments([
      page('space-marines', [det('d1', 'Shared Force', 2, 15)]),
      page('dark-angels', [det('d1', 'Shared Force', 2, 15)]),
    ]);
    expect(res.owned).toHaveLength(1);
    expect(res.owned[0].faction).toBe('space-marines');
    expect(res.sharedByFaction.get('dark-angels')).toEqual([
      { officialId: 'd1', id: 'shared-force', faction: 'space-marines' },
    ]);
  });

  it('fails the run if a chapter prints a different DP or enhancement price', () => {
    expect(() =>
      resolveDetachments([
        page('space-marines', [det('d1', 'Shared Force', 2, 15)]),
        page('blood-angels', [det('d1', 'Shared Force', 2, 20)]),
      ])
    ).toThrow(/disagrees with space-marines\.html/);
  });
});

describe('buildEnhancements', () => {
  it('uses official points over prose and emits record-not-used when kdc id has unmatched name', () => {
    const kdcEnh = {
      folder: 'necrons',
      id: 'k-enh',
      name: 'Totally Different',
      detachmentId: 'kd1',
      officialIds: ['enh-sm'],
      cost: 45,
      upgradeTag: false,
      maxTargets: 1,
      record: {},
    };
    const res = buildEnhancements(
      [{ id: 'enh-sm', name: 'Singularity Matrix', points: 45, change: null, price: '45 pts' }],
      {
        faction: 'necrons',
        detachmentOfficialId: 'det-1',
        detachmentName: 'Matrix Det',
        eligibleFactions: ['necrons'],
        eligibleUnits: [],
        allOfficialUnits: [],
        unitSlugs: new Map(),
        match: {
          units: [],
          unmatchedRecords: { kdc: [], gdc: [], wahapedia: [] },
          aliasesUsed: [],
          unusedAliases: [],
          notes: [],
        },
        kdcUnitsByRef: new Map(),
        wahaUnitsById: new Map(),
        kdcEnhancementsByOfficialId: new Map([['enh-sm', [kdcEnh]]]),
        kdcDetachmentId: 'kd1',
        kdcWeaponsInFaction: [],
        gdcDetachmentEnhancements: [
          {
            file: 'necrons',
            record: {
              id: 'g-enh',
              name: 'Singularity Matrix',
              cost: '45',
              description: 'Costs +55 points in prose.',
            },
          },
        ],
        wahaDetachmentEnhancements: [],
        wahaDatasheetEnhancements: new Map(),
        wahaEnhancementWargear: new Map(),
        aliases: new RuleNameAliases([]),
      }
    );
    expect(res.enhancements[0].points).toBe(45);
    expect(res.enhancements[0].sourceRefs.kdc).toBeNull();
    expect(res.items.some((i) => i.kind === 'record-not-used')).toBe(true);
    expect(res.items.some((i) => i.kind === 'no-eligible-units')).toBe(true);
  });
});
