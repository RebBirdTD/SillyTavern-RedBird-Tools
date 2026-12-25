/**
 * 工具箱数据的第二份存档：data/<用户>/user/files/redbird-tools.json。
 *
 * 为什么要有：工具箱的数据本来存在酒馆的 settings.json 里，但酒馆每次保存都是整份覆盖——
 * 开着的另一个（旧）页面一保存，就会用它内存里的旧数据把你刚填的东西盖掉。
 * 这份文件每次写之前先读回来，按每条记录的修改时间合并（谁新留谁，删除也记着），
 * 所以哪个页面后保存都不会丢东西。打开酒馆时也会先用它把 settings.json 里旧了的部分补回来。
 */
import { mergeStores, sameStore, STORE_SECTIONS, type StoreSection, type StoreSnapshot } from '../core/store';
import { toBase64Utf8 } from '../tools/diag';
import { ctx, onSaveSettings, settings } from './st';

const FILE = 'redbird-tools.json';
const FORMAT = 'redbird-tools-store';
/** 一个请求最多等这么久：网慢时不能让同步一直挂着（挂着的话之后的保存都不会再同步）。 */
const FETCH_MS = 10000;
const deadline = (): AbortSignal | undefined => (typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(FETCH_MS) : undefined);

function localSnapshot(): StoreSnapshot {
  const s = settings() as unknown as Record<string, unknown>;
  const data: StoreSnapshot['data'] = {};
  for (const sec of STORE_SECTIONS) data[sec] = (s[sec] ?? {}) as Record<string, Record<string, unknown>>;
  return { data, deleted: (settings().deleted ?? {}) as StoreSnapshot['deleted'] };
}

function applySnapshot(snap: StoreSnapshot): void {
  const s = settings() as unknown as Record<string, unknown>;
  for (const sec of STORE_SECTIONS) s[sec] = snap.data[sec] ?? {};
  settings().deleted = snap.deleted as Record<string, Record<string, string>>;
}

/**
 * 文件里现在的内容；null = 还没有这个文件，或者内容坏了（可以重写）。
 * 没读到（断网、超时、服务器出错）时抛错：不能当成没有，不然会拿这一页的旧数据盖掉别的设备刚存的。
 */
async function readFile(): Promise<StoreSnapshot | null> {
  const res = await fetch(`/user/files/${FILE}?t=${Date.now()}`, { cache: 'no-store', signal: deadline() });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${res.status}`);
  const text = await res.text();
  try {
    const j = JSON.parse(text);
    return j?.format === FORMAT ? { data: j.data ?? {}, deleted: j.deleted ?? {} } : null;
  } catch {
    return null;
  }
}

async function writeFile(snap: StoreSnapshot): Promise<void> {
  const body = JSON.stringify({ name: FILE, data: toBase64Utf8(JSON.stringify({ format: FORMAT, version: 1, savedAt: new Date().toISOString(), ...snap })) });
  const res = await fetch('/api/files/upload', { method: 'POST', headers: ctx().getRequestHeaders(), body, signal: deadline() });
  if (!res.ok) throw new Error(`${res.status}`);
}

let running: Promise<boolean> | null = null;
/** 排着的下一次同步：merge 先读文件再合并；replace 用这一页的整个换掉文件 */
let next: 'merge' | 'replace' | null = null;
const takeNext = (): 'merge' | 'replace' | null => { const n = next; next = null; return n; };
const replaceWaiting = (): boolean => next === 'replace';
/** 「替换」还没写成功：之后的同步都接着按替换做，不然会把文件里的旧数据合并回来 */
let mustReplace = false;
/** What the file held after the last sync; a save that did not touch any of it needs no request. */
let lastSynced = '';

/**
 * Read the file, merge it with what this page has, keep the result here and write it back.
 * `authoritative`: this page's data replaces the file (after 导入并覆盖).
 * 已经在同步时排到后面；排着的只要有一次是「替换」，就按替换做。
 */
export function syncStore(authoritative = false): Promise<boolean> {
  if (authoritative || !next) next = authoritative ? 'replace' : 'merge';
  return running ??= run();
}

async function run(): Promise<boolean> {
  await null; // 先让 running 记上，下面再同步出错也不会一直占着
  let changed = false;
  for (let job = takeNext(); job; job = takeNext()) {
    if (job === 'replace') mustReplace = true;
    try {
      const remote = mustReplace ? null : await readFile();
      // 读文件时来了「替换」：读到的旧数据不要了
      if (replaceWaiting()) continue;
      // 读完再取这一页的数据：读的时候改了、导入了的也算上
      const local = localSnapshot();
      const merged = remote ? mergeStores(local, remote) : local;
      if (!sameStore(merged, local)) {
        applySnapshot(merged);
        changed = true;
        // Bring settings.json up to date too (without re-triggering this sync).
        ctx().saveSettingsDebounced();
      }
      // 和 scheduleSync 比的是本页的快照，所以这里也记本页的（merged 里的 deleted 总是七类都在，和本页的永远不相等）。
      // 写之前就记下来：写的时候又改了的，不能当成已经写进去了
      const sent = JSON.stringify(localSnapshot());
      if (!remote || !sameStore(merged, remote) || JSON.stringify(merged.deleted) !== JSON.stringify(remote.deleted)) await writeFile(merged);
      mustReplace = false;
      lastSynced = sent;
      if (JSON.stringify(localSnapshot()) !== sent) scheduleSync();
    } catch (e) {
      console.warn('[RedBird] could not sync redbird-tools.json', e);
    }
  }
  running = null;
  return changed;
}

let timer: ReturnType<typeof setTimeout> | undefined;
function scheduleSync(): void {
  clearTimeout(timer);
  // 酒馆设置经常保存，但大多数时候我们存的东西没变：没变就不发请求；变了也攒 3 秒再同步
  timer = setTimeout(() => { if (JSON.stringify(localSnapshot()) !== lastSynced) void syncStore(); }, 3000);
}

/** Remember that a record was deleted (call right where it is deleted). */
export function markDeleted(section: StoreSection, key: string): void {
  const d = settings().deleted;
  (d[section] ??= {})[key] = new Date().toISOString();
}

/** On startup: pull in anything newer from the file, then keep it in sync after every save. */
export async function installStore(): Promise<boolean> {
  const changed = await syncStore();
  onSaveSettings(scheduleSync);
  return changed;
}
