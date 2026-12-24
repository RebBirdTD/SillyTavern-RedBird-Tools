import { afterEach, describe, expect, it, vi } from 'vitest';
import { cardVersionChange, fetchCardSource, prepareCardUpdate } from './cardUpdate';

const json = (value: unknown) => new File([JSON.stringify(value)], 'new.json');
const card = { name: 'Alice', creator: 'A', first_mes: 'Hello', alternate_greetings: ['Hi'], character_version: 'v1.2',
  extensions: { regex_scripts: [{}] }, character_book: { entries: [{ content: 'same' }, { content: 'new' }] } };

describe('character link previews', () => {
  const headers = { 'X-CSRF-Token': 'test' };
  const signal = new AbortController().signal;
  const url = 'https://example.org/characters/author/card';
  const id = '12345678-1234-1234-1234-123456789abc';
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([url, 'author/card', 'AICC/author/card', id, id + '_character-test', 'test~' + 'a'.repeat(32) + '.gz'])
  ('downloads %s through SillyTavern without installing it', async (input) => {
    const request = vi.fn().mockResolvedValue(new Response(json(card), { headers: { 'X-Custom-Content-Type': 'character' } }));
    vi.stubGlobal('fetch', request);
    const file = await fetchCardSource(' ' + input + '\n', headers, signal);
    const { item } = await prepareCardUpdate(file, 'Target.png');
    expect(item).toMatchObject({ replace: 'Target.png', title: 'Alice', activate: false });
    expect(request).toHaveBeenCalledExactlyOnceWith(input === url ? '/api/content/importURL' : '/api/content/importUUID',
      { method: 'POST', headers, body: JSON.stringify({ url: input }), signal });
  });

  it.each(['', 'not-a-link', 'file:///tmp/card.png', 'javascript:alert(1)', 'https://user:pass@example.org/', url + '\n' + url])
  ('rejects invalid or multiple sources before requesting %s', async (input) => {
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    await expect(fetchCardSource(input, headers, signal)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it.each([new Response(json(card), { headers: { 'X-Custom-Content-Type': 'lorebook' } }),
    new Response('<html>login</html>'), new Response('', { status: 500 })])
  ('rejects non-character responses and server errors without retrying', async (response) => {
    const request = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', request);
    await expect(fetchCardSource(url + '.png', headers, signal)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([[url, true], [url + '.png?v=1', false]] as const)
  ('falls back to direct downloads without sending SillyTavern credentials for %s', async (source, saved) => {
    const request = vi.fn().mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])));
    vi.stubGlobal('fetch', request);
    const file = await fetchCardSource(source, headers, signal, saved);
    expect(file.name).toBe('source.png');
    expect(request).toHaveBeenNthCalledWith(2, source, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal });
  });
});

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
