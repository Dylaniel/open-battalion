import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import type { Unit } from '../../src/types/army';

/* What `nameOf` (`sharedLimits.ts`) promises, over every limit in the public data. */

const dir = path.join(__dirname, '../../src/data/public/factions-v3');
const limited = fs
  .readdirSync(dir)
  .filter((file) => file.endsWith('.json'))
  .flatMap((file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as Unit[])
  .filter((unit) => unit.sharedLimits !== undefined);

describe('shared limit names in the public data', () => {
  it('never name a model type that has uncounted groups', () => {
    const wrong = limited.flatMap((unit) =>
      (unit.sharedLimits ?? [])
        .filter((limit) => {
          const counted = new Set(
            limit.count.flatMap((c) =>
              c.kind === 'models'
                ? (c.modelGroupIds ?? Object.keys(unit.modelGroups ?? {}))
                : c.kind === 'option'
                  ? c.refs.map((r) => r.modelGroupId)
                  : []
            )
          );
          return Object.values(unit.modelGroups ?? {}).some(
            (g) => g.typeName === limit.name && !counted.has(g.id)
          );
        })
        .map((limit) => `${unit.name}: ${limit.name}`)
    );
    expect(limited.length).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  });

  it('are not shared by two limits of a unit', () => {
    const wrong = limited.filter((unit) => {
      const names = (unit.sharedLimits ?? []).map((limit) => limit.name);
      return new Set(names).size !== names.length;
    });
    expect(wrong.map((unit) => unit.name)).toEqual([]);
  });
});
