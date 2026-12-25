/** 工具箱自己的存档：同步进行到一半时又有改动，不能丢、也不能把旧的混回来。 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ s: {} as Record<string, any>, save: null as (() => void) | null }));
vi.mock('./st', () => ({
  ctx: () => ({ getRequestHeaders: () => ({}), saveSettingsDebounced: () => {} }),
  settings: () => h.s,
  onSaveSettings: (f: () => void) => { h.save = f; },
}));
vi.mock('../tools/diag', () => ({ toBase64Utf8: (x: string) => x }));

const at = (n: number) => `2026-01-01T00:00:0${n}.000Z`;
const card = (name: string, n: number) => ({ name, updatedAt: at(n) });
let file: any;
let writes: any[];
/** 放开之前，读 / 写停在半路 */
let holdRead: Promise<void> | null;
let holdWrite: Promise<void> | null;
let failWrite: boolean;
let failRead: boolean;
const gate = () => { let open!: () => void; const p = new Promise<void>((r) => { open = r; }); return { p, open }; };
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
let store: typeof import('./store');

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  h.s = { cards: {}, deleted: {} };
  file = null; writes = []; holdRead = holdWrite = null; failWrite = failRead = false;
  vi.stubGlobal('fetch', async (url: string, init?: { body: string }) => {
    if (url.startsWith('/user/files/')) {
      const was = file && structuredClone(file);
      await holdRead;
      if (failRead) return { ok: false, status: 500 };
      return { ok: !!was, status: was ? 200 : 404, text: async () => JSON.stringify(was) };
    }
    const sent = JSON.parse(JSON.parse(init!.body).data);
    writes.push(sent);
    const bad = failWrite;
    await holdWrite;
    if (bad) return { ok: false, status: 500 };
    file = sent;
    return { ok: true };
  });
  store = await import('./store');
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const old = () => ({ format: 'redbird-tools-store', data: { cards: { ghost: card('ghost', 9), a: card('old', 9) } }, deleted: {} });

describe('syncStore', () => {
  it('drops the old file when a replacing import arrives while reading', async () => {
    file = old(); const g = gate(); holdRead = g.p;
    const p = store.syncStore();
    await settle();
    h.s.cards = { a: card('imported', 1) };
    const q = store.syncStore(true);
    g.open(); await Promise.all([p, q]); await settle();
    expect(h.s.cards).toEqual({ a: card('imported', 1) });
    expect(file.data.cards).toEqual({ a: card('imported', 1) });
  });
  it('still replaces when the import arrives while writing, even if that write fails', async () => {
    const g = gate(); holdWrite = g.p; failWrite = true;
    const p = store.syncStore();
    await settle();
    file = old();
    failWrite = false;
    h.s.cards = { a: card('imported', 1) };
    const q = store.syncStore(true);
    g.open(); await Promise.all([p, q]); await settle();
    expect(file.data.cards).toEqual({ a: card('imported', 1) });
  });
  it('keeps records added while reading', async () => {
    file = old(); const g = gate(); holdRead = g.p;
    const p = store.syncStore();
    await settle();
    h.s.cards = { b: card('new', 2) };
    g.open(); await p; await settle();
    expect(Object.keys(h.s.cards).sort()).toEqual(['a', 'b', 'ghost']);
    expect(Object.keys(file.data.cards).sort()).toEqual(['a', 'b', 'ghost']);
  });
  it('syncs an edit made while writing', async () => {
    h.s.cards = { a: card('one', 1) };
    const g = gate(); holdWrite = g.p;
    const p = store.syncStore();
    await settle();
    h.s.cards = { a: card('two', 2) };
    g.open(); await p; holdWrite = null;
    await vi.advanceTimersByTimeAsync(3100);
    expect(file.data.cards.a.name).toBe('two');
  });
  it('leaves the file alone when it cannot be read', async () => {
    file = old(); failRead = true;
    h.s.cards = { a: card('mine', 1) };
    await store.syncStore();
    expect(writes).toHaveLength(0);
    failRead = false; await store.syncStore();
    expect(file.data.cards.a.name).toBe('old');
  });
  it('keeps replacing after a replace that failed', async () => {
    file = old(); failWrite = true;
    h.s.cards = { a: card('imported', 1) };
    await store.syncStore(true);
    failWrite = false; await store.syncStore();
    expect(file.data.cards).toEqual({ a: card('imported', 1) });
    file.data.cards.b = card('other device', 3);
    await store.syncStore();
    expect(Object.keys(h.s.cards).sort()).toEqual(['a', 'b']);
  });
  it('works again after a sync that failed', async () => {
    failWrite = true; await store.syncStore(true); failWrite = false;
    h.s.cards = { a: card('one', 1) };
    await store.syncStore(true);
    expect(writes).toHaveLength(2);
    expect(file.data.cards.a.name).toBe('one');
  });
});
