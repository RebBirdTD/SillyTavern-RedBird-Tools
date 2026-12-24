import { describe, expect, it } from 'vitest';
import { cardData, compareParts, compareRows, composeData, listOf, mergeWorld, parts, uniqueIds, variableChanges, variableShape, type Change, type Part } from './cardParts';
import { prepareCardUpdate, updateItem } from './cardUpdate';
import { cardFromPng, pngTextChunks } from './cardFile';
import { withCardData } from './cardPng';

const entry = (id: number, comment: string, content: string) => ({ id, comment, content });
const make = (s: string) => ({
  name: s, description: s, scenario: s, personality: s, first_mes: s, alternate_greetings: [s],
  creator_notes: s, creator: s, character_version: s, system_prompt: s, tags: [s],
  extensions: {
    world: s, custom: s, depth_prompt: { prompt: s },
    regex_scripts: [{ id: 'a', scriptName: 'Shared', findRegex: s }, { id: s, scriptName: s, findRegex: s }],
    tavern_helper: { scripts: [{ id: 'x', content: s }], variables: { key: s } },
  },
  character_book: { name: s, entries: [entry(0, 'shared', s), entry(1, s, s)] },
});
const old = make('old');
const next = make('new');
const changes = compareParts(old, next);
const compose = (enabled: readonly Part[], keep: Change[] = []) => composeData(old, next, changes, { enabled: new Set(enabled), keep: new Set(keep) });

describe('selective card updates', () => {
  it('keeps old data when changing only artwork', () => {
    expect(compose(['image'])).toEqual(old);
  });
  it('updates all fields but retains an existing world binding', () => {
    const data = compose(parts);
    expect(data).toEqual({ ...next, extensions: { ...next.extensions, world: 'old' } });
    expect(next.extensions.world).toBe('new');
  });
  it('keeps unselected metadata, greetings, lorebook and scripts', () => {
    const result = compose(['profile', 'notes', 'regex']);
    expect(result).toMatchObject({ name: 'new', description: 'new', system_prompt: 'new', first_mes: 'old',
      creator_notes: 'new', creator: 'old', tags: ['old'], character_book: old.character_book,
      extensions: { custom: 'old', depth_prompt: { prompt: 'new' }, tavern_helper: old.extensions.tavern_helper, regex_scripts: next.extensions.regex_scripts } });
  });
  it('allows skipping a change, an insertion and a removal separately', () => {
    expect(compose(['regex'], changes.regex).extensions.regex_scripts).toEqual(old.extensions.regex_scripts);
    const result = compose(['regex'], [changes.regex[1]]);
    expect(result.extensions.regex_scripts).toEqual([next.extensions.regex_scripts[0]]);
  });
  it('preserves legacy scripts without retaining unrelated helper fields', () => {
    const legacy = { extensions: { TavernHelper_scripts: [{ name: 'legacy' }] } };
    const result = composeData(legacy, next, compareParts(legacy, next), { enabled: new Set(['metadata']), keep: new Set() });
    expect(result.extensions.tavern_helper).toEqual({ variables: { key: 'new' } });
    expect(listOf(result, 'scripts')).toEqual(legacy.extensions.TavernHelper_scripts);
  });
  it('preserves pair-array helper settings and accepts script removal', () => {
    const card = { extensions: { tavern_helper: [['scripts', [{ id: 1 }]], ['variables', { gold: 3 }]] } };
    const result = composeData(card, {}, compareParts(card, {}), { enabled: new Set(['scripts']), keep: new Set() });
    expect(result.extensions.tavern_helper).toEqual([['variables', { gold: 3 }]]);
  });
  it('supports legacy import fields and mirrors the selected text in JSON', async () => {
    const raw = { char_name: 'Legacy', char_greeting: 'hi', char_persona: 'description' };
    const file = new File([JSON.stringify(raw)], 'card.json');
    const prepared = await prepareCardUpdate(file, 'owner.png');
    const item = await updateItem(prepared, cardData(raw), false);
    expect(JSON.parse(await item.file.text())).toMatchObject({ name: 'Legacy', first_mes: 'hi', data: { description: 'description' } });
    expect(item.replace).toBe('owner.png');
  });
  it('reassigns colliding IDs when retaining an entry removed upstream', () => {
    const result = compose(['book'], [changes.book[2]]);
    expect(result.character_book.entries.map((r: { id: number }) => r.id)).toEqual([0, 1, 2]);
    expect(result.character_book.entries[2].content).toBe('old');
    expect(uniqueIds([{}, { id: 0 }, { id: 0 }]).map((r) => r.id)).toEqual([1, 0, 2]);
  });
  it('rejects malformed item lists', () => {
    expect(() => listOf({ extensions: { regex_scripts: [null] } }, 'regex')).toThrow();
  });
});

describe('standalone world merge', () => {
  const local = { custom: true, originalData: {}, entries: { 0: { uid: 0, comment: 'local', content: 'keep' }, 1: { uid: 1, comment: 'shared', content: 'mine' } } };
  const rows = compareRows(Object.values(local.entries), [{ uid: 0, comment: 'shared', content: 'new' }, { uid: 1, comment: 'extra', content: 'added' }], true);
  it('does not overwrite local edits by numeric ID', () => {
    const result = mergeWorld(local, rows, new Set(rows.filter((r) => !r.before)));
    expect(result.entries).toMatchObject({ ...local.entries, 2: { uid: 2, content: 'added' } });
    expect(result).toMatchObject({ custom: true });
    expect(result).not.toHaveProperty('originalData');
  });
  it('replaces only selected conflicts with the original local UID', () => {
    const result = mergeWorld(local, rows, new Set([rows[0]]));
    expect(result.entries).toMatchObject({ 0: local.entries[0], 1: { uid: 1, content: 'new' } });
    expect(Object.keys(result.entries)).toHaveLength(2);
    expect(local.entries[1].content).toBe('mine');
  });
  it('rejects a local UID that would overwrite another entry', () => {
    const broken = { entries: { ...local.entries, 1: { ...local.entries[1], uid: 0 } } };
    const conflicts = compareRows(Object.values(broken.entries), [{ uid: 2, comment: 'shared', content: 'new' }], true);
    expect(() => mergeWorld(broken, conflicts, new Set([conflicts[0]]))).toThrow();
  });
});

it('reports variable path and type changes without treating values as schema changes', () => {
  const data = (s: string) => ({ character_book: { entries: [{ comment: '[InitVar]', content: s }] } });
  const a = variableShape(data('{"stat_data":{"gold":[2,"desc"],"hp":1,"n":3}}'));
  const b = variableShape(data('{"stat_data":{"cash":2,"hp":"full","n":4}}'));
  expect(variableChanges(a, b)).toEqual(['− gold', 'hp · number → string', '+ cash']);
  expect(variableShape(data('unparseable')).unknown).toBe(true);
});

it('writes readable UTF-8 metadata, discarding stale V2 and V3 chunks while keeping PNG pixels', async () => {
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXkAAAAASUVORK5CYII='), (v) => v.charCodeAt(0));
  const stale = (key: string) => new Uint8Array([0, 0, 0, key.length + 1, ...new TextEncoder().encode('tEXt' + key), 0, 0, 0, 0, 0]);
  const image = new File([png.slice(0, -12), stale('chara'), stale('ccv3'), png.slice(-12)], 'cover.png');
  const raw = { data: { name: '星海' } };
  const output = new Uint8Array(await (await withCardData(image, JSON.stringify(raw))).arrayBuffer());
  expect(output.slice(0, png.length - 12)).toEqual(png.slice(0, -12));
  expect(Object.keys(pngTextChunks(output))).toEqual(['chara']);
  expect(cardFromPng(output)).toEqual(raw);
  await expect(withCardData(new File(['broken'], 'bad.png'), '{}')).rejects.toThrow();
});
