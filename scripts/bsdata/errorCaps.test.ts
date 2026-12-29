import { describe, expect, it } from 'vitest';
import { XMLParser } from 'fast-xml-parser';

import { attr } from './common';
import type { XmlNode } from './common';
import { conditionOf, rawModifiersOf } from './limits';
import { capModifiers, errorCapOf } from './errorCaps';

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: true,
  trimValues: false,
});

const parseTree = (modifierXml: string) => {
  const doc = xml.parse(`<selectionEntry id="u" type="unit">${modifierXml}</selectionEntry>`) as XmlNode;
  const mod = rawModifiersOf(doc.selectionEntry as XmlNode)[0];
  return conditionOf(mod);
};

const cond = (type: string, value: number, childId: string, scope = 'u'): string =>
  `<condition type="${type}" value="${value}" field="selections" scope="${scope}" childId="${childId}"/>`;

const modWith = (inner: string): string =>
  `<modifiers><modifier type="add" field="error" value="cap">${inner}</modifier></modifiers>`;

describe('errorCapOf', () => {
  it('reads greaterThan and atLeast caps paired with model count', () => {
    const t1 = parseTree(
      modWith(`<conditionGroups><conditionGroup type="and"><conditions>${cond('lessThan', 10, 'model')}${cond('greaterThan', 1, 'w1')}</conditions></conditionGroup></conditionGroups>`)
    );
    expect(errorCapOf(t1, () => 2)?.childId).toBe('w1');
    expect(errorCapOf(t1, () => 2)?.steps.map((s) => s.max)).toEqual([1]);

    const t2 = parseTree(
      modWith(`<conditionGroups><conditionGroup type="and"><conditions>${cond('lessThan', 10, 'model')}${cond('atLeast', 2, 'w1')}</conditions></conditionGroup></conditionGroups>`)
    );
    expect(errorCapOf(t2, () => 2)?.steps.map((s) => s.max)).toEqual([1]);
  });

  it('reads tiered OR conditions and sorts capModifiers loosest to tightest', () => {
    const tree = parseTree(
      modWith(
        `<conditionGroups><conditionGroup type="or"><conditionGroups>` +
          `<conditionGroup type="and"><conditions>${cond('lessThan', 10, 'model')}${cond('greaterThan', 1, 'w1')}</conditions></conditionGroup>` +
          `<conditionGroup type="and"><conditions>${cond('lessThan', 5, 'model')}${cond('greaterThan', 0, 'w1')}</conditions></conditionGroup>` +
          `</conditionGroups></conditionGroup></conditionGroups>`
      )
    );
    const parsed = errorCapOf(tree, () => 2);
    expect(parsed?.childId).toBe('w1');
    expect(parsed?.steps.map((s) => s.max)).toEqual([1, 0]);
    const built = capModifiers([
      { max: 0, when: { count: { kind: 'models' }, op: 'lessThan', value: 5 } },
      { max: 1, when: { count: { kind: 'models' }, op: 'lessThan', value: 10 } },
    ]);
    expect(built.max).toBeUndefined();
    expect(built.modifiers.map((m) => m.value)).toEqual([1, 0]);
  });

  it('reads equalTo only when it equals mostOf(childId)', () => {
    const tree = parseTree(
      modWith(`<conditionGroups><conditionGroup type="and"><conditions>${cond('lessThan', 10, 'model')}${cond('equalTo', 2, 'w1')}</conditions></conditionGroup></conditionGroups>`)
    );
    expect(errorCapOf(tree, () => 2)?.steps.map((s) => s.max)).toEqual([1]);
    expect(errorCapOf(tree, () => 3)).toBeUndefined();
  });

  it('treats wrapper-group upper-bound tests as size conditions', () => {
    const tree = parseTree(
      modWith(`<conditionGroups><conditionGroup type="and"><conditions>${cond('lessThan', 10, 'wrap')}${cond('greaterThan', 1, 'w1')}</conditions></conditionGroup></conditionGroups>`)
    );
    const isModel = (t: XmlNode): boolean => attr(t, 'childId') === 'wrap';
    expect(errorCapOf(tree, () => 2, () => true, isModel)?.childId).toBe('w1');
  });

  it('rejects disallowed scopes and two-entry exclusions', () => {
    const army = parseTree(
      modWith(`<conditions>${cond('greaterThan', 1, 'w1', 'roster')}</conditions>`)
    );
    expect(errorCapOf(army, () => 2, (s) => s === 'u')).toBeUndefined();

    const excl = parseTree(
      modWith(`<conditionGroups><conditionGroup type="and"><conditions>${cond('atLeast', 1, 'a')}${cond('atLeast', 1, 'b')}</conditions></conditionGroup></conditionGroups>`)
    );
    expect(errorCapOf(excl, () => 2)).toBeUndefined();
  });
});
