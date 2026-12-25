/** 更新卡里的世界书：没读完整的卡先读完整并备份；内存里的卡和酒馆存卡时打底的 json_data 一起更新。 */
import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ chars: [] as any[], full: null as any, toasts: [] as string[], sent: [] as string[], el: { value: 'other card' }, world: { value: '' }, form: 'editcharacter', open: 'a.png' }));
vi.mock('../../i18n/i18n', () => ({ t: (s: string) => s }));
vi.mock('../../st/saveFile', () => ({ saveFiles: () => {} }));
vi.mock('../../st/busy', () => ({ track: (_: string, f: () => unknown) => f() }));
vi.mock('../../st/store', () => ({ markDeleted: () => {}, syncStore: () => {} }));
vi.mock('../../st/regexStore', () => ({}));
vi.mock('../env/env', () => ({ refreshEnv: () => {}, thScripts: () => ({}) }));
vi.mock('../env/setup', () => ({ profileEmpty: () => true }));
vi.mock('../../st/st', () => {
  const s = { worldBackups: [] };
  return {
    settings: () => s, saveSettings: () => {}, toast: (_: string, m: string) => { h.toasts.push(m); },
    loaded: { worldInfo: { loadWorldInfo: async () => ({ entries: { 0: { uid: 0, key: ['k'], comment: 'new', content: 'new text' } } }) } },
    ctx: () => ({ characters: h.chars, writeExtensionField: async () => {}, getRequestHeaders: () => ({}), unshallowCharacter: async (i: number) => { if (h.full) h.chars[i] = h.full; } }),
  };
});
import { archiveVersion, bindCardWorld, ensureFullCharacter, updateCardBook } from './cards';

const full = () => {
  const data = { extensions: { world: 'W' }, character_book: { name: 'W', description: 'kept', entries: [{ content: 'old text' }] } };
  return { avatar: 'a.png', name: 'A', data, json_data: JSON.stringify({ data }) };
};
beforeEach(() => {
  h.chars = []; h.full = null; h.toasts = []; h.sent = []; h.el = { value: 'other card' }; h.world = { value: '' }; h.form = 'editcharacter'; h.open = 'a.png';
  vi.stubGlobal('fetch', async (url: string) => { h.sent.push(url); return new Response('{}'); });
  vi.stubGlobal('document', { getElementById: (id: string) => ({ character_json_data: h.el, character_world: h.world, avatar_url_pole: { value: h.open }, form_create: { getAttribute: () => h.form } })[id] });
});
const book = () => JSON.parse(h.chars[0].json_data).data.character_book;

it('updates json_data and the open card form together', async () => {
  h.chars = [full()];
  expect(await updateCardBook('a.png')).toBe(true);
  expect(h.chars[0].data.character_book.entries[0].content).toBe('new text');
  expect(book()).toEqual(h.chars[0].data.character_book);
  expect(book().description).toBe('kept');
  expect(h.el.value).toBe(h.chars[0].json_data);
});
it('leaves the form alone when another card is open', async () => {
  h.chars = [full()]; h.open = 'b.png';
  await updateCardBook('a.png');
  expect(h.el.value).toBe('other card');
});
it('leaves the form alone while a new character is being created', async () => {
  h.chars = [full()]; h.form = 'createcharacter';
  await updateCardBook('a.png');
  expect(h.el.value).toBe('other card');
});
it('binding also fills the open form, so the next save keeps it', async () => {
  h.chars = [full()];
  expect(await bindCardWorld('a.png', 'W2')).toBe(true);
  expect(h.world.value).toBe('W2');
});
it('writes twice when the card says character_book: null', async () => {
  const c = full(); (c.data as any).character_book = null; h.chars = [c];
  await updateCardBook('a.png');
  expect(h.sent).toEqual(['/api/characters/merge-attributes', '/api/characters/merge-attributes']);
});
it('does not refresh when a card could not be loaded fully', async () => {
  h.chars = [{ avatar: 'a.png', name: 'A', shallow: true, data: {} }];
  const v = archiveVersion.value;
  await ensureFullCharacter('a.png');
  expect(archiveVersion.value).toBe(v);
});
it('loads a partly loaded card first, so the old book is backed up', async () => {
  h.chars = [{ avatar: 'a.png', name: 'A', shallow: true, data: { extensions: { world: 'W' } } }]; h.full = full();
  expect(await updateCardBook('a.png')).toBe(true);
  expect(h.sent).toEqual(['/api/files/upload', '/api/characters/merge-attributes']);
});
it('changes nothing when the full card cannot be read', async () => {
  h.chars = [{ avatar: 'a.png', name: 'A', shallow: true, data: { extensions: { world: 'W' } } }];
  expect(await updateCardBook('a.png')).toBe(false);
  expect(h.sent).toEqual([]);
  expect(h.toasts).toHaveLength(1);
});
