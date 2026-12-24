import { describe, expect, it } from 'vitest';
import { cardVersionChange, prepareCardUpdate } from './cardUpdate';

const json = (value: unknown) => new File([JSON.stringify(value)], 'new.json');
const card = { name: 'Alice', creator: 'A', first_mes: 'Hello', alternate_greetings: ['Hi'], character_version: 'v1.2',
  extensions: { regex_scripts: [{}] }, character_book: { entries: [{ content: 'same' }, { content: 'new' }] } };

describe('targeted character updates', () => {
  it.each(['Alice', 'Renamed'])('pins the selected avatar regardless of the incoming name %s', async (name) => {
    const file = json({ spec: 'chara_card_v2', data: { ...card, name } });
    const result = await prepareCardUpdate(file, 'Alice_2.png');
    expect(result.item).toMatchObject({ kind: 'character', replace: 'Alice_2.png', title: name, activate: false });
    expect(result.item.file).toBe(file);
    expect(result.card).toMatchObject({ creator: 'A', version: 'v1.2', greetings: 2, regexCount: 1, bookEntries: 2 });
    expect(result.diff).toBeNull();
  });

  it('compares the incoming book to the bound one, including changes with equal counts', async () => {
    const { diff } = await prepareCardUpdate(json({ spec: 'chara_card_v2', data: card }), 'original.png',
      { entries: { 0: { content: 'same' }, 1: { content: 'local edit' } } });
    expect(diff).toMatchObject({ card: 2, world: 2, same: 1, onlyCard: [{ content: 'new' }], onlyWorld: [{ content: 'local edit' }] });
  });

  it('supports legacy cards', async () => {
    const { card } = await prepareCardUpdate(json({ char_name: 'Legacy', char_greeting: 'Hello' }), 'original.png');
    expect(card).toMatchObject({ name: 'Legacy', greetings: 1 });
  });

  it.each([new File(['broken'], 'bad.png'), new File(['{'], 'bad.json'), json({ name: 'World', entries: {} }),
    json({ spec: 'chara_card_v2', data: { name: 'Empty' } }), json({ first_mes: 'hello' }), new File(['{}'], 'bad.yaml')])
  ('rejects invalid files without creating an import item', async (file) => {
    await expect(prepareCardUpdate(file, 'original.png')).rejects.toThrow();
  });

  it.each(['', 'missing', '.png', 'a.png.b.png'])('rejects ambiguous or missing targets %s', async (avatar) => {
    await expect(prepareCardUpdate(json(card), avatar)).rejects.toThrow();
  });

  it('only orders numeric versions', () => {
    expect(cardVersionChange('V1.9', '1.10')).toBe(1);
    expect(cardVersionChange('2', 'v1')).toBe(-1);
    expect(cardVersionChange('2.0', '2')).toBe(0);
    expect(cardVersionChange('2 beta', '2')).toBeNull();
    expect(cardVersionChange(undefined, '2')).toBeNull();
  });
});
