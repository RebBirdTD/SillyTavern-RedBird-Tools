/**
 * 红鸟版世界书编辑器和酒馆之间的那一层。原则：不另存一份数据、不另记一份状态。
 * - 正在编辑哪本书：就是酒馆编辑器下拉框（#world_editor_select）选的那本。工具箱别处（自动打开这张卡的书、
 *   从全局工具箱点书名打开）都是改这个下拉框，红鸟版跟着变。
 * - 书的数据：loadWorldInfo 从酒馆缓存里拿，每次拿到的都是一份新拷贝；改完用酒馆的 saveWorldInfo 存，它会把缓存换成我们这份。
 *   所以隔了一段时间（比如撤销）再改，要先重新拿一次，不要改手上那份旧的。
 * - 全局设置：改酒馆面板里原来的那些输入框并触发事件，由酒馆自己的代码记下、存档、通知别的插件。
 * - 整本书的操作（新建、导入、导出、重命名、复制、删除）：点酒馆原来的按钮，用酒馆自己的确认框和流程。
 */
import { signal } from '@preact/signals';
import { t } from '../i18n/i18n';
import { ctx, loaded, toast } from '../st/st';
import { openBookInEditor } from '../shell/worldNote';
import { renameSource } from '../tools/sources';
import { renameHeldWorld } from '../tools/env/setup';
import type { WiData } from './model';

/** 书、书的内容、全局设置变了就加一，界面重新读。 */
export const wiTick = signal(0);
const bump = () => { wiTick.value++; };

function select(): HTMLSelectElement | null {
  return document.getElementById('world_editor_select') as HTMLSelectElement | null;
}

export function bookNames(): string[] {
  const names = loaded.worldInfo?.world_names;
  return Array.isArray(names) ? [...names] : [];
}

/** 酒馆编辑器现在选的书（没选是空字符串）。 */
export function editorBook(): string {
  const sel = select();
  return sel && sel.value !== '' ? (sel.selectedOptions[0]?.textContent ?? '') : '';
}

export function openBook(name: string): void {
  openBookInEditor(name);
}

export async function loadBook(name: string): Promise<WiData | null> {
  if (!name) return null;
  // 已经不在了（比如刚重命名、刚删掉）：不要去拿，酒馆会当成一本空书缓存起来，再存就又建出一本空的
  if (Array.isArray(loaded.worldInfo?.world_names) && !bookNames().includes(name)) return null;
  const data = await loaded.worldInfo?.loadWorldInfo?.(name);
  if (!data || typeof data !== 'object' || !data.entries) return null;
  // 刚打的字还没写进文件时，酒馆手上那份可能比我们的旧（它晚到的一次读取会把缓存换回去），带上还没写的那几项
  return unsaved?.name === name ? putTyped(unsaved.data, data as WiData, unsaved.typed) : (data as WiData);
}

/** 酒馆原版编辑器现在是不是看得到的那个（没开三栏界面，或者世界书面板选了原版界面） */
function stEditorShown(): boolean {
  return !(document.body.classList.contains('rbt-shell') && document.getElementById('WorldInfo')?.classList.contains('rbt-wi-own'));
}

let redrawTimer: ReturnType<typeof setTimeout> | undefined;
/**
 * 酒馆原版编辑器手上留着它上次画的那份书，改一条就把那一整份存回去。我们存了同一本书、而原版编辑器正显示着它时
 * （比如面板是原版界面，在全局工具箱里改了这本），让它按缓存重画一次，免得它之后把我们的改动盖掉。
 * 看不到原版编辑器时不用画：切到原版界面、关掉三栏界面时会重画。
 */
function redrawStLater(name: string): void {
  if (editorBook() !== name || !stEditorShown()) return;
  clearTimeout(redrawTimer);
  redrawTimer = setTimeout(() => { if (editorBook() === name) loaded.worldInfo?.reloadEditor?.(name); }, 1500);
}

/**
 * 打字类的改动，酒馆等一秒才写进文件；而且所有书共用一个计时器，这一秒里只要存了别的书，这次就被取消、改动就丢了。
 * 所以自己记着「还没写进文件的那本」、自己计时：到点，或者存别的书、换书、关面板、删书、重命名之前，马上写进去。
 */
let unsaved: { name: string; data: WiData; typed: Typed } | null = null;
/** 还没写进文件的是哪些条目的哪几项：编号 → 字段 */
export type Typed = Map<number, Set<string>>;
/** 把还没写的那几项填进另一份里。那份里没有这条（多半是比这条还早的一份）就整条放进去，不丢正在写的东西 */
export function putTyped(from: WiData, to: WiData, typed: Typed): WiData {
  if (from === to) return to;
  for (const [uid, keys] of typed) {
    const a = from.entries[uid], b = to.entries[uid];
    if (a && !b) to.entries[uid] = structuredClone(a);
    else if (a) for (const k of keys) b[k] = structuredClone(a[k]);
  }
  return to;
}
let typeTimer: ReturnType<typeof setTimeout> | undefined;
/** 正在写的（还没等到服务器回话） */
const writing = new Set<Promise<unknown>>();
function write(name: string, data: WiData): Promise<unknown> {
  const w = Promise.resolve(loaded.worldInfo?.saveWorldInfo?.(name, data, true));
  writing.add(w);
  void w.catch(() => {}).then(() => writing.delete(w));
  return w;
}
/** 把还没写的写进去，并等正在写的都写完（删书前要等：晚到的一次保存会把刚删的书又建出来）。 */
export async function flushBook(): Promise<void> {
  clearTimeout(typeTimer);
  const u = unsaved;
  unsaved = null;
  if (u && bookNames().includes(u.name)) {
    // 等的这一会儿，别处可能也改了这本书；酒馆手上那份也可能比我们的旧。所以拿它当底，再填上我们改的那几项，两边都不丢
    const latest = loaded.worldInfo?.worldInfoCache?.get?.(u.name) as WiData | undefined;
    void write(u.name, latest?.entries ? putTyped(u.data, latest, u.typed) : u.data);
  }
  await Promise.allSettled([...writing]);
}

/** 最多等 ms 毫秒：等到了是 true。移动条目时编辑区是锁着的，网络卡住也不能一直锁下去 */
export function within(p: Promise<unknown>, ms = 20000): Promise<boolean> {
  return Promise.race([p.then(() => true, () => true), new Promise<boolean>((r) => { setTimeout(() => r(false), ms); })]);
}

/** 直接问服务器要这本书的条目（酒馆存书失败时不报错，只能读回来看）。读不到是 null。 */
export async function savedEntries(name: string): Promise<WiData['entries'] | null> {
  try {
    const r = await fetch('/api/worldinfo/get', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ name }), cache: 'no-cache', signal: AbortSignal.timeout(20000) });
    return r.ok ? ((await r.json())?.entries ?? null) : null;
  } catch { return null; }
}

/** 存：文字类的改动传 now=false（停下来一会儿再存，连续打字只存一次），开关、批量改传 true。 */
export async function saveBook(name: string, data: WiData, now: boolean, changed: [uid: number, keys: string[]][] = []): Promise<void> {
  // 不用等：两本书是两个文件
  if (unsaved && unsaved.name !== name) void flushBook();
  clearTimeout(typeTimer);
  const typed: Typed = unsaved?.name === name ? unsaved.typed : new Map();
  if (now) { unsaved = null; await write(name, data); }
  else {
    for (const [uid, keys] of changed) typed.set(uid, new Set([...(typed.get(uid) ?? []), ...keys]));
    unsaved = { name, data, typed };
    // 让酒馆的缓存马上是新的；真正写文件由下面的计时器来（写的时候酒馆会取消它自己那次）
    await loaded.worldInfo?.saveWorldInfo?.(name, data, false);
    typeTimer = setTimeout(() => { void flushBook(); }, 900);
  }
  redrawStLater(name);
}

/** 酒馆编辑器重新画这本书（切回酒馆原版、或别处改了书之后）。 */
export function redrawStEditor(name: string): void {
  if (name) loaded.worldInfo?.reloadEditor?.(name);
}

function clickSt(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  const $ = window.jQuery;
  if ($) $(el).trigger('click');
  else el.click();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 酒馆按钮上现在绑的 click 处理函数（酒馆每画一次编辑器就换一个新的） */
function stHandler(id: string): unknown {
  const el = document.getElementById(id);
  const $ = window.jQuery as unknown as { _data?: (el: Element, key: string) => Record<string, { handler: unknown }[]> | undefined } | undefined;
  return el && $?._data ? $._data(el, 'events')?.click?.[0]?.handler ?? null : null;
}

/**
 * 酒馆的「重命名」「复制」按钮记着它上次画编辑器时拿到的那份书（不一定是我们在改的那份：两边同时读一本
 * 没读过的书，会各拿到一份）。所以总是先让酒馆按缓存里的这本重新画一次（我们每次存都会把缓存换成我们这份），
 * 等按钮重新绑好再点。
 */
async function withStBook(name: string, id: string, own?: string): Promise<boolean> {
  await flushBook();
  const before = stHandler(id);
  if (editorBook() !== name) openBook(name);
  else loaded.worldInfo?.reloadEditor?.(name, true);
  for (let i = 0; i < 40; i++) {
    await sleep(100);
    const now = stHandler(id);
    if (editorBook() === name && now && now !== before) break;
  }
  if (editorBook() !== name) return false;
  await guardName(() => clickSt(id), bookNames(), own);
  return true;
}

let stopWatch: () => void = () => {};
/** 服务器存文件时会去掉的字符 */
const fileStem = (n: string): string => n.replace(/\.[^.]*$/, '').replace(/[/?<>\\:*|"\x00-\x1f]/g, '').trim();
/**
 * 点了「新建」「导入」以后，酒馆做好那本书会自己在编辑器里选中它（替换了同名的也会）：等到那一下，告诉调用的地方是哪本。
 * 替换同名的时，酒馆先删旧的、重排列表，这时编辑器里可能还选着别的书，所以只认填的名字、选的文件名。
 */
function whenMade(how: 'create' | 'import', then: (name: string) => void): void {
  stopWatch();
  const sel = window.jQuery?.('#world_editor_select');
  const file = document.getElementById('world_import_file') as HTMLInputElement | null;
  let name = '';
  let on = true;
  const made = () => { const now = editorBook(); if (name && now.trim() === name) { stop(); then(now); } };
  const pick = () => { name = fileStem(file?.files?.[0]?.name ?? ''); };
  const typed = () => { const box = document.querySelector<HTMLInputElement>('dialog[open] .popup-input'); if (how === 'create' && box?.offsetParent) name = box.value.trim(); };
  const stop = () => { on = false; sel?.off?.('change', made); file?.removeEventListener('change', pick, true); file?.removeEventListener('cancel', stop); document.removeEventListener('input', typed, true); };
  stopWatch = stop;
  sel?.on?.('change', made);
  if (how === 'import') { file?.addEventListener('change', pick, true); file?.addEventListener('cancel', stop); } else document.addEventListener('input', typed, true);
  void (async () => {
    // 起名、问要不要替换的窗口都关了，一分钟还没做好：取消了
    for (let idle = 0; on && idle < 600;) { await sleep(100); typed(); if (name || how === 'create') idle = document.querySelector('dialog[open]') ? 0 : idle + 1; }
    if (on) stop();
  })();
}

/** 存成文件以后是不是同一个：服务器会去掉不能用的字符；Windows、Mac 上大小写不同也是同一个文件 */
const fileKey = (n: string): string => n.replace(/[/?<>\\:*|"\x00-\x1f\x80-\x9f]/g, '').trim().normalize().toLowerCase();
/** 存不成文件的名字：只有不能用的字符、Windows 留给设备的名字、太长（文件名最多 255 字节，要留出 .json 和酒馆存的时候临时加的后缀） */
const badName = (n: string): boolean => !fileKey(n) || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(fileKey(n)) || new TextEncoder().encode(n).length > 220;
const nameBoxes = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('dialog[open] .popup-input')].filter((x) => x.offsetParent);
/**
 * 酒馆给书改名、复制时，填一个已经有的名字会直接盖掉那本书，不问；改名只差几个不能用的符号（「书」→「书:」）时，
 * 存的还是原来那个文件，接着又被当成旧的删掉。所以在酒馆的名字框里拦下：按确定不关窗口，说一声。
 * click 是点酒馆的按钮；只拦它弹出的这个窗口，别的窗口不管。
 */
async function guardName(click: () => void, taken: string[], own?: string): Promise<void> {
  const before = nameBoxes();
  const opened = () => nameBoxes().find((x) => !before.includes(x));
  click();
  let box = opened();
  for (let i = 0; i < 100 && !box; i++) { await sleep(20); box = opened(); }
  const dlg = box?.closest('dialog');
  if (!box || !dlg) return;
  const input = box;
  const check = (e: Event) => {
    if (!(e.target instanceof Element)) return;
    if (e instanceof KeyboardEvent ? e.key !== 'Enter' || !!e.target.closest('.popup-button-cancel') : !e.target.closest('.popup-button-ok')) return;
    // 名字没动：酒馆自己会当成取消
    const to = input.value;
    if (!to || to === own) return;
    const hit = taken.find((n) => fileKey(n) === fileKey(to));
    if (!hit && !badName(to)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    toast('warning', hit ? t('已经有一本叫「{name}」的世界书。请换一个名字。', { name: hit }) : t('这个名字太长，或者不能用作文件名。请换一个名字。'), t('世界书'));
    input.focus();
  };
  dlg.addEventListener('click', check, true);
  dlg.addEventListener('keydown', check, true);
}

/** 新建、导入：和哪本书无关，直接点酒馆的按钮。重命名、复制：先确认编辑器里是这本书。 */
export const bookActions = {
  create: (then?: (name: string) => void) => { if (then) whenMade('create', then); clickSt('world_create_button'); },
  import: (then?: (name: string) => void) => { if (then) whenMade('import', then); clickSt('world_import_button'); },
  rename: async (name: string) => {
    const before = bookNames();
    if (!(await withStBook(name, 'world_popup_name_button', name))) return false;
    // 工具箱的备注、文件夹是按书名记的：等酒馆改完名（旧名字没了、多出一个新的），跟着搬过去
    // 只认名字框里最后写的那个名字：取消以后又去新建、删除别的书，不能算到这次改名上
    let idle = 0;
    let typed = '';
    for (let i = 0; i < 3000; i++) {
      await sleep(100);
      const box = document.querySelector<HTMLInputElement>('dialog[open] .popup-input');
      // 酒馆的确认框里也有一个藏着的空输入框，不能算
      if (box?.offsetParent) typed = box.value;
      const now = bookNames();
      const added = now.filter((n) => !before.includes(n));
      if (!now.includes(name)) { if (added.length === 1 && added[0] === typed.trim()) { renameSource('world', name, added[0]); renameHeldWorld(name, added[0]); } break; }
      // 名字框关了十秒、名字没变：取消了
      idle = document.querySelector('dialog[open]') ? 0 : idle + 1;
      if (idle > 100) break;
    }
    return true;
  },
  duplicate: (name: string) => withStBook(name, 'world_duplicate'),
};

export function newEntry(name: string, data: WiData): number | null {
  const e = loaded.worldInfo?.createWorldInfoEntry?.(name, data);
  return e && Number.isInteger(e.uid) ? e.uid : null;
}

export function duplicateEntry(data: WiData, uid: number): number | null {
  const e = loaded.worldInfo?.duplicateWorldInfoEntry?.(data, uid);
  return e && Number.isInteger(e.uid) ? e.uid : null;
}

/** 不弹酒馆的确认框（确认由我们自己问过了）。 */
export async function deleteEntry(data: WiData, uid: number): Promise<boolean> {
  return !!(await loaded.worldInfo?.deleteWorldInfoEntry?.(data, uid, { silent: true }));
}

/** 移到 / 复制到另一本书。酒馆会自己存两本书、提示结果。 */
export async function moveEntry(from: string, to: string, uid: number, keep: boolean): Promise<boolean> {
  return !!(await loaded.worldInfo?.moveWorldInfoEntry?.(from, to, uid, { deleteOriginal: !keep }));
}

// —— 全局设置 ——

export interface GlobalNum { id: string; label: string; unit?: string; /** 0 表示不限 */ zeroIsNone?: boolean }

/** 读酒馆面板里那个输入框的值（酒馆启动时已经填好，和酒馆内存里的一致）。 */
export function stInput(id: string): HTMLInputElement | HTMLSelectElement | null {
  return document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
}

export function readNum(id: string): number {
  return Number(stInput(id)?.value ?? 0) || 0;
}

export function numRange(id: string): { min: number; max: number; step: number } {
  const el = stInput(id) as HTMLInputElement | null;
  return { min: Number(el?.min || 0), max: Number(el?.max || 9999), step: Number(el?.step || 1) || 1 };
}

export function writeNum(id: string, v: number): void {
  const el = stInput(id);
  if (!el) return;
  const { min, max } = numRange(id);
  const n = Math.min(max, Math.max(min, Math.round(v)));
  const $ = window.jQuery;
  if ($) $(el).val(n).trigger('input');
  else { el.value = String(n); el.dispatchEvent(new Event('input', { bubbles: true })); }
  bump();
}

export function readCheck(id: string): boolean {
  return !!(stInput(id) as HTMLInputElement | null)?.checked;
}

export function writeCheck(id: string, v: boolean): void {
  const el = stInput(id) as HTMLInputElement | null;
  if (!el) return;
  el.checked = v;
  // 酒馆有的听 input，有的听 change，两个都发
  const $ = window.jQuery;
  if ($) $(el).trigger('input').trigger('change');
  else { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
  bump();
}

export function readSelect(id: string): string {
  return stInput(id)?.value ?? '';
}

export function writeSelect(id: string, v: string): void {
  const el = stInput(id);
  if (!el) return;
  const $ = window.jQuery;
  if ($) $(el).val(v).trigger('change');
  else { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }
  bump();
}

/** 已启用的（全局）世界书。 */
export function enabledBooks(): string[] {
  const sel = loaded.worldInfo?.selected_world_info;
  return Array.isArray(sel) ? [...sel] : [];
}

export function setEnabledBooks(names: string[]): void {
  const el = document.getElementById('world_info') as HTMLSelectElement | null;
  if (!el) return;
  const all = bookNames();
  for (const o of el.options) o.selected = names.includes(all[Number(o.value)] ?? '');
  const $ = window.jQuery;
  if ($) $(el).trigger('change');
  else el.dispatchEvent(new Event('change', { bubbles: true }));
  bump();
}

let installed = false;

/** 书换了、书的内容或全局设置变了，界面重新读。 */
export function installBridge(): void {
  if (installed) return;
  installed = true;
  const c = ctx();
  const types = c.eventTypes ?? c.event_types ?? {};
  for (const ev of [types.WORLDINFO_UPDATED, types.WORLDINFO_SETTINGS_UPDATED, types.CHAT_CHANGED]) {
    if (ev) c.eventSource?.on?.(ev, bump);
  }
  // 编辑器下拉框换了书（我们自己换、工具箱别处换、酒馆自己换都算）
  document.addEventListener('change', (e) => { if ((e.target as Element | null)?.id === 'world_editor_select') bump(); }, true);
  const $ = window.jQuery;
  // jQuery 的 trigger('change') 不走原生事件，另外再听一次
  if ($) $(document).on('change', '#world_editor_select', bump);
}
