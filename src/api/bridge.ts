/**
 * API 面板和酒馆之间的一层：读现在的连接、存好的连接配置；换的时候都去点酒馆自己的控件。
 * 连接配置就是酒馆的 Connection Profile，密钥就是酒馆的密钥，这里不另外存任何东西。
 */
import { signal } from '@preact/signals';
import type { ModelChoice } from '../core/cards';
import { cleanUrl, connDiff, freeName, hostOf, keyGone, listOf, listRequest, OFFICIAL_URL, PROXY_SOURCES, proxyFor, sameConn, savedConn, type LiveConn, type SavedConn } from '../core/apiProfile';
import { ctx, loaded, runSlash, saveSettings, slashQuote, stModule, type Any } from '../st/st';
import { apiConnected, modelName, setApiLink, stModelList, withoutModelGuard } from '../tools/model';

/** 酒馆那边有变化就加一，界面跟着重画 */
export const apiTick = signal(0);
/** 正在连接（酒馆的「连接」按钮变灰） */
export const connecting = signal(false);
/** 这次打开酒馆以来，最近一次连接没连上 */
export const lastFailed = signal(false);
/** 正在换到哪份配置 */
export const switching = signal('');

const $id = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let secretsMod: Any = null;
export const oai = (): Any => loaded.openai?.oai_settings ?? ctx().chatCompletionSettings ?? {};
const secrets = (): Any => secretsMod?.secret_state ?? {};

/** 用酒馆自己的控件改一个值：改了再触发它的事件 */
function put(sel: string, value: string, ev: 'input' | 'change'): void { window.jQuery?.(sel).val(value).trigger(ev); }

// ------------------------------------------------------------ 来源 ---

/** 这些来源除了地址和密钥还有必填的项（部署名、账号、服务账号），用酒馆自己的表单填 */
const OWN_FORM = ['azure_openai', 'vertexai', 'workers_ai'];
/** 有两个官方地址可选的来源：酒馆里是单独的下拉框 */
const SITES: Record<string, { id: string; field: string; urls: Record<string, string> }> = {
  siliconflow: { id: 'siliconflow_endpoint', field: 'siliconflow_endpoint', urls: { cn: 'https://api.siliconflow.cn/v1', global: 'https://api.siliconflow.com/v1' } },
  minimax: { id: 'minimax_endpoint', field: 'minimax_endpoint', urls: { cn: 'https://api.minimaxi.com/v1', global: 'https://api.minimax.io/v1' } },
  zai: { id: 'zai_endpoint', field: 'zai_endpoint', urls: { common: 'https://api.z.ai/api/paas/v4', coding: 'https://api.z.ai/api/coding/paas/v4' } },
};
export const sitesOf = (source: string) => SITES[source];
export const canEditUrl = (source: string) => source === 'custom' || PROXY_SOURCES.includes(source);

const opts = (id: string) => [...($id<HTMLSelectElement>(id)?.options ?? [])].filter((o) => o.value).map((o) => ({ value: o.value, label: o.textContent?.trim() || o.value }));
export interface SourceOpt { value: string; label: string }
/** 「来源」的选项：聊天补全的各个来源，「自定义」排最前；最后是别的 API 类型（api: 开头）。常用的排在前面，其余照酒馆的顺序 */
const COMMON = ['custom', 'openai', 'claude', 'makersuite', 'openrouter', 'deepseek'];
export function sourceOptions(): SourceOpt[] {
  const list = opts('chat_completion_source');
  const first = COMMON.flatMap((v) => list.filter((o) => o.value === v));
  return [...first, ...list.filter((o) => !COMMON.includes(o.value)), ...opts('main_api').filter((o) => o.value !== 'openai').map((o) => ({ value: `api:${o.value}`, label: o.label }))];
}
/** 酒馆现在选着的来源 */
export function sourceNow(): string {
  const main = String(ctx().mainApi ?? '');
  if (main !== 'openai') return `api:${main}`;
  return String($id<HTMLSelectElement>('chat_completion_source')?.value || oai().chat_completion_source || '');
}
/** 要用酒馆自己的表单填的：别的 API 类型、扩展加的服务商（custom:…）、上面那几个、认不出密钥框的新来源 */
export function ownForm(source: string): boolean {
  return source.includes(':') || OWN_FORM.includes(source) || !keyField(source);
}
/** 直接换到这个来源（用酒馆自己的表单填的才这样换，别的都先填好、点「连接」再换） */
export function useSource(value: string): void {
  if (value.startsWith('api:')) { put('#main_api', value.slice(4), 'change'); return; }
  if (ctx().mainApi !== 'openai') put('#main_api', 'openai', 'change');
  const sel = $id<HTMLSelectElement>('chat_completion_source');
  if (!sel) return;
  sel.value = value;
  // 扩展加的服务商，酒馆只认玩家亲手选的那种事件
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}

// ------------------------------------------------------------ 密钥 ---

export interface KeyItem { id: string; label: string; tail: string; active: boolean }
/** 这个来源的密钥输入框，和它在酒馆密钥里的名字 */
const fields = new Map<string, { key: string; input: string }>();
function keyField(source: string): { key: string; input: string } | null {
  const had = fields.get(source);
  if (had) return had;
  for (const form of document.querySelectorAll<HTMLElement>('#openai_api form[data-source]')) {
    if (!form.dataset.source?.split(',').map((x) => x.trim()).includes(source)) continue;
    const key = form.querySelector<HTMLElement>('.manage-api-keys[data-key]')?.dataset.key;
    if (key && $id(key)) { const f = { key, input: `#${key}` }; fields.set(source, f); return f; }
  }
  return null;
}
const tailOf = (masked: unknown) => { const m = /[^*•]{1,4}$/.exec(String(masked ?? '')); return m && /[*•]/.test(String(masked)) ? m[0] : ''; };
export function keysOf(source: string): KeyItem[] {
  const k = keyField(source)?.key;
  const list = k ? secrets()[k] : null;
  return Array.isArray(list) ? list.map((x: Any) => ({ id: String(x.id), label: String(x.label ?? ''), tail: tailOf(x.value), active: !!x.active })) : [];
}
/** 1.20 起「自定义」可以给这一个连接单独指定密钥，不跟着「当前启用的那把」走 */
const bound = (): Any => oai().custom_provider_state?.active ?? null;
/** 现在实际会用哪把密钥 */
function keyNow(source: string): string {
  const b = source === 'custom' ? bound() : null;
  if (b) return String(b.credential?.id ?? '');
  return keysOf(source).find((x) => x.active)?.id ?? '';
}
export function manageKeys(source: string): void {
  const k = keyField(source)?.key;
  if (k) document.querySelector<HTMLElement>(`#openai_api .manage-api-keys[data-key="${k}"]`)?.click();
}

// -------------------------------------------------------- 现在的连接 ---

const proxyNow = (): string => String(loaded.openai?.selected_proxy?.name ?? 'None');
function proxyUrl(name: string | undefined): string {
  return name && name !== 'None' ? String((loaded.openai?.proxies ?? []).find((p: Any) => p.name === name)?.url ?? '') : '';
}
/** 现在这个来源用的地址 */
export function urlNow(source: string): string {
  if (source === 'custom') return String(oai().custom_url ?? '');
  const site = SITES[source];
  if (site) return site.urls[String(oai()[site.field])] ?? Object.values(site.urls)[0];
  return (PROXY_SOURCES.includes(source) && oai().reverse_proxy) || OFFICIAL_URL[source] || '';
}
/** 不能用 currentModel()：它会回头问「现在是哪个 API」，两边互相调用，网页就卡死了（OpenRouter 没选模型时，酒馆的读取函数返回空的） */
const modelNow = (): string => modelName(oai());
export function liveConn(): LiveConn {
  const source = String(oai().chat_completion_source ?? '');
  return { source, url: urlNow(source), model: modelNow(), key: keyNow(source), proxy: proxyNow() };
}
export const sourceLabel = (source: string): string => opts('chat_completion_source').find((o) => o.value === source)?.label ?? source;

/** API 类型的名字：「聊天补全」「文本补全」…，和酒馆下拉框里的一样 */
export const typeLabel = (main: string): string => opts('main_api').find((o) => o.value === main)?.label ?? main;

// -------------------------------------------------------- 连接配置 ---

export interface Profile { id: string; name: string; conn: SavedConn; /** 小字里的地址或来源 */ where: string; /** API 类型（main_api 的值）和来源的名字，说明「差在哪」时用 */ type: string; label: string; gone: boolean; preset?: string; raw: Any }
const store = (): Any => ctx().extensionSettings?.connectionManager;
/** 酒馆的连接配置能不能用（那个自带扩展可以被停用） */
export const profilesOn = (): boolean => Array.isArray(store()?.profiles) && !!$id('connection_profiles');
export function profiles(): Profile[] {
  if (!profilesOn()) return [];
  const map = ctx().CONNECT_API_MAP;
  return store().profiles.map((p: Any) => {
    const conn = savedConn(p, map);
    const url = conn.url ?? proxyUrl(conn.proxy);
    const entry = map?.[String(p.api ?? '')];
    const type = conn.source ? 'openai' : String(entry?.selected ?? '');
    const label = conn.source ? sourceLabel(conn.source) : opts('textgen_type').find((o) => o.value === entry?.type)?.label ?? (type && type !== 'textgenerationwebui' ? typeLabel(type) : String(p.api ?? ''));
    const apart = !conn.source && type === 'textgenerationwebui' ? `${typeLabel(type)} · ` : '';
    return { id: String(p.id), name: String(p.name ?? ''), conn, type, label, where: apart + (url && (conn.source === 'custom' || !conn.source || proxyUrl(conn.proxy)) ? hostOf(url) : label),
      gone: keyGone(conn, secrets()), preset: p.preset || undefined, raw: p };
  });
}
export const selectedId = (): string => String(store()?.selectedProfile ?? '');
const rawProfiles = (): Any[] => (profilesOn() ? store().profiles : []);
const rawOf = (id: string | null | undefined): Any => (id ? rawProfiles().find((p) => p.id === id) : undefined);

/** 现在的连接就是这一份存着的（来源、地址、密钥都一样；模型可以另选） */
const isLive = (p: Any, now: LiveConn): boolean => { const c = savedConn(p, ctx().CONNECT_API_MAP); return !!c.source && !connDiff(c, now).some((d) => d !== 'model'); };
/**
 * 现在用的是存着的哪一个；没保存过是空的。酒馆选着的优先，但要真的还是它：地址或密钥改掉了就不算。
 * 没选着时找一个完全一样的：玩家在原版界面里把连接配置换成「无」，连着的还是那个。
 */
export function liveId(): string {
  if (!profilesOn()) return '';
  const sel = rawOf(selectedId());
  if (ctx().mainApi !== 'openai') return sel?.mode === 'tc' ? String(sel.id) : '';
  const now = liveConn();
  if (sel && isLive(sel, now)) return String(sel.id);
  return String(rawProfiles().find((p) => savedConn(p, ctx().CONNECT_API_MAP).url !== undefined && isLive(p, now))?.id ?? '');
}

/** 新密钥的名字：用地址或来源，重名加 (2)。酒馆默认写的是添加时间，攒多了认不出是哪个站的 */
const keyName = (source: string, url: string): string => freeName(source === 'custom' ? hostOf(url) : sourceLabel(source), keysOf(source).map((k) => k.label));

/** 换用存着的一把密钥。和酒馆的 rotateSecret 一样，只是不让它马上重连（这时地址可能还是旧的） */
async function quietRotate(key: string, id: string): Promise<void> {
  const r = await fetch('/api/secrets/rotate', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ key, id }) });
  if (!r.ok) throw new Error('secret');
  await secretsMod?.readSecretState?.();
  await ctx().eventSource.emit(ctx().eventTypes.SECRET_ROTATED, key);
}
/** 酒馆 1.19 换配置时一项一项地换，中途会拿上一个站的密钥去连新地址。先把密钥和地址换好（都不会触发连接），再让它换。1.20 起是一次换完的 */
async function preset119(c: SavedConn | undefined): Promise<void> {
  if (ctx().customProviders || c?.source !== 'custom' || !c.url) return;
  const field = keyField('custom');
  if (field && c.key && keysOf('custom').some((k) => k.id === c.key && !k.active)) await quietRotate(field.key, c.key);
  put('#custom_api_url_text', c.url, 'input');
}

/** 配置里存着、和「哪个 API」无关的两项：绑定 API 时不能跟着换，不然角色卡绑定的预设会被它盖掉 */
const APART = ['preset', 'regex-preset'];
/**
 * 让酒馆这一次换配置时看不到 APART 那几项，做完放回去。中途酒馆存盘时照样存完整的（toJSON），刷新页面也不会丢。
 */
async function apartFrom<T>(p: Any, job: () => Promise<T>): Promise<T> {
  const held = Object.fromEntries(APART.filter((k) => p && p[k] !== undefined).map((k) => [k, p[k]]));
  if (!Object.keys(held).length) return job();
  for (const k of Object.keys(held)) delete p[k];
  Object.defineProperty(p, 'toJSON', { configurable: true, enumerable: false, value: () => ({ ...p, ...held }) });
  try { return await job(); } finally { delete p.toJSON; Object.assign(p, held); }
}

/** 换到一份配置（空 = 不使用配置，现在的设置不变）。返回换成没有：换不成时酒馆自己会说明原因 */
export async function useProfile(id: string, { apiOnly = false } = {}): Promise<boolean> {
  const sel = $id<HTMLSelectElement>('connection_profiles');
  // 上一次还没换完：等它，不能丢掉这一次
  for (let i = 0; switching.value && i < 600; i++) await wait(100);
  if (!sel || switching.value) return false;
  const { eventSource: es, eventTypes: et } = ctx();
  switching.value = id || 'none';
  let done = false;
  const ok = () => { done = true; };
  es.on(et.CONNECTION_PROFILE_LOADED, ok);
  try {
    return await apartFrom(apiOnly ? rawOf(id) : null, () => withoutModelGuard(async () => {
      await preset119(profiles().find((p) => p.id === id)?.conn);
      sel.value = id;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      // 换不成时酒馆把下拉框改回原来的。酒馆可能弹窗等玩家回答，弹窗开着时不算时间
      for (let t = 0; !done && t < 60000;) { await wait(80); if (!document.querySelector('dialog[open]')) t += 80; if (!done && sel.value !== id) return false; }
      if (!done || selectedId() !== id) return false;
      // 旧版酒馆换完不一定会连接
      if (id) { await wait(150); if (!connecting.value && !apiConnected()) reconnect(); }
      return true;
    }));
  } finally {
    es.removeListener(et.CONNECTION_PROFILE_LOADED, ok);
    switching.value = '';
    bump();
  }
}
// ---- 保存、改名、复制、删除。都直接改酒馆的连接配置 ---

const tell = (ev: string, ...args: unknown[]) => { const et = ctx().eventTypes; if (et?.[ev]) void ctx().eventSource.emit(et[ev], ...args); bump(); };
/** 酒馆的下拉框跟着变。它自己重画时也是照这份列表重新列的 */
function syncSelect(): void {
  const sel = $id<HTMLSelectElement>('connection_profiles');
  if (!sel) return;
  const want = new Map(rawProfiles().map((p) => [String(p.id), String(p.name ?? '')]));
  for (const o of [...sel.options]) if (o.value && !want.has(o.value)) o.remove();
  for (const [id, name] of want) { const o = [...sel.options].find((x) => x.value === id); if (!o) sel.add(new Option(name, id)); else if (o.textContent !== name) o.textContent = name; }
  sel.value = selectedId();
}
export const nameTaken = (name: string, but = ''): boolean => rawProfiles().some((p) => p.name === name && p.id !== but);
/** 没填名字时用的：地址，官方的用来源名 */
export function autoName(): string {
  const now = liveConn();
  const base = ctx().mainApi !== 'openai' ? typeLabel(String(ctx().mainApi)) : now.source === 'custom' || now.proxy !== 'None' ? hostOf(now.url) || sourceLabel('custom') : sourceLabel(now.source);
  return freeName(base, rawProfiles().map((p) => String(p.name)));
}
/** 把现在的连接存成一份新的。预设不存进去：以后换 API 时不动预设。返回编号，没存成是空的 */
export async function saveLive(name: string): Promise<string> {
  const want = name.trim() || autoName();
  const before = new Set(rawProfiles().map((p) => p.id));
  await runSlash(`/profile-create ${slashQuote(want)}`);
  const made = rawProfiles().find((p) => !before.has(p.id));
  if (!made) return '';
  dropPreset(String(made.id));
  return String(made.id);
}
/** 以后换到它时不再换预设 */
export function dropPreset(id: string): void {
  const p = rawOf(id);
  if (!p) return;
  p.exclude = [...new Set([...(Array.isArray(p.exclude) ? p.exclude : []), ...APART])];
  for (const k of APART) delete p[k];
  saveSettings(); bump();
}
/** 把现在的连接更新进存着的这一份（先选着它，酒馆的「更新」只管选着的） */
export async function updateSaved(id: string): Promise<boolean> {
  const p = rawOf(id);
  const sel = $id<HTMLSelectElement>('connection_profiles');
  if (!p || !sel) return false;
  // 现在的连接不用密钥时，酒馆更新后会留着原来那把（可能已经删掉的）密钥的编号
  if (ctx().mainApi === 'openai' && !liveConn().key) delete p['secret-id'];
  if (selectedId() !== id) { store().selectedProfile = id; sel.value = id; }
  // 原来存着预设的不能被现在的预设盖掉
  await apartFrom(p, async () => {
    const was = p.exclude;
    p.exclude = [...new Set([...(Array.isArray(was) ? was : []), ...APART])];
    try { await runSlash('/profile-update'); } finally { p.exclude = was ?? []; }
  });
  saveSettings(); bump();
  return true;
}
/** 只改存着的默认模型 */
export function saveModel(id: string, model: string): void {
  const p = rawOf(id);
  if (!p) return;
  const old = structuredClone(p);
  p.model = model;
  const set = p['custom-connection']?.settings;
  if (set) set.custom_model = model;
  saveSettings(); tell('CONNECTION_PROFILE_UPDATED', old, p);
}
export function renameSaved(id: string, name: string): boolean {
  const p = rawOf(id);
  const to = name.trim();
  if (!p || !to || nameTaken(to, id)) return false;
  if (p.name === to) return true;
  const old = structuredClone(p);
  p.name = to;
  saveSettings(); syncSelect(); tell('CONNECTION_PROFILE_UPDATED', old, p);
  return true;
}
export function copySaved(id: string): string {
  const p = rawOf(id);
  if (!p) return '';
  const made = { ...structuredClone(p), id: crypto.randomUUID?.() ?? `rbt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`, name: freeName(String(p.name), rawProfiles().map((x) => String(x.name))) };
  store().profiles.push(made);
  saveSettings(); syncSelect(); tell('CONNECTION_PROFILE_CREATED', made);
  return made.id;
}
/** 只删配置，不删密钥，也不断开现在的连接 */
export function deleteSaved(ids: string[]): void {
  const gone = rawProfiles().filter((p) => ids.includes(p.id));
  if (!gone.length) return;
  store().profiles = rawProfiles().filter((p) => !ids.includes(p.id));
  if (ids.includes(selectedId())) store().selectedProfile = null;
  saveSettings(); syncSelect();
  for (const p of gone) tell('CONNECTION_PROFILE_DELETED', p);
}

// ------------------------------------------------------------ 连接 ---

export interface Draft {
  source: string; url: string; /** 存着的某一把；空 = 用新填的 newKey，或者不用密钥 */ keyId: string; newKey: string;
  /** 换了地址、「自定义」时可以先填好模型 */ model?: string;
  /** 新建：先不再选着原来的配置，免得「更新配置」把它盖掉 */ fresh?: boolean;
}
export const reconnect = (): void => { lastFailed.value = false; document.querySelector<HTMLElement>('#openai_api .api_button')?.click(); };

/**
 * 把填好的换上去并连接。
 * 顺序不能变：酒馆换来源、换代理时会马上自己重连，所以密钥和地址要先都换好，
 * 中间不能有「新地址 + 旧密钥」或「旧地址 + 新密钥」的一刻，不然会把一个站的密钥发给另一个站。
 */
export async function connect(d: Draft): Promise<void> {
  const field = keyField(d.source);
  if (!field) return;
  lastFailed.value = false;
  if (d.fresh && selectedId()) await useProfile('');
  const proxied = PROXY_SOURCES.includes(d.source);
  const url = cleanUrl(d.url);
  const viaProxy = proxied && !!url && url !== cleanUrl(OFFICIAL_URL[d.source] ?? '');
  const b = d.source === 'custom' ? bound() : null;

  // 1. 密钥。走代理时用的是代理自己的密钥，不动存着的官方密钥
  let id = d.keyId;
  if (!viaProxy) {
    if (d.newKey.trim()) {
      const made = await secretsMod?.writeSecret?.(field.key, d.newKey.trim(), keyName(d.source, url), { activate: !b });
      if (!made) throw new Error('secret');
      id = String(made);
    } else if (id && !b && !keysOf(d.source).find((x) => x.id === id)?.active) {
      await quietRotate(field.key, id);
    }
  }

  // 2. 地址
  let auto = false; // 酒馆自己会不会接着连接
  if (d.source === 'custom') {
    if (oai().custom_url !== d.url.trim()) put('#custom_api_url_text', d.url.trim(), 'input');
    if (d.model !== undefined && oai().custom_model !== d.model.trim()) put('#custom_model_id', d.model.trim(), 'input');
    if (b && id) await bindKey(field.key, id);
  } else if (SITES[d.source]) {
    const at = Object.entries(SITES[d.source].urls).find(([, u]) => u === d.url)?.[0];
    if (at && oai()[SITES[d.source].field] !== at) { const sel = `#${SITES[d.source].id}`; put(sel, at, 'input'); put(sel, at, 'change'); }
  } else if (proxied) auto = setProxy(viaProxy ? { url, password: d.newKey.trim() || proxyPass(url) } : null);

  // 3. 来源和 API 类型最后换：这一下酒馆会自己连接
  if (oai().chat_completion_source !== d.source) { auto = true; put('#chat_completion_source', d.source, 'change'); }
  if (ctx().mainApi !== 'openai') put('#main_api', 'openai', 'change');
  await wait(50);
  // 只改了地址、密钥时酒馆不会自己连；旧版酒馆这时还显示着上一个站的「已连接」，所以不能看连没连上
  if (!connecting.value && !(auto && (apiConnected() || document.querySelector('dialog[open]')))) document.querySelector<HTMLElement>('#openai_api .api_button')?.click();
  bump();
}
/** 等酒馆连完。返回连上没有；酒馆弹窗等玩家回答时不算时间 */
export async function settled(): Promise<boolean> {
  for (let t = 0; !connecting.value && t < 1500; t += 50) await wait(50);
  for (let t = 0; connecting.value && t < 45000;) { await wait(100); if (!document.querySelector('dialog[open]')) t += 100; }
  return apiConnected() && !connecting.value;
}
/** 现在的连接，记下来以后能换回去 */
type Spot = { id: string; conn: LiveConn; main: string; on: boolean };
const spot = (): Spot => ({ id: liveId(), conn: liveConn(), main: String(ctx().mainApi ?? ''), on: apiConnected() });
async function backTo(was: Spot): Promise<void> {
  if (was.main !== 'openai') { put('#main_api', was.main, 'change'); return; }
  if (was.id) { await useProfile(was.id, { apiOnly: true }); return; }
  await connect({ source: was.conn.source, url: was.conn.url, keyId: was.conn.key, newKey: '', model: was.conn.source === 'custom' ? was.conn.model : undefined, fresh: true });
}
/** 没连上的那一次新加进酒馆的密钥和代理预设。不清掉的话，每试一次就多一条 */
let tried: { key?: string; ids: string[]; proxies: string[] } | null = null;
async function dropTried(): Promise<void> {
  const was = tried;
  tried = null;
  if (!was) return;
  const used = new Set(rawProfiles().map((p) => p['secret-id']));
  for (const id of was.ids) if (was.key && !used.has(id) && liveConn().key !== id) await secretsMod?.deleteSecret?.(was.key, id);
  // 直接从酒馆的列表里去掉：点它的删除按钮会换到另一个代理并马上连接
  const list: Any[] = loaded.openai?.proxies ?? [];
  for (const name of was.proxies) {
    const i = list.findIndex((x) => x.name === name);
    if (i < 0 || proxyNow() === name || rawProfiles().some((p) => p.proxy === name)) continue;
    list.splice(i, 1);
    for (const o of [...$id<HTMLSelectElement>('openai_proxy_preset')?.options ?? []]) if (o.value === name) o.remove();
    ctx().saveSettingsDebounced();
  }
}
/**
 * 试着连接。没连上就换回原来的：聊天接着用原来的 API，刚填的新密钥和地址也不留在酒馆里。
 * 原来就没连着的（第一次用）不换回，填的留在那里接着改，下一次再试时清掉。
 */
export async function tryConnect(d: Draft): Promise<{ ok: boolean; back: string; why: string }> {
  const was = spot();
  const key = keyField(d.source)?.key;
  const had = new Set(keysOf(d.source).map((k) => k.id));
  const hadProxy = new Set((loaded.openai?.proxies ?? []).map((x: Any) => x.name));
  const before = tried;
  let why = '';
  let ok = false;
  try { await connect(d); ok = await settled(); } catch (e) { console.warn('[RedBird] could not connect', e); why = nativeError(); }
  if (before) await dropTried();
  if (ok) {
    // 「自定义」换了地址，模型名还是上一个 API 的：有列表就选第一个（别的来源酒馆自己会这样选），没有列表就空着，让玩家选
    if (d.source === 'custom' && d.model === undefined) {
      const list = stModelList('custom');
      const moved = was.conn.source !== 'custom' || cleanUrl(was.conn.url) !== cleanUrl(d.url);
      if (oai().custom_model && (list.length ? !list.some((m) => m.id === oai().custom_model) : moved)) put('#custom_model_id', list[0]?.id ?? '', 'input');
      else if (!oai().custom_model && list.length) put('#custom_model_id', list[0].id, 'input');
    }
    return { ok, back: '', why };
  }
  why ||= nativeError();
  tried = { key, ids: d.newKey.trim() ? keysOf(d.source).filter((k) => !had.has(k.id)).map((k) => k.id) : [], proxies: (loaded.openai?.proxies ?? []).map((x: Any) => String(x.name)).filter((n: string) => !hadProxy.has(n)) };
  if (!was.on) { lastFailed.value = true; return { ok, back: '', why }; }
  try {
    await backTo(was);
    await settled();
    // 换回去的来源用不到代理时，刚填的假地址还选着：也选回原来的。这时来源已经换回来了，不会拿密钥去连错的地址
    if (was.conn.proxy && proxyNow() !== was.conn.proxy) { put('#openai_proxy_preset', was.conn.proxy, 'change'); await settled(); }
  } catch (e) { console.warn('[RedBird] could not go back to the previous API', e); }
  await dropTried();
  bump();
  return { ok, back: apiConnected() ? rawOf(was.id)?.name ?? (was.main === 'openai' ? (was.conn.source === 'custom' || usesProxy(was.conn) ? hostOf(was.conn.url) : '') || sourceLabel(was.conn.source) : typeLabel(was.main)) : '', why };
}

// -------------------------------------------------- 绑定：哪个 API ---

/** 一条记录连的是哪里：存着的配置，或者没保存时记下的地址和密钥。都没有 = 说不准 */
function whereOf(m: ModelChoice): { source: string; url?: string; key?: string } {
  const p = rawOf(m.profile);
  if (p) { const c = savedConn(p, ctx().CONNECT_API_MAP); return { source: c.source, key: proxyUrl(c.proxy) ? undefined : c.key, url: c.url ?? (proxyUrl(c.proxy) || (PROXY_SOURCES.includes(c.source) && c.proxy === 'None' ? OFFICIAL_URL[c.source] : undefined)) }; }
  return m.at ? { source: m.source, ...m.at } : { source: m.source };
}
/** 现在连着的就是这一个 */
export const isLiveChoice = (m: ModelChoice): boolean => ctx().mainApi === 'openai' && sameConn(whereOf(m), liveConn());

// ---- 没连着的 API 有哪些模型：请酒馆服务器去读，不换现在的连接 ---

export interface ModelList { state: 'busy' | 'ok' | 'failed' | 'none'; list: { id: string; label: string }[] }
/** 读过的记着，刷新页面前不再读。没读到的不算读过，可以重试 */
const lists = signal<Record<string, ModelList>>({});
/** 地址、密钥改了就是另一份。'' = 读不了 */
function listKey(m: ModelChoice): { key: string; body: Record<string, unknown> | null } {
  const p = rawOf(m.profile);
  const conn: SavedConn = p ? savedConn(p, ctx().CONNECT_API_MAP) : m.at && m.source === 'custom' ? { source: m.source, url: m.at.url, key: m.at.key } : { source: '' };
  const body = keyGone(conn, secrets()) ? null : listRequest(conn, p?.['custom-connection'], loaded.openai?.proxies ?? []);
  return { key: body ? JSON.stringify([conn.source, conn.url, conn.key, conn.proxy, proxyUrl(conn.proxy)]) : '', body };
}
/** 这个 API 的模型。连着的用酒馆读好的；没连着的要先 loadModels */
export function modelsOf(m: ModelChoice): ModelList {
  const own = stModelList(m.source);
  if (isLiveChoice(m) || (!rawOf(m.profile) && !m.at && m.source !== 'custom')) return { state: own.length ? 'ok' : connecting.value ? 'busy' : 'none', list: own };
  const { key } = listKey(m);
  if (!key) return m.source === 'custom' ? { state: 'none', list: [] } : { state: 'ok', list: own };
  return lists.value[key] ?? { state: 'busy', list: [] };
}
export async function loadModels(m: ModelChoice, again = false): Promise<void> {
  if (isLiveChoice(m)) return;
  const { key, body } = listKey(m);
  if (!key || (lists.peek()[key] && !again)) return;
  const put = (v: ModelList) => { lists.value = { ...lists.peek(), [key]: v }; };
  put({ state: 'busy', list: [] });
  let list: ModelList['list'] | null = null;
  try {
    const r = await fetch('/api/backends/chat-completions/status', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify(body), cache: 'no-cache', signal: AbortSignal.timeout?.(20000) });
    if (r.ok) list = listOf(await r.json());
  } catch (e) { console.warn('[RedBird] could not read the model list', e); }
  put(list?.length ? { state: 'ok', list } : { state: 'failed', list: [] });
}

async function goTo(m: ModelChoice): Promise<boolean> {
  const there = () => sameConn(whereOf(m), { ...liveConn() });
  if (rawOf(m.profile)) return there() && (ctx().mainApi === 'openai') ? true : await useProfile(String(m.profile), { apiOnly: true }) && there();
  if (!m.at || there()) return true;
  await connect({ source: m.source, url: m.at.url, keyId: m.at.key, newKey: '', model: m.source === 'custom' ? m.model : undefined, fresh: true });
  return there();
}

/** 现在的官方来源走的是别的地址（酒馆叫代理），密钥存在代理里 */
export const usesProxy = (c: LiveConn): boolean => PROXY_SOURCES.includes(c.source) && !!c.proxy && c.proxy !== 'None';
/** 这个地址以前填过的密钥：现在用着的代理，或者酒馆存着的代理预设 */
const proxyPass = (url: string): string => (sameProxy(url) ? String(oai().proxy_password ?? '') : String((loaded.openai?.proxies ?? []).find((p: Any) => p.name !== 'None' && cleanUrl(String(p.url ?? '')) === cleanUrl(url))?.password ?? ''));
export const proxyPassKnown = (url: string): boolean => !!proxyPass(url);
/** 现在用的代理就是这个地址：没填新密钥时接着用原来那把 */
export const sameProxy = (url: string): boolean => !!oai().reverse_proxy && cleanUrl(String(oai().reverse_proxy)) === cleanUrl(url);

function setProxy(want: { url: string; password: string } | null): boolean {
  if (!want) { if (!oai().reverse_proxy && proxyNow() === 'None') return false; put('#openai_proxy_preset', 'None', 'change'); return true; }
  const { name, exists } = proxyFor(want.url, want.password, loaded.openai?.proxies ?? []);
  if (exists) { if (proxyNow() === name && sameProxy(want.url)) return false; put('#openai_proxy_preset', name, 'change'); return true; }
  put('#openai_reverse_proxy_name', name, 'input');
  window.jQuery?.('#openai_reverse_proxy').val(want.url);
  window.jQuery?.('#openai_proxy_access_key').val(want.password);
  $id('save_proxy')?.click();
  return true;
}

/** 1.20 起给这个连接指定密钥，要地址换好以后再指定（密钥是和地址绑在一起的）。地址是 http 时酒馆会先问玩家 */
async function bindKey(key: string, id: string): Promise<void> {
  if (bound()?.credential?.mode === 'reference' && bound().credential.id === id) return;
  put('#custom_credential_select', JSON.stringify([key, id]), 'change');
  for (let t = 0; t < 2000;) { await wait(40); if (bound()?.credential?.id === id) return; if (!document.querySelector('dialog[open]')) t += 40; }
  throw new Error('secret');
}

/** 酒馆自己写的错误（比如地址不合规），没有就是空的 */
export const nativeError = (): string => (oai().chat_completion_source === 'custom' ? $id('custom_provider_error')?.textContent?.trim() ?? '' : '');

export const bump = (): void => { apiTick.value = apiTick.peek() + 1; };

export async function installApiBridge(): Promise<void> {
  const { eventSource: es, eventTypes: et } = ctx();
  for (const k of ['ONLINE_STATUS_CHANGED', 'CHATCOMPLETION_MODEL_CHANGED', 'CHATCOMPLETION_SOURCE_CHANGED', 'MAIN_API_CHANGED', 'CONNECTION_PROFILE_LOADED', 'CONNECTION_PROFILE_CREATED',
    'CONNECTION_PROFILE_UPDATED', 'CONNECTION_PROFILE_DELETED', 'SECRET_WRITTEN', 'SECRET_ROTATED', 'SECRET_DELETED', 'SECRET_EDITED', 'OAI_PRESET_CHANGED_AFTER', 'CUSTOM_CONNECTION_CHANGED', 'SETTINGS_UPDATED']) if (et?.[k]) es.on(et[k], bump);
  const btn = document.querySelector<HTMLElement>('#openai_api .api_button');
  if (btn) {
    const look = () => {
      const on = btn.classList.contains('disabled');
      if (on === connecting.peek()) return;
      connecting.value = on;
      lastFailed.value = !on && !apiConnected();
      bump();
    };
    connecting.value = btn.classList.contains('disabled');
    new MutationObserver(look).observe(btn, { attributes: true, attributeFilter: ['class'] });
  }
  setApiLink({
    now: () => { const id = liveId(); if (id) return { profile: id }; const c = liveConn(); return { profile: null, at: { url: c.url, key: usesProxy(c) ? '' : c.key } }; },
    same: (a, b) => sameConn(whereOf(a), whereOf(b)),
    go: goTo,
    name: (id) => String(rawOf(id)?.name ?? ''),
  });
  secretsMod = await stModule('/scripts/secrets.js');
  bump();
}
