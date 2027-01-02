import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  checkPush,
  checkStaged,
  checkTracked,
  classify,
  formatBlocked,
} from './check-no-game-data.mjs';

const UNIT_JSON = '[{"id":"x","pointTiers":[]}]';
const ZERO = '0'.repeat(40);
const SCRIPT = fileURLToPath(new URL('./check-no-game-data.mjs', import.meta.url));

const makeCleanPublicUnit = () => ({
  id: 'test-squad',
  name: 'Test Squad',
  faction: 'Space Marines',
  role: 'TROOPS',
  basePoints: 100,
  stats: {
    movement: 6,
    toughness: 4,
    save: '3+',
    wounds: 2,
    leadership: '6+',
    objectiveControl: 1,
    invulnerableSave: '5+',
  },
  options: [],
  weapons: [
    {
      id: 'bolt-rifle',
      name: 'Bolt rifle',
      type: 'Assault',
      range: 24,
      attacks: 2,
      ballisticSkill: 3,
      strength: 4,
      armourPenetration: -1,
      damage: 1,
      abilities: ['Heavy'],
    },
  ],
  abilities: ['Oath of Moment', { name: 'Combat Squads', phase: ['Command'] }],
  detachmentBonuses: [{ validationKeys: ['gladius'], name: 'Tactical Doctrine', phase: [] }],
  modelGroups: {
    trooper: {
      id: 'trooper',
      name: 'Intercessor',
      category: 'follower',
      stats: {
        movement: 6,
        toughness: 4,
        save: '3+',
        wounds: 2,
        leadership: '6+',
        objectiveControl: 1,
      },
      minQuantity: 5,
      maxQuantity: 10,
      equippedWargear: ['bolt-rifle'],
      availableOptions: [
        {
          id: 'opt-grenade',
          name: 'Astartes grenade launcher',
          description: 'Special Weapon: Astartes grenade launcher',
          groupId: 'special',
          effect: {
            abilities: [{ name: 'Frag', phase: ['Shooting'] }],
          },
        },
      ],
    },
  },
  pointTiers: [{ composition: { trooper: 5 }, points: 100 }],
});

const makeCleanOverlays = () => ({
  'Blood Angels': {
    baseFaction: 'Space Marines',
    excludedBaseUnitIds: ['tactical-squad'],
  },
});

const canonical = (value: unknown): string => JSON.stringify(value, null, 2) + '\n';

describe('classify', () => {
  const blocked = (file: string, content = '{}'): boolean => classify(file, () => content) !== null;

  it.each([
    'src/data/factions/orks.json',
    'src/data/factions-v2/orks.json',
    'src/data/factions-v3/notes.md',
    'src/data/factions-v3',
    'src/data/factions-v4/orks.json',
    'src/data/factions-old/orks.txt',
    'src\\data\\factions-v3\\orks.json',
    'raw-data/readme.txt',
    'raw-data/x.cat',
    'official_sources/core.pdf',
    'official_sources/notes.json',
    '10th/anything.txt',
    '11th/anything.txt',
    '11th/factions/orks.json',
    'faction-packs/pack.txt',
    'src/data/chapterOverlays.json',
    'src/data/stat-corrections.json',
    'somewhere/Orks.cat',
    'Warhammer 40,000.GST',
  ])('blocks %s by path', (file) => {
    expect(blocked(file)).toBe(true);
  });

  it.each([
    'docs/10th/notes.txt',
    'docs/raw-data/a.json',
    'backup/10th/a.txt',
    'tmp/11TH/a.json',
    'a\\b\\11th\\c.txt',
    'old/factions-v3/a.json',
    'x/Factions-V4/a.json',
    'x/factions-v-old/a.json',
    // A link is committed as a file.
    'old/factions-v3',
    'x/Faction-Packs/a.pdf',
    'x/Raw-Data',
    // Beside the three exempt files, and copies of them elsewhere.
    'src/data/editions/10th/other.ts',
    'src/data/editions/10th/reference.ts.bak',
    'src/data/editions/10th/reference.tsx',
    'src/data/editions/11th/reference.json',
    'src/data/editions/11th/sub/reference.ts',
    'copy/src/data/editions/10th/reference.ts',
    'SRC/data/editions/11th/reference.ts',
    'src/data/fallback/factions-v3/orks.json',
    'src/data/fallback/factions-v3/space-marines.json',
    'src/data/fallback/factions-v3/space-marines.json.bak',
  ])('blocks %s by its folder', (file) => {
    expect(blocked(file)).toBe(true);
  });

  it.each([
    'src/data/editions/10th/reference.ts',
    'src/data/editions/11th/reference.ts',
    'src\\data\\editions\\11th\\reference.ts',
    'docs/10thing/notes.txt',
    'docs/raw-data-notes.md',
    'src/data/editions/10th.ts',
    'docs/11th-edition.md',
    'x/faction-packs.md',
    // Files whose names start like a blocked folder's.
    'src/components/factions-view.tsx',
    'scripts/factions-version.mjs',
    'src/utils/factions-values.ts',
    'src/utils/factions-validation.test.ts',
    'docs/factions-v3.md',
    'docs/10th.md',
    'docs/11th-notes.md',
    'docs/raw-data.md',
    'src/data/detachments.ts',
    'src/data/factions.ts',
  ])('allows %s', (file) => {
    expect(blocked(file)).toBe(false);
  });

  // Made-up values: only the keys are those of the 11th edition files.
  const SOURCES: [string, unknown][] = [
    ['game-datacards', { id: 'a', compatibleDataVersion: 1, datasheets: [] }],
    ['40kdc-data records', [{ id: 'a', game_version: {} }]],
    ['40kdc-data BattleScribe JSON', { catalogue: { battleScribeVersion: 2 } }],
    ['40kdc-data external refs', { schema_version: 1, entity_types: {}, fan_out: [] }],
    ['40kdc-data audit', { categories: {}, data_version: 1, modes: {} }],
    ['40kdc-data share registry', { version: 1, kinds: {}, aliases: {}, tombstones: [] }],
    ['40kdc-data game versions', [{ dataslate: 'a', effective_date: 'b' }]],
    ['40kdc-data schema', { $id: 'https://40kdc.dev/schemas/core/a.schema.json' }],
    [
      'the gaps report',
      { counts: {}, units: {}, items: [{ unitName: 'a', category: 'b', kind: 'c', path: 'd' }] },
    ],
  ];

  it.each(SOURCES)('blocks %s by its keys, whatever it is called', (_name, value) => {
    const text = JSON.stringify(value);
    for (const file of ['a.json', 'docs/b.JSON', 'b.txt', 'b.json.bak', 'b', 'src/data/units.json'])
      expect(blocked(file, text)).toBe(true);
    expect(blocked('src/data/fallback/factions-v3/space-marines.json', text)).toBe(true);
    expect(blocked('src/data/editions/10th/reference.ts', text)).toBe(true);
    expect(blocked('b.txt', `\n  ${text}\n`)).toBe(true);
    // Text around the JSON, so that another file only quotes it.
    expect(blocked('b.md', `An example:\n${text}`)).toBe(false);
    expect(blocked('src/utils/x.test.ts', `const a = ${text};`)).toBe(false);
  });

  it.each<[string, unknown]>([
    ['a package file', { name: 'a', version: '1', dependencies: {}, engines: {} }],
    ['a tsconfig', { compilerOptions: { paths: {} }, include: [] }],
    ['a data version alone', { data_version: 1, modes: {} }],
    ['tombstones alone', { tombstones: [] }],
    ['a date of effect alone', [{ effective_date: 'a' }]],
    ['part of a report row', [{ unitName: 'a', kind: 'c', path: 'd' }]],
    [
      'report keys in separate objects',
      [
        { unitName: 'a', category: 'b' },
        { kind: 'c', path: 'd' },
      ],
    ],
    ['another schema', { $id: 'https://example.com/a.schema.json' }],
    ['a list of versions', { versions: [{ version: 1, url: 'a' }] }],
    ['the key as a value', { key: 'game_version' }],
  ])('allows %s', (_name, value) => {
    expect(blocked('a.json', JSON.stringify(value))).toBe(false);
  });

  it('searches source keys in JSON that does not parse, in .json files only', () => {
    expect(blocked('a.json', '// note\n{"game_version": }')).toBe(true);
    expect(blocked('a.json', '{"compatibleDataVersion": 1,,}')).toBe(true);
    expect(blocked('a.jsonc', '// note\n{"game_version": }')).toBe(false);
    expect(blocked('a.json', '// note\n{"gameVersion": }')).toBe(false);
  });

  it('decides other JSON by its keys, at any depth', () => {
    expect(blocked('a/b.json', UNIT_JSON)).toBe(true);
    expect(blocked('a\\b.json', '{"u":{"modelGroups":[]}}')).toBe(true);
    // Fallback is no longer exempt from the folder rule; reference.ts is exempt from folder, not keys.
    expect(blocked('src/data/fallback/factions-v3/space-marines.json', '[{"id":"x"}]')).toBe(true);
    expect(blocked('src/data/editions/10th/reference.ts', UNIT_JSON)).toBe(true);
    expect(blocked('package.json', '{"name":"pointTiers"}')).toBe(false);
    expect(blocked('src/data/units.json', UNIT_JSON)).toBe(false);
    // Code that only holds such a value is not a copy of the data.
    expect(blocked('src/utils/x.test.ts', `const a = ${UNIT_JSON};`)).toBe(false);
  });

  // Made-up values: only the keys are those of the data files.
  const DATA: [string, unknown][] = [
    ['unit data', [{ id: 'a', pointTiers: [], modelGroups: [] }]],
    ['first-format unit data', [{ id: 'a', basePoints: 1, stats: {}, weapons: [] }]],
    [
      'stat corrections',
      [{ profileId: 'a', characteristic: 'S', bsdata: null, value: '1', source: 'b' }],
    ],
    [
      'chapter overlays',
      {
        A: { baseFaction: 'B', excludedBaseUnitIds: [] },
        C: { baseFaction: 'B', excludedBaseUnitIds: ['d'] },
      },
    ],
    ['11th edition faction data', { formatVersion: 1, faction: 'a', name: 'A', units: {} }],
  ];

  it.each(DATA)('blocks %s by its keys, whatever it is called', (_name, value) => {
    const text = JSON.stringify(value, null, 2);
    for (const file of ['a.json', 'a.json.bak', 'a.backup.json', 'a.json.orig', 'a.txt', 'a'])
      expect(blocked(`copies/${file}`, text)).toBe(true);
    expect(blocked('src/data/stat-corrections.json.bak', text)).toBe(true);
    expect(blocked('copies/a.md', `An example:\n${text}`)).toBe(false);
  });

  it('blocks a copy written as JSON Lines, a document to a line', () => {
    const lines = '{"id":"a"}\n{"id":"b","pointTiers":[]}\n';
    expect(blocked('copies/a.ndjson', lines)).toBe(true);
    expect(blocked('copies/a.json', lines)).toBe(true);
    expect(blocked('copies/a.ndjson', '{"id":"a"}\n{"id":"b"}\n')).toBe(false);
    // One line that isn't a document makes it something else.
    expect(blocked('copies/a.log', `${lines}done\n`)).toBe(false);
  });

  it.each<[string, unknown]>([
    ['chapters that list no units', { A: { baseFaction: 'B', excludedBaseUnitIds: [] } }],
    ['points and stats without weapons', [{ basePoints: 1, stats: {} }]],
    ['a correction without its BSData value', [{ profileId: 'a', characteristic: 'S', value: 1 }]],
    ['a versioned file without units', { formatVersion: 1, faction: 'a' }],
  ])('allows %s', (_name, value) => {
    expect(blocked('copies/a.json', JSON.stringify(value))).toBe(false);
  });

  it('lets the unit schema name the data keys, at its own path only', () => {
    const schema = '{"definitions":{"unit":{"properties":{"modelGroups":{},"pointTiers":{}}}}}';
    expect(blocked('src/data/unit.schema.json', schema)).toBe(false);
    expect(blocked('src\\data\\unit.schema.json', schema)).toBe(false);
    expect(blocked('src/data/other.schema.json', schema)).toBe(true);
    expect(blocked('unit.schema.json', schema)).toBe(true);
    expect(blocked('src/data/fallback/unit.schema.json', schema)).toBe(true);
    expect(blocked('src/data/unit-copy.json', UNIT_JSON)).toBe(true);
    expect(blocked('src/data/factions-v3/unit.schema.json', schema)).toBe(true);
  });

  it('searches the text of JSON that does not parse', () => {
    expect(blocked('a.json', '// note\n{"modelGroups": [}')).toBe(true);
    expect(blocked('a.json', '// note\n{"name": }')).toBe(false);
  });

  describe('public prose-free data', () => {
    const publicFaction = 'src/data/public/factions-v3/space-marines.json';
    const publicOverlays = 'src/data/public/chapterOverlays.json';

    it('allows clean canonical public faction and overlay files', () => {
      const factionBytes = Buffer.from(canonical([makeCleanPublicUnit()]), 'utf8');
      const overlayBytes = Buffer.from(canonical(makeCleanOverlays()), 'utf8');

      expect(
        classify(
          publicFaction,
          () => '',
          () => factionBytes
        )
      ).toBeNull();
      expect(
        classify(
          publicOverlays,
          () => '',
          () => overlayBytes
        )
      ).toBeNull();
      // Backslash or ./ prefix still resolves to the public path.
      expect(
        classify(
          '.\\src\\data\\public\\factions-v3\\space-marines.json',
          () => '',
          () => factionBytes
        )
      ).toBeNull();
    });

    it('blocks the same clean JSON under wrong public or private paths', () => {
      const factionText = canonical([makeCleanPublicUnit()]);
      const overlayText = canonical(makeCleanOverlays());

      for (const badPath of [
        'src/data/public/x.json',
        'src/data/public/factions-v3/Space-Marines.json',
        'src/data/public/factions-v3/a/b.json',
        'SRC/data/public/factions-v3/space-marines.json',
        'src/data/factions-v3/a.json',
      ]) {
        expect(classify(badPath, () => factionText)).not.toBeNull();
      }
      expect(classify('src/data/chapterOverlays.json', () => overlayText)).not.toBeNull();
      expect(classify('src/data/public/x.json', () => '{}')).toBe(
        'is not a file the public export writes'
      );
    });

    it('blocks public faction JSON containing prose in any form', () => {
      const checkDirty = (mutate: (u: ReturnType<typeof makeCleanPublicUnit>) => void) => {
        const u = makeCleanPublicUnit();
        mutate(u);
        const bytes = Buffer.from(canonical([u]), 'utf8');
        return classify(
          publicFaction,
          () => '',
          () => bytes
        );
      };

      expect(
        checkDirty((u) => {
          (u.abilities[1] as Record<string, unknown>).description = 'Deal D3 mortal wounds.';
        })
      ).toMatch(/public data has prose/);

      expect(
        checkDirty((u) => {
          (
            u.modelGroups.trooper.availableOptions[0].effect.abilities[0] as Record<string, unknown>
          ).description = 'Add 1 to hit.';
        })
      ).toMatch(/public data has prose/);

      expect(
        checkDirty((u) => {
          (u.detachmentBonuses[0] as Record<string, unknown>).description = 'Units may advance.';
        })
      ).toMatch(/public data has prose/);

      expect(
        checkDirty((u) => {
          (u.stats as Record<string, unknown>).invulnerableSaveCondition = 'against ranged attacks';
        })
      ).toMatch(/public data has prose/);

      expect(
        checkDirty((u) => {
          (u.stats as Record<string, unknown>).renamedProseKey =
            'This unit may shoot and charge in a turn in which it fell back, and whenever a model makes an attack you can re-roll the Hit roll.';
        })
      ).toMatch(/public data has prose/);

      expect(
        checkDirty((u) => {
          (u.abilities[1] as Record<string, unknown>).extraText = 'Short sentence here.';
        })
      ).toMatch(/public data has prose/);

      expect(
        checkDirty((u) => {
          u.modelGroups.trooper.availableOptions[0].description = 'Special Weapon: Missing opt name';
        })
      ).toMatch(/public data has prose/);
    });

    it('blocks non-canonical encodings and formatting at public paths', () => {
      const text = canonical([makeCleanPublicUnit()]);
      const le = Buffer.from(text, 'utf16le');
      const be = Buffer.alloc(le.length);
      for (let i = 0; i < le.length; i += 2) {
        be[i] = le[i + 1];
        be[i + 1] = le[i];
      }
      const cases: [string, Buffer][] = [
        ['UTF-16LE', Buffer.concat([Buffer.from([0xff, 0xfe]), le])],
        ['UTF-16BE', Buffer.concat([Buffer.from([0xfe, 0xff]), be])],
        ['UTF-8 BOM', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')])],
        ['CRLF', Buffer.from(text.replace(/\n/g, '\r\n'), 'utf8')],
        ['tab-indented', Buffer.from(JSON.stringify([makeCleanPublicUnit()], null, '\t') + '\n', 'utf8')],
        ['minified', Buffer.from(JSON.stringify([makeCleanPublicUnit()]) + '\n', 'utf8')],
      ];
      for (const [label, bytes] of cases) {
        expect(
          classify(
            publicFaction,
            () => '',
            () => bytes
          ),
          label
        ).toMatch(/public data is not canonical UTF-8 JSON/);
      }
    });

    it('mentions src/data/public/ prose-free export and warhammerEditionData in formatBlocked', () => {
      const msg = formatBlocked([{ path: 'x.json', reason: 'test reason' }]);
      expect(msg).toContain('src/data/public/');
      expect(msg).toContain('prose-free export');
      expect(msg).toContain('warhammerEditionData');
    });

    it('allows clean canonical 11th public faction and rules files while blocking prose and bad paths', () => {
      const faction11ePath = 'src/data/public/11th/factions/space-marines.json';
      const rules11ePath = 'src/data/public/11th/rules.json';
      const clean11eUnit = {
        id: 'test-unit',
        name: 'Test Unit',
        faction: 'Space Marines',
        role: 'TROOPS',
        basePoints: 90,
        stats: { movement: 6, toughness: 4, save: 3, wounds: 2, leadership: 6, objectiveControl: 2 },
        options: [],
        weapons: [],
        abilities: ['Oath of Moment'],
      };
      const clean11eRules = {
        factions: ['Space Marines'],
        subFactions: {},
        detachments: { 'Space Marines': ['Gladius Task Force'] },
        detachmentMeta: {
          'Space Marines': [
            {
              id: 'gladius',
              name: 'Gladius Task Force',
              dpCost: 1,
              forceDispositions: [],
              uniqueTags: [],
              enhancements: [],
            },
          ],
        },
        coreStratagems: [],
        allyOptions11e: {},
      };

      expect(
        classify(faction11ePath, () => '', () => Buffer.from(canonical([clean11eUnit]), 'utf8'))
      ).toBeNull();
      expect(
        classify(rules11ePath, () => '', () => Buffer.from(canonical(clean11eRules), 'utf8'))
      ).toBeNull();

      // Prose in 11th faction or rules is blocked.
      const dirtyUnit = { ...clean11eUnit, abilities: [{ name: 'A', description: 'Prose.' }] };
      expect(
        classify(faction11ePath, () => '', () => Buffer.from(canonical([dirtyUnit]), 'utf8'))
      ).toMatch(/public data has prose/);

      const dirtyRules = {
        ...clean11eRules,
        detachmentMeta: {
          'Space Marines': [
            {
              ...clean11eRules.detachmentMeta['Space Marines'][0],
              stratagems: [{ id: 's', name: 'S', cp: 1, effect: 'Prose.' }],
            },
          ],
        },
      };
      expect(
        classify(rules11ePath, () => '', () => Buffer.from(canonical(dirtyRules), 'utf8'))
      ).toMatch(/public data has prose/);

      // Non-canonical JSON is blocked.
      expect(
        classify(faction11ePath, () => '', () => Buffer.from(JSON.stringify([clean11eUnit]), 'utf8'))
      ).toMatch(/public data is not canonical UTF-8 JSON/);

      // Wrong 11th/ paths stay blocked.
      for (const badPath of [
        '11th/factions/space-marines.json',
        'src/data/11th/rules.json',
        'src/data/public/11th/other.json',
        'src/data/public/11th/factions/Space-Marines.json',
      ]) {
        expect(classify(badPath, () => canonical([clean11eUnit]))).not.toBeNull();
      }
    });
  });
});

describe('in a git repo', () => {
  let repo = '';

  const gitIn = (cwd: string, ...args: string[]): string =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: path.join(repo, 'no-global-config'),
      },
    }).trim();
  const git = (...args: string[]): string => gitIn(repo, ...args);
  const write = (file: string, content: string): void => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), content);
  };
  const commit = (message: string): string => {
    git('add', '-A');
    git('commit', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  const push = (local: string, remote: string): string[] =>
    checkPush(repo, `refs/heads/b ${local} refs/heads/b ${remote}\n`).map((b) => b.path);

  let base = '';

  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'openbattalion-game-data-'));
    git('init');
    git('config', 'user.name', 'OpenBattalion Test');
    git('config', 'user.email', 'test@example.com');
    git('config', 'commit.gpgsign', 'false');
    write('readme.txt', 'hi');
    base = commit('base');
  }, 30_000);

  afterEach(() => {
    fs.rmSync(repo, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  }, 30_000);

  it('checks staged content from the index, not the working tree', () => {
    write('a.json', UNIT_JSON);
    write('b.json', '{}');
    git('add', '-A');
    write('a.json', '{}');
    write('b.json', UNIT_JSON);

    expect(checkStaged(repo).map((b) => b.path)).toEqual(['a.json']);
  }, 30_000);

  it('never blocks a deletion, and checks every tracked file', () => {
    write('units/a.json', UNIT_JSON);
    commit('data');
    expect(checkTracked(repo).map((b) => b.path)).toEqual(['units/a.json']);

    git('rm', '-q', 'units/a.json');
    expect(checkStaged(repo)).toEqual([]);
    expect(checkTracked(repo)).toEqual([]);
  }, 30_000);

  it('catches data added in one commit and deleted in the next', () => {
    write('a.json', UNIT_JSON);
    commit('add');
    fs.rmSync(path.join(repo, 'a.json'));
    const tip = commit('delete');

    expect(push(tip, base)).toEqual(['a.json']);
  }, 30_000);

  it('checks a new branch and an unknown remote sha, excluding what the remote has', () => {
    write('old.cat', 'x');
    const published = commit('already on the remote');
    git('update-ref', 'refs/remotes/origin/main', published);
    write('fine.txt', 'x');
    const tip = commit('fine');

    expect(push(tip, ZERO)).toEqual([]);
    expect(push(tip, '1'.repeat(40))).toEqual([]);

    write('new.cat', 'x');
    const bad = commit('bad');
    expect(push(bad, ZERO)).toEqual(['new.cat']);
    expect(push(bad, '1'.repeat(40))).toEqual(['new.cat']);
  }, 30_000);

  it('catches data introduced by a merge commit itself', () => {
    git('checkout', '-q', '-b', 'side');
    write('side.txt', 'x');
    commit('side');
    git('checkout', '-q', '-');
    git('merge', '--no-ff', '--no-commit', 'side');
    write('merged.json', UNIT_JSON);
    const tip = commit('merge');

    expect(push(tip, base)).toEqual(['merged.json']);
  }, 30_000);

  it.each([
    ['UTF-16 LE', Buffer.from(`\uFEFF${UNIT_JSON}`, 'utf16le')],
    ['UTF-16 BE', Buffer.from(`\uFEFF${UNIT_JSON}`, 'utf16le').swap16()],
    ['UTF-8 with a BOM', Buffer.from(`\uFEFF${UNIT_JSON}`, 'utf8')],
    ['UTF-16 LE that does not parse', Buffer.from(`\uFEFF// note\n${UNIT_JSON}`, 'utf16le')],
  ])(
    'reads the keys of %s JSON',
    (_name, bytes) => {
      fs.writeFileSync(path.join(repo, 'a.json'), bytes);
      git('add', '-A');

      expect(checkStaged(repo).map((b) => b.path)).toEqual(['a.json']);
    },
    30_000
  );

  // `commit -a` and `commit <path>` build a temporary index, named to the hook in GIT_INDEX_FILE.
  it.each(['the main checkout', 'a linked worktree'])(
    'blocks commit -a and commit by path through the hook in %s',
    (where) => {
      write('a.json', '{}');
      commit('a');
      let dir = repo;
      if (where === 'a linked worktree') {
        dir = path.join(repo, 'linked');
        git('worktree', 'add', '-q', '-b', 'linked', dir);
      }
      write('hooks/pre-commit', `#!/bin/sh\nexec node "${SCRIPT.replace(/\\/g, '/')}" --staged\n`);
      fs.chmodSync(path.join(repo, 'hooks', 'pre-commit'), 0o755);
      git('config', 'core.hooksPath', path.join(repo, 'hooks'));
      const head = gitIn(dir, 'rev-parse', 'HEAD');
      fs.writeFileSync(path.join(dir, 'a.json'), UNIT_JSON);

      expect(() => gitIn(dir, 'commit', '-a', '-m', 'data')).toThrow(/a\.json/);
      expect(() => gitIn(dir, 'commit', '-m', 'data', 'a.json')).toThrow(/a\.json/);
      expect(gitIn(dir, 'rev-parse', 'HEAD')).toBe(head);

      fs.writeFileSync(path.join(dir, 'a.json'), '[1]');
      gitIn(dir, 'commit', '-a', '-m', 'fine');
      expect(gitIn(dir, 'rev-parse', 'HEAD')).not.toBe(head);
    },
    30_000
  );

  it('finds a renamed source file, and files past the first batch read', () => {
    for (let i = 0; i < 205; i += 1) write(`many/${i}.txt`, `file ${i}`);
    write('z/notes.txt', '{"compatibleDataVersion":1}');
    write('z/last.json', UNIT_JSON);
    git('add', '-A');

    expect(checkStaged(repo).map((b) => b.path)).toEqual(['z/last.json', 'z/notes.txt']);
  }, 30_000);

  it('ignores a deleted branch', () => {
    expect(checkPush(repo, `(delete) ${ZERO} refs/heads/b ${base}\n`)).toEqual([]);
  }, 30_000);

  it('allows clean canonical public data and blocks dirty or non-canonical public blobs across staged, push, and tracked', () => {
    const publicFaction = 'src/data/public/factions-v3/space-marines.json';
    const publicOverlay = 'src/data/public/chapterOverlays.json';
    const cleanText = canonical([makeCleanPublicUnit()]);
    const overlayText = canonical(makeCleanOverlays());

    // Stage and commit clean public data.
    write(publicFaction, cleanText);
    write(publicOverlay, overlayText);
    git('add', '-A');
    expect(checkStaged(repo)).toEqual([]);
    const cleanTip = commit('add clean public data');
    expect(checkTracked(repo)).toEqual([]);
    expect(push(cleanTip, base)).toEqual([]);

    // Dirty public data (ability description) is blocked in staged, tracked, and push.
    const dirtyUnit = makeCleanPublicUnit();
    (dirtyUnit.abilities[1] as Record<string, unknown>).description = 'Prose.';
    write(publicFaction, canonical([dirtyUnit]));
    git('add', '-A');
    expect(checkStaged(repo).map((b) => b.path)).toEqual([publicFaction]);
    const dirtyTip = commit('dirty public data');
    expect(checkTracked(repo).map((b) => b.path)).toEqual([publicFaction]);
    expect(push(dirtyTip, cleanTip)).toEqual([publicFaction]);

    // Clean commit after dirty commit still catches the dirty commit on push.
    write(publicFaction, cleanText);
    git('add', '-A');
    const fixedTip = commit('fix public data');
    expect(checkTracked(repo)).toEqual([]);
    expect(push(fixedTip, cleanTip)).toEqual([publicFaction]);

    // Non-canonical encoding (UTF-8 BOM) at public path preserves raw bytes via readBlobs and blocks.
    fs.writeFileSync(
      path.join(repo, publicFaction),
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(cleanText, 'utf8')])
    );
    git('add', '-A');
    expect(checkStaged(repo).map((b) => b.path)).toEqual([publicFaction]);
    const bomTip = commit('bom public data');
    expect(checkTracked(repo).map((b) => b.path)).toEqual([publicFaction]);
    expect(push(bomTip, fixedTip)).toEqual([publicFaction]);
  }, 30_000);
});
