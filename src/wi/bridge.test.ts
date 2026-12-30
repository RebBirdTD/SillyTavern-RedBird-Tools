import { describe, expect, it, vi } from 'vitest';

const cache = new Map<string, any>();
const written: any[] = [];
vi.mock('../st/st', () => ({ ctx: () => ({}), toast: () => {}, loaded: { worldInfo: {
  world_names: ['A'],
  worldInfoCache: { get: (n: string) => structuredClone(cache.get(n)) },
  loadWorldInfo: async (n: string) => structuredClone(cache.get(n)),
  saveWorldInfo: async (n: string, d: any, now: boolean) => { cache.set(n, d); if (now) written.push(structuredClone(d)); },
} } }));
vi.mock('../i18n/i18n', () => ({ t: (s: string) => s }));
vi.mock('../shell/worldNote', () => ({ openBookInEditor: () => {} }));
vi.mock('../tools/sources', () => ({ renameSource: () => {} }));
vi.mock('../tools/env/setup', () => ({ renameHeldWorld: () => {} }));
vi.stubGlobal('document', { getElementById: () => null, body: { classList: { contains: () => false } } });
import { flushBook, loadBook, saveBook } from './bridge';

const make = (): any => ({ entries: { 0: { uid: 0, content: 'old', order: 1 }, 1: { uid: 1, content: 'old', order: 1 } } });

describe('delayed save', () => {
  it('keeps what was typed and what others saved meanwhile', async () => {
    const mine = make(); mine.entries[0].content = 'typed';
    await saveBook('A', mine, false, [[0, ['content']]]);
    const theirs = structuredClone(cache.get('A')); theirs.entries[1].content = 'theirs'; cache.set('A', theirs);
    await flushBook();
    expect([written.at(-1).entries[0].content, written.at(-1).entries[1].content]).toEqual(['typed', 'theirs']);
  });
  it('keeps what was typed when the cache is replaced by an older copy', async () => {
    const mine = make(); mine.entries[0].content = 'typed';
    await saveBook('A', mine, false, [[0, ['content']]]);
    cache.set('A', make());
    await flushBook();
    expect(written.at(-1).entries[0].content).toBe('typed');
  });
  it('keeps an entry that the older copy does not have yet', async () => {
    const mine = make(); mine.entries[2] = { uid: 2, content: 'new', order: 1 };
    await saveBook('A', mine, false, [[2, ['content']]]);
    cache.set('A', make());
    await flushBook();
    expect(written.at(-1).entries[2].content).toBe('new');
  });
  it('reading the book again includes what is not saved yet, and the newest value wins', async () => {
    const mine = make(); mine.entries[0].content = 'typed';
    await saveBook('A', mine, false, [[0, ['content']]]);
    cache.set('A', make());
    const again = (await loadBook('A'))!;
    expect(again.entries[0].content).toBe('typed');
    again.entries[0].content = 'newer';
    await saveBook('A', again, false, [[0, ['content']]]);
    await flushBook();
    expect(written.at(-1).entries[0].content).toBe('newer');
  });
});
