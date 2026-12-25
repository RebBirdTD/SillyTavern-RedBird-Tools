/**
 * st/store.ts 并发同步测试：
 * - 覆盖导入 syncStore(true) 与在途 syncStore(false) 并发时不丢 authoritative，也不把旧远端合并覆盖回来；
 * - 读取期间发生合并导入 / 本地修改不会被旧 local 快照冲掉；
 * - 上传期间发生新编辑（含 A→B→A 回改）不会被误记为已同步而漏传。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const T1 = '2026-11-06T10:00:00.000Z';
const T2 = '2026-11-06T11:00:00.000Z';
const T3 = '2026-11-06T12:00:00.000Z';

type StoreBag = {
  cards: Record<string, Record<string, unknown>>;
  profiles: Record<string, Record<string, unknown>>;
  regexOwners: Record<string, Record<string, unknown>>;
  presetInfo: Record<string, Record<string, unknown>>;
  pluginInfo: Record<string, Record<string, unknown>>;
  worldSources: Record<string, Record<string, unknown>>;
  themeInfo: Record<string, Record<string, unknown>>;
  deleted: Record<string, Record<string, string>>;
};

const emptyBag = (): StoreBag => ({
  cards: {},
  profiles: {},
  regexOwners: {},
  presetInfo: {},
  pluginInfo: {},
  worldSources: {},
  themeInfo: {},
  deleted: {},
});

const h = vi.hoisted(() => ({
  bag: {} as StoreBag,
  saveHook: null as (() => void) | null,
  saveSettingsDebounced: vi.fn(),
}));

vi.mock('./st', () => ({
  ctx: () => ({
    getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
    saveSettingsDebounced: h.saveSettingsDebounced,
  }),
  settings: () => h.bag,
  onSaveSettings: (fn: () => void) => { h.saveHook = fn; },
}));

import { installStore, syncStore } from './store';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function decodeUpload(init?: RequestInit): { data: Record<string, Record<string, Record<string, unknown>>>; deleted: Record<string, Record<string, string>> } {
  const payload = JSON.parse(String(init?.body ?? '{}')) as { data: string };
  const bin = atob(payload.data);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

const fullSnap = (cards: Record<string, Record<string, unknown>>) => ({
  format: 'redbird-tools-store',
  version: 1,
  data: { cards, profiles: {}, regexOwners: {}, presetInfo: {}, pluginInfo: {}, worldSources: {}, themeInfo: {} },
  deleted: { cards: {}, profiles: {}, regexOwners: {}, presetInfo: {}, pluginInfo: {}, worldSources: {}, themeInfo: {} },
});
const okJson = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

beforeEach(() => {
  vi.useFakeTimers();
  h.bag = emptyBag();
  h.saveHook = null;
  h.saveSettingsDebounced.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('st/store syncStore concurrency', () => {
  it('读旧文件期间触发覆盖导入 syncStore(true)：不合并旧远端，直接把覆盖导入写入文件', async () => {
    h.bag.cards = { old: { name: 'old', updatedAt: T1 } };
    const readDef = deferred<Response>();
    const uploads: ReturnType<typeof decodeUpload>[] = [];

    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.startsWith('/user/files/redbird-tools.json')) return readDef.promise;
      if (url === '/api/files/upload') {
        uploads.push(decodeUpload(init));
        return Promise.resolve(new Response('{}', { status: 200 }));
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    // 1. 先发起普通同步，停在 readFile()
    const p1 = syncStore(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 2. 读取期间用户执行「覆盖导入」并调用 syncStore(true)
    h.bag.cards = { imported: { name: 'from-file', updatedAt: T1 } };
    h.bag.deleted = {};
    const p2 = syncStore(true);

    // 3. 远端旧文件返回（含已删/更新时间戳更晚的旧记录）
    readDef.resolve(okJson({
      format: 'redbird-tools-store',
      version: 1,
      data: { cards: { ghost: { name: 'ghost', updatedAt: T3 }, imported: { name: 'stale-newer', updatedAt: T3 } } },
      deleted: {},
    }));

    await Promise.all([p1, p2]);

    // 内存中不能被远端旧记录污染，且只上传了覆盖导入的权威快照
    expect(h.bag.cards).toEqual({ imported: { name: 'from-file', updatedAt: T1 } });
    expect(uploads).toHaveLength(1);
    expect(uploads[0].data.cards).toEqual({ imported: { name: 'from-file', updatedAt: T1 } });
  });

  it('读旧文件期间发生合并导入（替换 settings 对象引用）：不丢失刚导入的记录', async () => {
    h.bag.cards = { localOld: { name: 'localOld', updatedAt: T1 } };
    const readDef = deferred<Response>();
    const uploads: ReturnType<typeof decodeUpload>[] = [];

    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (url.startsWith('/user/files/redbird-tools.json')) return readDef.promise;
      if (url === '/api/files/upload') {
        uploads.push(decodeUpload(init));
        return Promise.resolve(new Response('{}', { status: 200 }));
      }
      throw new Error(`unexpected fetch: ${url}`);
    }));

    const p = syncStore(false);
    // 模拟 importArchive('merge') 替换 s.cards 为新对象
    h.bag.cards = { localOld: { name: 'localOld', updatedAt: T1 }, mergedIn: { name: 'mergedIn', updatedAt: T2 } };

    readDef.resolve(okJson({
      format: 'redbird-tools-store',
      version: 1,
      data: { cards: { remoteOnly: { name: 'remoteOnly', updatedAt: T1 } } },
      deleted: {},
    }));

    await p;

    expect(Object.keys(h.bag.cards).sort()).toEqual(['localOld', 'mergedIn', 'remoteOnly']);
    expect(uploads).toHaveLength(1);
    expect(Object.keys(uploads[0].data.cards).sort()).toEqual(['localOld', 'mergedIn', 'remoteOnly']);
  });

  it('上传期间又发生新编辑（包含 3 秒内编辑与 A→B→A 回改）：不会漏同步', async () => {
    // 初始化 installStore 并完成首次同步（状态 A）
    h.bag.cards = { a: { name: 'A', updatedAt: T1 } };
    let writeDef: Deferred<Response> | null = null;
    const uploads: ReturnType<typeof decodeUpload>[] = [];
    let remoteSnap = fullSnap({ a: { name: 'A', updatedAt: T1 } });

    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (url.startsWith('/user/files/redbird-tools.json')) return Promise.resolve(okJson(remoteSnap));
      if (url === '/api/files/upload') {
        const decoded = decodeUpload(init);
        uploads.push(decoded);
        if (writeDef) {
          const d = writeDef;
          writeDef = null;
          return d.promise.then((res) => {
            remoteSnap = { format: 'redbird-tools-store', version: 1, data: decoded.data as typeof remoteSnap.data, deleted: decoded.deleted as typeof remoteSnap.deleted };
            return res;
          });
        }
        remoteSnap = { format: 'redbird-tools-store', version: 1, data: decoded.data as typeof remoteSnap.data, deleted: decoded.deleted as typeof remoteSnap.deleted };
        return Promise.resolve(new Response('{}', { status: 200 }));
      }
      throw new Error(`unexpected fetch: ${url}`);
    }));

    await installStore();
    expect(uploads).toHaveLength(0);
    expect(h.saveHook).toBeTypeOf('function');

    // 改为状态 B，并让上传挂起
    h.bag.cards = { a: { name: 'B', updatedAt: T2 } };
    const dB = deferred<Response>();
    writeDef = dB;
    const pB = syncStore(false);
    // 等到 writeFile 发出
    await flush();
    expect(uploads).toHaveLength(1);
    expect(uploads[0].data.cards.a.name).toBe('B');

    // 上传 B 期间，用户继续编辑成状态 C 并触发 saveSettings 防抖
    h.bag.cards = { a: { name: 'C', updatedAt: T3 } };
    h.saveHook!();

    // B 上传完成
    dB.resolve(new Response('{}', { status: 200 }));
    await pB;

    // 推进 3 秒防抖定时器，C 必须被同步上去
    await vi.advanceTimersByTimeAsync(3100);
    expect(uploads).toHaveLength(2);
    expect(uploads[1].data.cards.a.name).toBe('C');
  });

  it('慢速上传期间发生 A→B→A 回改且 3 秒防抖已在上传途中跳过：上传完成后自动补排同步', async () => {
    h.bag.cards = { a: { name: 'A', updatedAt: T1 } };
    let writeDef: Deferred<Response> | null = null;
    const uploads: ReturnType<typeof decodeUpload>[] = [];
    let remoteSnap = fullSnap({ a: { name: 'A', updatedAt: T1 } });

    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (url.startsWith('/user/files/redbird-tools.json')) return Promise.resolve(okJson(remoteSnap));
      if (url === '/api/files/upload') {
        const decoded = decodeUpload(init);
        uploads.push(decoded);
        if (writeDef) {
          const d = writeDef;
          writeDef = null;
          return d.promise.then((res) => {
            remoteSnap = { format: 'redbird-tools-store', version: 1, data: decoded.data as typeof remoteSnap.data, deleted: decoded.deleted as typeof remoteSnap.deleted };
            return res;
          });
        }
        remoteSnap = { format: 'redbird-tools-store', version: 1, data: decoded.data as typeof remoteSnap.data, deleted: decoded.deleted as typeof remoteSnap.deleted };
        return Promise.resolve(new Response('{}', { status: 200 }));
      }
      throw new Error(`unexpected fetch: ${url}`);
    }));

    await installStore();
    expect(uploads).toHaveLength(0);
    // 改为 B（T2），开始慢上传
    h.bag.cards = { a: { name: 'B', updatedAt: T2 } };
    const dB = deferred<Response>();
    writeDef = dB;
    const pB = syncStore(false);
    await flush();
    expect(uploads).toHaveLength(1);
    expect(uploads[0].data.cards.a.name).toBe('B');

    // 上传 B 期间改回 A（与首次同步前的 lastSynced 相同）
    h.bag.cards = { a: { name: 'A', updatedAt: T1 } };
    h.saveHook!();
    // 3 秒防抖在 B 上传完成前就已触发，此时 lastSynced 还是 A，于是防抖被跳过
    await vi.advanceTimersByTimeAsync(3100);
    expect(uploads).toHaveLength(1);

    // 现在 B 上传完成，lastSynced 更新为 B，系统检测到本页（A）≠ B，重新安排同步
    dB.resolve(new Response('{}', { status: 200 }));
    await pB;

    // 再推进 3 秒：必须触发补同步
    const fetchMock = globalThis.fetch as ReturnType<typeof vi.fn>;
    const callsBefore = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(3100);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(callsBefore);
  });

  it('在途写入失败时，排队中的覆盖导入 syncStore(true) 仍会执行而不被吞掉', async () => {
    h.bag.cards = { first: { name: 'first', updatedAt: T1 } };
    const failWrite = deferred<Response>();
    const uploads: ReturnType<typeof decodeUpload>[] = [];
    let writeCount = 0;

    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
      if (url.startsWith('/user/files/redbird-tools.json')) return Promise.resolve(new Response('', { status: 404 }));
      if (url === '/api/files/upload') {
        writeCount++;
        const decoded = decodeUpload(init);
        uploads.push(decoded);
        if (writeCount === 1) return failWrite.promise;
        return Promise.resolve(new Response('{}', { status: 200 }));
      }
      throw new Error(`unexpected fetch: ${url}`);
    }));

    const p1 = syncStore(false);
    await flush();
    expect(writeCount).toBe(1);

    // 在途上传期间触发覆盖导入
    h.bag.cards = { second: { name: 'second', updatedAt: T2 } };
    const p2 = syncStore(true);

    // 第一次上传失败（HTTP 500）
    failWrite.resolve(new Response('err', { status: 500 }));
    await Promise.all([p1, p2]);

    expect(writeCount).toBe(2);
    expect(uploads[1].data.cards).toEqual({ second: { name: 'second', updatedAt: T2 } });
  });
});
