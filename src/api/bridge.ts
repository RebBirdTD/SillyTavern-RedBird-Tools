/**
 * API 面板和酒馆之间的一层：读现在的连接、存好的连接配置；换的时候都去点酒馆自己的控件。
 * 连接配置就是酒馆的 Connection Profile，密钥就是酒馆的密钥，这里不另外存任何东西。
 */
import { signal } from '@preact/signals';
import type { ModelChoice } from '../core/cards';
import { canProxy, cleanUrl, ENDPOINTS, freeName, hostOf, keyGone, listOf, isLocal, listRequest, OFFICIAL_URL, PROXY_NATIVE, PROXY_SOURCES, proxyFor, sameConn, sameHost, savedConn, SITE_URLS, viaProxy, whereSaved, type LiveConn, type Pair, type ProxyPreset, type SavedConn, type Where } from '../core/apiProfile';
import { t } from '../i18n/i18n';
import { APP_NAME, confirmBox, ctx, loaded, runSlash, saveSettings, settings, slashQuote, stModule, toast, type Any } from '../st/st';
import { apiConnected, connState, currentModel, modelName, sameModel, setModel, setApiLink, stModelList, withoutModelGuard } from '../tools/model';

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
/** 有两个官方地址可选的来源，在表单里让玩家选 */
export const sitesOf = (source: string): Record<string, string> | undefined => SITE_URLS[source];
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
/** 这个来源的密钥在酒馆里叫什么。酒馆有的来源用 form 包着，多数用 div */
const fields = new Map<string, { key: string }>();
function keyField(source: string): { key: string } | null {
  // 两把不同的密钥，看选的是哪种登录方式
  if (source === 'vertexai') return { key: oai().vertexai_auth_mode === 'full' ? 'vertexai_service_account_json' : 'api_key_vertexai' };
  const had = fields.get(source);
  if (had) return had;
  for (const form of document.querySelectorAll<HTMLElement>('#openai_api [data-source]')) {
    if (!form.dataset.source?.split(',').map((x) => x.trim()).includes(source)) continue;
    const key = form.querySelector<HTMLElement>('.manage-api-keys[data-key]')?.dataset.key;
    if (key) { const f = { key }; fields.set(source, f); return f; }
  }
  return null;
}
const tailOf = (masked: unknown) => { const m = /[^*•]{1,4}$/.exec(String(masked ?? '')); return m && /[*•]/.test(String(masked)) ? m[0] : ''; };
export function keysOf(source: string): KeyItem[] {
  const k = keyField(source)?.key;
  const list: Any[] = (k && Array.isArray(secrets()[k]) ? secrets()[k] : []);
  // 1.20 的「自定义」可以用别的来源的密钥：正用着的那把也列出来
  const id = source === 'custom' ? bound()?.credential?.id : undefined;
  const other = id && !list.some((x) => x.id === id) ? Object.values(secrets()).flatMap((l: Any) => (Array.isArray(l) ? l : [])).filter((x: Any) => x?.id === id) : [];
  return [...list, ...other].map((x: Any) => ({ id: String(x.id), label: String(x.label ?? ''), tail: tailOf(x.value), active: !!x.active && !other.includes(x) }));
}
/** 1.20 起「自定义」可以给这一个连接单独指定密钥，不跟着「当前启用的那把」走 */
const bound = (): Any => oai().custom_provider_state?.active ?? null;
/** 现在实际会用哪把密钥 */
export function keyNow(source: string): string {
  const b = source === 'custom' ? bound() : null;
  if (b) return String(b.credential?.id ?? '');
  return keysOf(source).find((x) => x.active)?.id ?? '';
}
/**
 * 删掉正用着的那把密钥，酒馆会自动启用剩下的第一把，可能是别的服务器的：没有人选过它配现在这个地址。
 * 连上了、或者又换了一把，就不算了。只有一个官方地址的来源，哪把都是给它的，不用管。
 */
let lastKey = { source: '', id: '' };
let stray = '';
function noteKey(): void {
  const source = ctx().mainApi === 'openai' ? String(oai().chat_completion_source ?? '') : '';
  const id = source === 'custom' || sitesOf(source) ? keyNow(source) : '';
  if (apiConnected()) stray = '';
  else if (lastKey.source === source && lastKey.id && id !== lastKey.id && !keysOf(source).some((k) => k.id === lastKey.id)) stray = id;
  else if (id !== stray) stray = '';
  lastKey = { source, id };
}
/** 现在启用着的密钥，是酒馆自动换上的 */
export const keyStray = (source: string): boolean => !!stray && keyNow(source) === stray;
/** 记下来的密钥。只有 1.20 的「自定义」能选「不用密钥」，别的来源存过密钥就回不到没有密钥，空的只能当没记 */
const keyOf = (source: string, key: string | undefined): string | undefined => key || (source === 'custom' && bound() ? '' : undefined);
export function manageKeys(source: string): void {
  const k = keyField(source)?.key;
  if (k) document.querySelector<HTMLElement>(`#openai_api .manage-api-keys[data-key="${k}"]`)?.click();
}

// -------------------------------------------------------- 现在的连接 ---

const proxyList = (): ProxyPreset[] => loaded.openai?.proxies ?? [];
/** 酒馆下拉框里选着的代理预设。玩家手改过地址或密码以后，它和真正在用的不是一回事 */
const proxyPicked = (): string => String(loaded.openai?.selected_proxy?.name ?? 'None');
/**
 * 真正在用的代理是哪个预设，按填着的地址和密码认，'None' = 不走代理。
 * 手填的、还没存的，给的是 keepRelay 会用来存它的名字。
 */
function proxyNow(): string {
  const url = String(oai().reverse_proxy ?? '');
  const password = String(oai().proxy_password ?? '');
  if (!url) return 'None';
  const p = loaded.openai?.selected_proxy;
  return p && p.name !== 'None' && p.url === url && String(p.password ?? '') === password ? String(p.name) : proxyFor(url, password, proxyList()).name;
}
function proxyUrl(name: string | undefined): string {
  // 玩家也可能没改名字就点了保存：地址会存进 None 里
  return name ? String((loaded.openai?.proxies ?? []).find((p: Any) => p.name === name)?.url ?? '') : '';
}
/** 现在这个来源用的地址 */
export function urlNow(source: string): string {
  if (source === 'custom') return String(oai().custom_url ?? '');
  const end = ENDPOINTS[source];
  if (end) return end.url(String(oai()[end.field] || end.fallback)) ?? end.url(end.fallback)!;
  return (PROXY_SOURCES.includes(source) && oai().reverse_proxy) || OFFICIAL_URL[source] || '';
}
/** 消息现在真正发到哪里。给 Z.AI、Vertex AI 填了代理时，和 urlNow（表单里的官方站）不一样 */
const sentTo = (source: string): string => (PROXY_NATIVE.includes(source) ? String(oai().reverse_proxy || '') || urlNow(source) : urlNow(source));
/** 这个地址要靠酒馆的代理才能连（不是官方的） */
const isRelay = (source: string, url: string): boolean => canProxy(source) && !!cleanUrl(url) && !ENDPOINTS[source]?.name(url) && cleanUrl(OFFICIAL_URL[source] ?? '') !== cleanUrl(url);
/** 现在用的是 Z.AI 或 Vertex AI，而且走着代理：红鸟的表单里没有代理可填 */
export const nativeProxyOn = (): boolean => PROXY_NATIVE.includes(sourceNow()) && !!oai().reverse_proxy;
/** 不能用 currentModel()：它会回头问「现在是哪个 API」，两边互相调用，网页就卡死了（OpenRouter 没选模型时，酒馆的读取函数返回空的） */
const modelNow = (): string => modelName(oai());
export function liveConn(): LiveConn {
  const source = String(oai().chat_completion_source ?? '');
  return { source, url: sentTo(source), model: modelNow(), key: keyNow(source), proxy: proxyNow() };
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
    const url = proxyUrl(conn.proxy) || conn.url;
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
const isLive = (p: Any, now: LiveConn): boolean => { const w = whereIs(p); return !!w.source && sameConn(w, now); };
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
  return String(rawProfiles().find((p) => whereIs(p).url !== undefined && isLive(p, now))?.id ?? '');
}

/** 新密钥的名字：用地址或来源，重名加 (2)。酒馆默认写的是添加时间，攒多了认不出是哪个站的 */
const keyName = (source: string, url: string): string => freeName(source === 'custom' ? hostOf(url) : sourceLabel(source), keysOf(source).map((k) => k.label));

/** 换用存着的一把密钥。和酒馆的 rotateSecret 一样，只是不让它马上重连（这时地址可能还是旧的） */
async function quietRotate(key: string, id: string): Promise<void> {
  const to = (v: string) => fetch('/api/secrets/rotate', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ key, id: v }) });
  const had = (secrets()[key] ?? []).find((x: Any) => x?.active)?.id;
  const r = await to(id);
  if (!r.ok) throw new Error('secret');
  // 读到新的，酒馆会换一份列表；没读到时还是原来那份，不能拿它来核对
  const old = secrets();
  await secretsMod?.readSecretState?.();
  // 这把密钥已经不在了（别的标签页删的），酒馆也回「成功」：看到它真的启用了才算，不然后面会拿原来那把去连新地址
  if (secrets() === old || !(secrets()[key] ?? []).some((x: Any) => x?.id === id && x.active)) {
    // 也可能换成了、只是没读回来：地址还没动，把密钥换回去
    if (had && had !== id) await to(String(had)).catch(() => null);
    throw new Error('secret');
  }
  await ctx().eventSource.emit(ctx().eventTypes.SECRET_ROTATED, key);
}
/** 酒馆一连接就把密钥框里还没提交的内容存下来并启用。那是给原来的地址填的，换 API 前清掉 */
function dropTyped(key: string | undefined): void { if (key) window.jQuery?.(`input[id="${key}"]`).val(''); }
// ---- 换之前：地址和密钥先配好对 ---
// 酒馆换配置时，旧版、旧格式的配置、文本补全都是一项一项地换：先换地址并马上连接，最后才换密钥，
// 中间会拿上一个 API 的密钥去连新地址。所以先把密钥和地址换好（都不会触发连接），再让酒馆换；配不上就不换。

/** 酒馆这一次能不能把地址和密钥一起换完（1.20 起的「自定义」） */
const oneGo = (p: Any, c: SavedConn): boolean => !!ctx().customProviders && (!!p?.['custom-connection']?.settings || (c.source === 'custom' && !!bound()));
/** 这把密钥在酒馆里属于哪一类（api_key_custom、api_key_vllm …） */
const secretKeyOf = (id: string): string | undefined => Object.entries(secrets()).find(([, l]) => Array.isArray(l) && l.some((x: Any) => x?.id === id))?.[0];
const tgType = (p: Any): string => String(ctx().CONNECT_API_MAP?.[String(p?.api ?? '')]?.type ?? '');

/** 文本补全：这个类型的地址填在哪个框里。没有的是固定地址 */
let tgInputs: Record<string, string> = {};
/** 这份配置的来源，酒馆现在填着什么地址。地址固定的来源是 undefined */
function addressNow(p: Any, c: SavedConn): string | undefined {
  if (c.source) return c.source === 'custom' || SITE_URLS[c.source] ? urlNow(c.source) : undefined;
  return tgInputs[tgType(p)] ? String(ctx().textCompletionSettings?.server_urls?.[tgType(p)] ?? '') : undefined;
}
/**
 * 为什么不能直接换到它：存的密钥删掉了；没记密钥，而酒馆里启用着的那把是给别的地址用的；只记了密钥、没记地址。空 = 能换。
 * 连来源都没记、却有地址或密钥的（nosource），酒馆会把它们用在现在的来源上。
 * 几种都是地址和密钥配不成对，硬换会把密钥发给别的服务器。
 */
export function blocked(id: string): '' | 'gone' | 'unknown' | 'nourl' | 'nosource' | 'native' {
  const p = rawOf(id);
  if (!p) return '';
  const c = savedConn(p, ctx().CONNECT_API_MAP);
  // 记着的代理已经删掉，或者没记走不走代理、而现在正填着别的 API 的代理：说不清会发到哪里，只在原版界面里换
  if (PROXY_NATIVE.includes(c.source) && (c.proxy ? c.proxy !== 'None' && !proxyUrl(c.proxy) : oai().reverse_proxy)) return 'native';
  if (keyGone(c, secrets())) return 'gone';
  // 请求头里可能有密钥：说不清是给哪台服务器的，不能套到现在这台上
  const headers = (() => { try { return !!JSON.parse(p['additional-parameters'] || '{}').include_headers; } catch { return false; } })();
  if (!p.api && (p['api-url'] || p['secret-id'] || headers)) return 'nosource';
  const at = addressNow(p, c);
  const moves = c.source === 'custom' || !!ENDPOINTS[c.source] || PROXY_SOURCES.includes(c.source);
  // 记着的代理已经删掉的也算：说不清会连到哪里
  if ((headers || (c.proxy && c.proxy !== 'None')) && moves && !p['custom-connection']?.excluded && !whereIs(p).url) return 'nourl';
  if (at === undefined || p['custom-connection']?.settings) return '';
  const have: Any[] = c.source ? keysOf(c.source) : secrets()[`api_key_${tgType(p)}`] ?? [];
  // 1.20 的「自定义」可能单独指定了密钥，不是启用着的那把
  const using = c.source ? keyNow(c.source) : have.find((k) => k.active)?.id;
  if (!c.url) return !c.key || (c.key === using && !(c.source === 'custom' && bound()?.provider)) ? '' : 'nourl';
  if (oneGo(p, c)) return '';
  return !c.key && have.length && !isLocal(c.url) && !sameHost(c.url, at) ? 'unknown' : '';
}
/** 「自定义」不用密钥：酒馆一定会带上启用着的那把，所以给它一把写着 none 的 */
async function noKey(): Promise<void> {
  if (bound()) {
    put('#custom_credential_select', 'none', 'change');
    if (bound()?.credential?.mode !== 'none') throw new Error('key required');
    return;
  }
  const list = keysOf('custom');
  const key = keyField('custom')?.key;
  if (!key || !list.length) return;
  // 认编号，不认名字：玩家可以把真的密钥也改成这个名字
  const had = list.find((k) => k.id === settings().noKeyId);
  if (had) { if (!had.active) await quietRotate(key, had.id); return; }
  const made = await secretsMod?.writeSecret?.(key, 'none', t('不用密钥'));
  if (!made) throw new Error('secret');
  settings().noKeyId = String(made);
  saveSettings();
}
/** 密钥在服务器上马上就换了，地址要等酒馆存设置：马上存，不然这中间刷新页面两边就对不上 */
const flush = (): void => { void stModule('/script.js').then((m) => m.saveSettings?.()).catch(() => { /* 过一会儿酒馆自己还会存 */ }); };
async function pairFirst(p: Any): Promise<void> {
  const c = savedConn(p, ctx().CONNECT_API_MAP);
  if (!p || oneGo(p, c) || viaProxy(c)) return;
  const key = c.key ? secretKeyOf(c.key) : undefined;
  if (c.key && !key) throw new Error('secret');
  dropTyped(c.source ? keyField(c.source)?.key : `api_key_${tgType(p)}`);
  // 看着已经启用的也再换一次：别的标签页、别的设备可能改过，这里记着的不一定是真的
  if (key) await quietRotate(key, c.key!);
  if (!c.url) return;
  if (c.source === 'custom') {
    if (!c.key && isLocal(c.url) && !sameHost(c.url, String(oai().custom_url ?? ''))) await noKey();
    put('#custom_api_url_text', c.url, 'input');
    flush();
  } else if (SITE_URLS[c.source]) {
    putSite(c.source, c.url);
    flush();
  } else if (!c.source) {
    const sel = tgInputs[tgType(p)];
    if (sel) { put(sel, c.url, 'input'); flush(); }
  }
}
/** 选官方的哪个站、哪个地区。酒馆只有换 Pollinations 的端点时会重新连接，两个端点的密钥是同一把 */
function putSite(source: string, url: string): void {
  const end = ENDPOINTS[source];
  const at = end?.name(url);
  if (at && oai()[end.field] !== at) { put(`#${end.field}`, at, 'input'); put(`#${end.field}`, at, 'change'); }
}
const headersOf = (source: string): string => String(extras(source)[source === 'custom' ? 'custom_include_headers' : 'include_headers'] ?? '');
const originOf = (u: string): string => { try { return new URL(u.trim()).origin; } catch { return ''; } };
/**
 * 代理是几个来源共用的，附加请求头却每个来源各有一份：别的来源换了代理，不等于这一份也换了服务器。
 * 所以记着每个来源的请求头是配哪台服务器的，只有用着它的时候改了地址、改了请求头，才算现在这台的。
 */
let seen = { source: '', at: '', v: '' };
function noteHome(): void {
  const source = ctx().mainApi === 'openai' ? String(oai().chat_completion_source ?? '') : '';
  const at = canProxy(source) ? originOf(sentTo(source)) : '';
  const all = (settings().apiHeaderAt ??= {});
  const v = at && headersOf(source);
  const same = seen.source === source;
  if (at && all[source] !== at && (same ? seen.at !== at || seen.v !== v : !all[source] && (!seen.source || !v))) { all[source] = at; saveSettings(); }
  seen = { source, at, v };
}
/** 空 = 不知道（升级前就填着、后来一直没用过这个来源） */
const headerHome = (source: string): string => originOf(canProxy(source) ? settings().apiHeaderAt?.[source] ?? '' : urlNow(source));
/**
 * 附加请求头里可能有密钥，而旧版酒馆、旧格式的配置不记它，官方来源换了代理或换了站也不会跟着换。
 * 按服务器记在工具箱设置里：换走时收起来，换回那台服务器时放回去。地址还没换的时候叫它。
 * 返回撤销：后来没换成，就放回去。
 */
function swapHeaders(source: string, url: string, { legacy = false, quiet = false } = {}): () => void {
  const custom = source === 'custom';
  const none = () => { /* 没有动过 */ };
  const to = originOf(url);
  // 地址空着（去编辑一份没记地址的）也要先收起来；套用配置时没记地址是「地址不变」
  if ((!to && (legacy || !custom)) || (!custom && !loaded.openai?.setAdditionalParameters)) return none;
  const kept = (settings().apiHeaders ??= {});
  const k = (at: string) => (custom ? at : `${source} ${at}`);
  const stash = (at: string, v: string) => { if (at || v) { if (v) kept[k(at)] = v; else delete kept[k(at)]; } };
  // 1.20 现在用的是扩展加的服务商时，旧格式的配置是从「手动」那一份改出来的
  const st = oai().custom_provider_state;
  const manual = custom && legacy && st?.active?.provider ? st.manual?.settings : null;
  if (manual) {
    const from = originOf(String(manual.custom_url ?? ''));
    if (from === to) return none;
    const now = String(manual.custom_include_headers ?? '');
    stash(from, now);
    manual.custom_include_headers = kept[k(to)] ?? '';
    return () => { manual.custom_include_headers = now; };
  }
  const from = headerHome(source);
  if (from === to) return none;
  const now = headersOf(source);
  const field = custom ? 'custom_include_headers' : 'include_headers';
  const write = (at: string, v: string) => { if (v !== headersOf(source)) setExtras({ [field]: v }, source); if (canProxy(source)) (settings().apiHeaderAt ??= {})[source] = at; saveSettings(); };
  stash(from, now); // 不知道是哪台的也收着，只是不再自动放回
  if (!from && now && !custom && !quiet) toast('info', t('无法确认 {name} 的附加请求头属于哪台服务器，这次没有带上。需要时请重新填写。', { name: sourceLabel(source) }), APP_NAME);
  write(to, (to && kept[k(to)]) || '');
  return () => write(from, now);
}

/** 配置里存着、和「哪个 API」无关的几项：绑定 API 时不能跟着换，不然角色卡绑定的预设会被它盖掉 */
const APART = ['preset', 'regex-preset', 'stop-strings', 'start-reply-with', 'reasoning-template'];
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
export async function useProfile(id: string, { apiOnly = false, quiet = false } = {}): Promise<boolean> {
  const sel = $id<HTMLSelectElement>('connection_profiles');
  // 上一次还没换完：等它，不能丢掉这一次
  for (let i = 0; switching.value && i < 600; i++) await wait(100);
  if (!sel || switching.value || blocked(id)) return false;
  const { eventSource: es, eventTypes: et } = ctx();
  noteHome();
  keepRelay();
  switching.value = id || 'none';
  let done = false;
  const ok = () => { done = true; };
  es.on(et.CONNECTION_PROFILE_LOADED, ok);
  try {
    return await apartFrom(apiOnly ? rawOf(id) : null, () => withoutModelGuard(async () => {
      const p = rawOf(id);
      const c = p && savedConn(p, ctx().CONNECT_API_MAP);
      const undo = c?.source && !p['custom-connection']?.settings ? swapHeaders(c.source, whereIs(p).url ?? urlNow(c.source), { legacy: true, quiet: quiet || !!p['additional-parameters'] }) : null;
      // 配不成对（密钥已经没了、网断了）：地址还没换，不接着换
      try { await pairFirst(p); } catch (e) { console.warn('[RedBird] the key could not be selected', e); undo?.(); return false; }
      sel.value = id;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      // 换不成时酒馆把下拉框改回原来的。酒馆可能弹窗等玩家回答，弹窗开着时不算时间
      for (let t = 0; !done && t < 60000;) { await wait(80); if (!document.querySelector('dialog[open]')) t += 80; if (!done && sel.value !== id) { undo?.(); return false; } }
      if (!done || selectedId() !== id) { undo?.(); return false; }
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
  const base = ctx().mainApi !== 'openai' ? typeLabel(String(ctx().mainApi)) : now.source === 'custom' || viaProxy(now) ? hostOf(now.url) || sourceLabel('custom') : sourceLabel(now.source);
  return freeName(base, rawProfiles().map((p) => String(p.name)));
}
/** 酒馆存连接配置时，记的是下拉框里选着的代理预设：先让它和真正在用的一样，不然会记成另一个代理 */
async function matchPicked(): Promise<void> {
  if (ctx().mainApi !== 'openai' || !canProxy(sourceNow())) return;
  keepRelay();
  if (proxyPicked() === proxyNow()) return;
  put('#openai_proxy_preset', proxyNow(), 'change');
  await settled();
}
/** 把现在的连接存成一份新的。预设不存进去：以后换 API 时不动预设。返回编号，没存成是空的 */
export async function saveLive(name: string): Promise<string> {
  await matchPicked();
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
/** 把现在的连接更新进存着的这一份（先选着它，酒馆的「更新」只管选着的）。keepModel：现在的模型是角色卡或预设定的，默认模型不跟着变。whole：地址和密钥一定要存 */
export async function updateSaved(id: string, { keepModel = false, whole = false } = {}): Promise<boolean> {
  const p = rawOf(id);
  const sel = $id<HTMLSelectElement>('connection_profiles');
  if (!p || !sel) return false;
  await matchPicked();
  // 在表单里填好、点了保存：以前在原版界面里选了不存地址、密钥的，这次要存，不然下次还是换不过来
  if (whole && Array.isArray(p.exclude)) p.exclude = p.exclude.filter((k: string) => !['api', 'api-url', 'secret-id', 'proxy', 'custom-connection'].includes(k));
  const model = keepModel ? savedConn(p, ctx().CONNECT_API_MAP).model : undefined;
  // 现在的连接不用密钥时，酒馆更新后会留着原来那把（可能已经删掉的）密钥的编号
  if (ctx().mainApi === 'openai' && !liveConn().key) delete p['secret-id'];
  if (selectedId() !== id) { store().selectedProfile = id; sel.value = id; }
  // 原来存着预设的不能被现在的预设盖掉
  await apartFrom(p, async () => {
    const was = p.exclude;
    p.exclude = [...new Set([...(Array.isArray(was) ? was : []), ...APART])];
    try { await runSlash('/profile-update'); } finally { p.exclude = was ?? []; }
  });
  if (model) { p.model = model; const set = p['custom-connection']?.settings; if (set) set.custom_model = model; }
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
  /** 「自定义」的附加参数，换回原来的 API 时用。没写的：换了服务器就不带过去 */ extra?: Record<string, string>;
  /** 换回原来的 API 时用：走的是哪个代理预设 */ proxy?: string;
  /** 新建：先不再选着原来的配置，免得「更新配置」把它盖掉 */ fresh?: boolean;
}
export const reconnect = (): void => { lastFailed.value = false; document.querySelector<HTMLElement>(ctx().mainApi === 'textgenerationwebui' ? '#api_button_textgenerationwebui' : ctx().mainApi === 'openai' ? '#openai_api .api_button' : '#rbt-none')?.click(); };

/** 「自定义」的附加参数。里面可能有给那个服务器的密钥（请求头） */
const EXTRAS = ['custom_include_headers', 'custom_include_body', 'custom_exclude_body', 'custom_prompt_post_processing'];
/** 1.20 起别的来源也能写附加参数，酒馆按来源分开记 */
const extras = (source = 'custom'): Record<string, string> => (source === 'custom' ? Object.fromEntries(EXTRAS.map((k) => [k, String(oai()[k] ?? '')])) : { ...loaded.openai?.getAdditionalParameters?.(undefined, source) });
function setExtras(x: Record<string, string>, source = 'custom'): void {
  if (source !== 'custom') { loaded.openai?.setAdditionalParameters?.(x, source); return; }
  for (const [k, v] of Object.entries(x)) if (k !== 'custom_prompt_post_processing') oai()[k] = v;
  const pp = x.custom_prompt_post_processing;
  if (pp !== undefined && pp !== oai().custom_prompt_post_processing) put('#custom_prompt_post_processing', pp, 'change');
}

/**
 * 把填好的换上去并连接。
 * 顺序不能变：酒馆换来源、换代理时会马上自己重连，所以密钥和地址要先都换好，
 * 中间不能有「新地址 + 旧密钥」或「旧地址 + 新密钥」的一刻，不然会把一个站的密钥发给另一个站。
 */
export async function connect(d: Draft, wrote?: (key: string) => void): Promise<void> {
  trying++;
  try { await putOn(d, wrote); } finally { trying--; }
  bump();
}
/** wrote：新填的密钥存进酒馆了，它的编号 */
async function putOn(d: Draft, wrote?: (key: string) => void): Promise<void> {
  const field = keyField(d.source);
  if (!field) return;
  lastFailed.value = false;
  noteHome();
  if (d.fresh && selectedId()) await useProfile('');
  const url = cleanUrl(d.url);
  const relayed = isRelay(d.source, url);
  const b = d.source === 'custom' ? bound() : null;
  dropTyped(field.key);

  // 1. 密钥。走代理时用的是代理自己的密钥，不动存着的官方密钥
  let id = d.keyId;
  if (!relayed) {
    if (d.newKey.trim()) {
      const made = await secretsMod?.writeSecret?.(field.key, d.newKey.trim(), keyName(d.source, url), { activate: !b });
      if (!made) throw new Error('secret');
      id = String(made);
      wrote?.(id);
    } else if (id && !b) {
      await quietRotate(field.key, id);
    } else if (!id && !b && d.source === 'custom') await noKey();
  }

  // 2. 地址
  let auto = false; // 酒馆自己会不会接着连接
  if (d.source === 'custom') {
    const moved = !sameHost(d.url, String(oai().custom_url ?? ''));
    const had = oai().custom_include_headers;
    swapHeaders('custom', d.url);
    if (moved) {
      // 请求头已经是那台服务器自己的了（没有就是空的）
      if (d.fresh && !d.extra) setExtras({ custom_include_body: '', custom_exclude_body: '' });
      else if (!d.extra && had && !oai().custom_include_headers) toast('info', t('地址换成了别的服务器，原来的附加请求头没有带过去。'), APP_NAME);
    }
    if (d.extra) setExtras(d.extra);
    if (oai().custom_url !== d.url.trim()) put('#custom_api_url_text', d.url.trim(), 'input');
    if (d.model !== undefined && oai().custom_model !== d.model.trim()) put('#custom_model_id', d.model.trim(), 'input');
    if (b) await (id ? bindKey(secretKeyOf(id) ?? field.key, id) : noKey());
    flush();
  } else {
    const had = extras(d.source).include_headers;
    const known = !!headerHome(d.source);
    // 不走代理的也要清掉代理：留着别的 API 的，会把消息发到那边
    auto = route(d.source, url, { proxy: d.proxy, password: d.newKey.trim(), quiet: !!d.extra });
    if (known && !d.fresh && !d.extra && had && !extras(d.source).include_headers) toast('info', t('地址换成了别的服务器，原来的附加请求头没有带过去。'), APP_NAME);
  }
  if (d.extra && d.source !== 'custom') setExtras(d.extra, d.source);

  // 3. 来源和 API 类型最后换：这一下酒馆会自己连接
  if (oai().chat_completion_source !== d.source) { auto = true; put('#chat_completion_source', d.source, 'change'); }
  if (ctx().mainApi !== 'openai') put('#main_api', 'openai', 'change');
  await wait(50);
  // 只改了地址、密钥时酒馆不会自己连；旧版酒馆这时还显示着上一个站的「已连接」，所以不能看连没连上
  if (!connecting.value && !(auto && (apiConnected() || document.querySelector('dialog[open]')))) document.querySelector<HTMLElement>('#openai_api .api_button')?.click();
}
/** 等酒馆连完。返回连上没有；酒馆弹窗等玩家回答时不算时间 */
export async function settled(): Promise<boolean> {
  for (let t = 0; !connecting.value && t < 1500; t += 50) await wait(50);
  for (let t = 0; connecting.value && t < 45000;) { await wait(100); if (!document.querySelector('dialog[open]')) t += 100; }
  return apiConnected() && !connecting.value;
}
/** 现在的连接，记下来以后能换回去 */
export type Spot = { id: string; conn: LiveConn; main: string; on: boolean; model: ModelChoice | null; extra: Record<string, string>; /** 文本补全：类型、地址、密钥 */ text: string };
/** 文本补全现在填着的类型、地址和启用的密钥 */
const textNow = (): string => { const s = ctx().textCompletionSettings ?? {}; return [s.type, s.server_urls?.[s.type], (secrets()[`api_key_${s.type}`] ?? []).find((k: Any) => k.active)?.id].join('|'); };
export const spot = (): Spot => ({ id: liveId(), conn: liveConn(), main: String(ctx().mainApi ?? ''), on: apiConnected(), model: ctx().mainApi === 'openai' ? currentModel() : null, extra: extras(String(oai().chat_completion_source ?? '')), text: textNow() });
/** 现在连着的还是（又是）那时候的那个 */
export const isSpot = (was: Spot): boolean => String(ctx().mainApi ?? '') === was.main && (was.main === 'openai' ? sameConn({ ...was.conn, key: keyOf(was.conn.source, was.conn.key) }, liveConn()) : liveId() === was.id && (was.main !== 'textgenerationwebui' || textNow() === was.text)) && (!was.on || apiConnected());
export async function backTo(was: Spot): Promise<void> {
  if (was.main !== 'openai' && ctx().mainApi !== 'openai' && was.id) {
    await useProfile(was.id, { apiOnly: true }); // 从一个文本补全换到另一个：地址和密钥也换过了，要整份换回
  } else if (was.main !== 'openai') {
    put('#main_api', was.main, 'change');
    if (was.id && rawOf(was.id)) { store().selectedProfile = was.id; syncSelect(); }
    await wait(100);
    if (!apiConnected()) reconnect();
    for (let i = 0; !apiConnected() && i < 100; i++) await wait(100);
  } else if (was.id && await useProfile(was.id, { apiOnly: true, quiet: true }) && sameConn({ ...was.conn, key: keyOf(was.conn.source, was.conn.key) }, liveConn())) { // 有的配置没记地址，套用了也没换回来
    setExtras(was.extra, was.conn.source); // 存着的可能不是刚才在用的那几项
  } else {
    await connect({ source: was.conn.source, url: was.conn.url, keyId: was.conn.key, newKey: '', proxy: was.conn.proxy, model: was.conn.source === 'custom' ? was.conn.model : undefined, extra: was.extra, fresh: true });
  }
  await settled();
  // 存着的是默认模型，正在用的可能是另选的
  if (was.model && !sameModel(currentModel(), was.model)) await withoutModelGuard(() => setModel(was.model!));
}
/** 试的那个来源原来填着什么。现在没在用它，也要放回去：下次换到它时还是原来那个 */
type Aside = { source: string; key: string; url?: string; model?: string; extra: Record<string, string>; /** 请求头配哪台服务器 */ home?: string; state?: Any };
const aside = (source: string): Aside => ({ source, key: keysOf(source).find((k) => k.active)?.id ?? '', extra: extras(source), home: settings().apiHeaderAt?.[source],
  ...(source === 'custom' ? { url: String(oai().custom_url ?? ''), model: String(oai().custom_model ?? ''), state: bound() && structuredClone(bound()) } : ENDPOINTS[source] ? { url: urlNow(source) } : {}) });
async function putAside(a: Aside): Promise<void> {
  const key = keyField(a.source)?.key;
  if (key && a.key && keysOf(a.source).some((k) => k.id === a.key && !k.active)) await quietRotate(key, a.key);
  setExtras(a.extra, a.source);
  const homes = (settings().apiHeaderAt ??= {});
  if (a.home) homes[a.source] = a.home; else delete homes[a.source];
  saveSettings();
  if (ENDPOINTS[a.source]) putSite(a.source, a.url ?? '');
  if (a.source !== 'custom') { flush(); return; }
  put('#custom_api_url_text', a.url ?? '', 'input');
  put('#custom_model_id', a.model ?? '', 'input');
  if (a.state && oai().custom_provider_state) oai().custom_provider_state.active = a.state;
  flush();
}
/** 没连上的那一次新加进酒馆的密钥和代理预设。不清掉的话，每试一次就多一条 */
type Tried = { key?: string; ids: string[]; proxies: string[]; /** 试之前那个来源填着什么 */ old?: Aside };
let tried: Tried | null = null;
/** 正在一步步换地址和来源：中途「来源 + 地址」还不是一对，不能记 */
let trying = 0;
/**
 * 没连上的那一次，玩家后来自己在原版界面里改好、连上了：那把密钥和代理在用，不再算试错的。
 * sent = 用它发了消息：有的中转读不到模型列表，酒馆一直显示没验证，也算在用。
 */
function claimTried(sent = false): void {
  if (!tried || trying || (!sent && (!apiConnected() || connState().unchecked))) return;
  const c = liveConn();
  if (tried.ids.includes(c.key) || tried.proxies.includes(c.proxy)) tried = null;
}
/** 酒馆删完密钥会把状态改成「未连接」，又不重新连接：删完的人要接着连 */
async function dropKeys(was: Tried): Promise<void> {
  const s = settings();
  const used = new Set([...rawProfiles().flatMap((p) => [p['secret-id'], p['custom-connection']?.credential?.id]), (s.baseline?.items.model?.before as ModelChoice | null)?.at?.key, s.beforePresetApi?.was.at?.key]);
  const on = liveConn().key;
  for (const id of was.key ? was.ids : []) if (!used.has(id) && id !== on) await secretsMod?.deleteSecret?.(was.key, id);
  was.ids = was.ids.filter((id) => id === on);
}
/** 清掉上一次试的。它的来源现在没在用：先放回原来的地址和密钥，不然删完密钥，酒馆会拿剩下的一把去配试的那个地址 */
async function dropLast(last: Tried, source: string): Promise<void> {
  if (last.old && last.old.source !== source) try { await putAside(last.old); } catch (e) { console.warn('[RedBird] could not restore the other source', e); }
  await dropKeys(last);
  dropProxies(last);
}
/** 前面几步会让酒馆显示「未连接」：接着连上 */
async function stayOn(): Promise<void> { await wait(150); if (!connecting.value && !apiConnected()) reconnect(); await settled(); }
function dropProxies(was: Tried): void {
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
  claimTried();
  trying++;
  try { return await attempt(d); } finally { trying--; }
}
async function attempt(d: Draft): Promise<{ ok: boolean; back: string; why: string }> {
  keepRelay(); // 要在数代理预设以前：它存下的不是这次试出来的
  const was = spot();
  const key = keyField(d.source)?.key;
  const ids: string[] = []; // 只清这次自己存进去的：连接的几秒里，别处也可能加了密钥
  const hadProxy = new Set((loaded.openai?.proxies ?? []).map((x: Any) => x.name));
  const old = aside(d.source);
  let why = '';
  let ok = false;
  try { await connect(d, (id) => ids.push(id)); ok = await settled(); } catch (e) { console.warn('[RedBird] could not connect', e); why = nativeError(); }
  // 「自定义」连不上时，酒馆也说能用，只是没读到模型列表。有的 API 本来就不给列表，分不出来，问玩家
  if (ok && d.source === 'custom' && (connState().unchecked || !stModelList('custom').length)) {
    ok = !!await confirmBox(t('没有读到模型列表'), t('无法确认地址和密钥是否正确。仍然使用这个 API 吗？'), null, t('仍然使用'));
    if (!ok) why = t('没有读到模型列表，无法确认地址和密钥是否正确。');
  }
  if (ok) {
    // 「自定义」换了地址，模型名还是上一个 API 的：有列表就选第一个（别的来源酒馆自己会这样选），没有列表就空着，让玩家选
    if (d.source === 'custom' && d.model === undefined) {
      const list = stModelList('custom');
      const moved = was.conn.source !== 'custom' || cleanUrl(was.conn.url) !== cleanUrl(d.url);
      if (oai().custom_model && (list.length ? !list.some((m) => m.id === oai().custom_model) : moved)) put('#custom_model_id', list[0]?.id ?? '', 'input');
      else if (!oai().custom_model && list.length) put('#custom_model_id', list[0].id, 'input');
    }
    // 上一次没连上留下的，到这里才用不着了（换回去时可能还要用）
    if (tried) {
      const last = tried;
      tried = null;
      await dropLast(last, d.source);
      await stayOn();
    }
    return { ok, back: '', why };
  }
  why ||= nativeError();
  const made: Tried = { old, key, ids, proxies: (loaded.openai?.proxies ?? []).map((x: Any) => String(x.name)).filter((n: string) => !hadProxy.has(n)) };
  if (!was.on) {
    // 上一次留下的先清掉，这一次的留着
    if (tried) { if (tried.old?.source === d.source) made.old = tried.old; await dropLast(tried, d.source); }
    tried = made;
    lastFailed.value = true;
    return { ok, back: '', why };
  }
  // 先把试的那个来源放回原样，再连原来的 API：改「自定义」的地址会让酒馆断开连接
  if (was.main !== 'openai' || was.conn.source !== d.source) try { await putAside(old); } catch (e) { console.warn('[RedBird] could not restore the other source', e); }
  try {
    await backTo(was);
    // 换回去的来源用不到代理时，刚填的假地址还选着：也选回原来的。这时来源已经换回来了，不会拿密钥去连错的地址
    if (proxyNow() !== was.conn.proxy && [...$id<HTMLSelectElement>('openai_proxy_preset')?.options ?? []].some((o) => o.value === was.conn.proxy)) { put('#openai_proxy_preset', was.conn.proxy, 'change'); await settled(); }
  } catch (e) { console.warn('[RedBird] could not go back to the previous API', e); }
  await dropKeys(made);
  dropProxies(made);
  await stayOn();
  bump();
  return { ok, back: isSpot(was) ? rawOf(was.id)?.name ?? (was.main === 'openai' ? (was.conn.source === 'custom' || viaProxy(was.conn) ? hostOf(was.conn.url) : '') || sourceLabel(was.conn.source) : typeLabel(was.main)) : '', why };
}

// -------------------------------------------------- 绑定：哪个 API ---

/** 一条记录连的是哪里：存着的配置，或者没保存时记下的地址和密钥。都没有 = 说不准 */
function whereOf(m: ModelChoice): Where {
  const p = rawOf(m.profile);
  if (p) return whereIs(p);
  return m.at ? { source: m.source, url: m.at.url, key: keyOf(m.source, m.at.key), proxy: m.at.proxy } : { source: m.source };
}
const whereIs = (p: Any): Where => whereSaved(savedConn(p, ctx().CONNECT_API_MAP), proxyList());
/** 来源和地址已经是这一份的了（密钥可能还没选对：打开来编辑的）。代理预设删掉了的，不知道它的地址，不算 */
export const isOpen = (id: string): boolean => { const p = rawOf(id); if (!p || ctx().mainApi !== 'openai') return false; const w = whereIs(p); return !!w.source && !(viaProxy(w) && !w.url) && sameConn({ source: w.source, url: w.url }, liveConn()); };
/** 这一份自己存着的地址和密钥。没记的、密钥已经删掉的是空的 */
export function savedPair(id: string): Pair | null {
  const p = rawOf(id);
  const w = p && whereIs(p);
  return w?.source ? { source: w.source, url: w.url ?? '', key: keysOf(w.source).some((k) => k.id === w.key) ? w.key! : '' } : null;
}
/** 记着的那份配置已经删掉，也没记下地址：「自定义」就不知道是哪里了 */
const lost = (m: ModelChoice): boolean => !!m.profile && !m.at && m.source === 'custom' && !rawOf(m.profile);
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
  const there = () => sameConn(whereOf(m), liveConn());
  if (rawOf(m.profile)) return there() && ctx().mainApi === 'openai' ? true : await useProfile(String(m.profile), { apiOnly: true }) && there();
  if (lost(m)) return false;
  if (!m.at || there()) return true;
  keepRelay();
  if (viaProxy({ source: m.source, proxy: m.at.proxy }) && !proxyUrl(m.at.proxy)) return false; // 代理预设删掉了，密钥也没了
  const keys = keysOf(m.source);
  // 1.20 的「自定义」可以用别的来源的密钥
  if (m.at.key && !(m.source === 'custom' ? secretKeyOf(m.at.key) : keys.some((k) => k.id === m.at!.key))) return false;
  if (ownForm(m.source)) {
    const key = keyField(m.source)?.key;
    try { if (key && m.at.key && !keys.find((k) => k.id === m.at!.key)?.active) await quietRotate(key, m.at.key); } catch (e) { console.warn('[RedBird] the key could not be selected', e); return false; }
    trying++;
    try {
      route(m.source, m.at.url ?? '', { proxy: m.at.proxy });
      if (m.at.x) setExtras(m.at.x, m.source);
      if (sourceNow() !== m.source) useSource(m.source); else reconnect();
    } finally { trying--; }
    await settled();
    return there();
  }
  try { await connect({ source: m.source, url: m.at.url, keyId: m.at.key, newKey: '', model: m.source === 'custom' ? m.model : undefined, extra: m.at.x, proxy: m.at.proxy, fresh: true }); } catch (e) { console.warn('[RedBird] could not switch the API', e); return false; }
  return there();
}

/**
 * 密钥删掉了、没记密钥的那一份：酒馆换不过去。把它的来源和地址摆出来，让玩家在表单里重新选密钥，这时不连接。
 */
/** 这一份自己存着的附加参数。没存的是 undefined */
function savedExtras(p: Any, w: Where): Record<string, string> | undefined {
  // 代理已经删掉、或者没记走不走代理，只能换到官方：给那台服务器的请求头不能带过去
  if (canProxy(w.source) && !w.url) return undefined;
  const set = p['custom-connection']?.settings;
  if (set) return Object.fromEntries(EXTRAS.map((k) => [k, String(set[k] ?? '')]));
  // 别的来源的附加参数，酒馆存成一段 JSON
  if (w.source !== 'custom' && p['additional-parameters']) try { return JSON.parse(p['additional-parameters']); } catch { /* 读不出来就不带 */ }
  return undefined;
}
export async function openForEdit(id: string): Promise<void> {
  const p = rawOf(id);
  if (!p) return;
  const c = savedConn(p, ctx().CONNECT_API_MAP);
  if (!c.source) return; // 文本补全：选中了它，「更新」会把现在的连接存进去
  dropTyped(keyField(c.source)?.key);
  const own = savedExtras(p, whereIs(p));
  if (c.source === 'custom') {
    if (!bound()) await noKey();
    swapHeaders('custom', c.url ?? '');
    if (own) setExtras(own);
    put('#custom_api_url_text', c.url ?? '', 'input');
    flush();
  }
  trying++;
  try {
    // 换过去会马上连：代理、地区、请求头先换成它的。说不准是哪里的，摆出官方地址让玩家填
    // 两个站密钥不通用的（不走代理的），站不换：启用着的密钥会发到另一个站。表单会摆出它存的站，选好密钥再一起换
    if (c.source !== 'custom' && (canProxy(c.source) || !sitesOf(c.source))) { keepRelay(); route(c.source, whereIs(p).url ?? '', { proxy: c.proxy, quiet: !!own }); if (own) setExtras(own, c.source); }
    if (sourceNow() !== c.source) useSource(c.source);
  } finally { trying--; }
  store().selectedProfile = id;
  syncSelect(); saveSettings();
  await settled();
  bump();
}

/** 删掉的那份配置还被记着（离开角色卡、换走预设时要换回它）：改成记它的地址和密钥编号 */
function unlink(p: Any): void {
  const w = whereIs(p);
  if (!w.source) return;
  const x = savedExtras(p, w);
  const swap = (m: Any) => (m?.profile === p.id ? { ...m, profile: null, at: { url: w.url ?? OFFICIAL_URL[w.source] ?? '', key: w.key ?? '', ...(w.proxy ? { proxy: w.proxy } : {}), ...(x ? { x } : {}) } } : m);
  const s = settings();
  const it = s.baseline?.items.model;
  if (it) { it.before = swap(it.before); it.after = swap(it.after); }
  if (s.beforePresetApi) s.beforePresetApi = { was: swap(s.beforePresetApi.was), own: swap(s.beforePresetApi.own) };
}

/** 这个地址以前填过的密钥：说好的那个代理预设，现在用着的代理，或者酒馆存着的别的预设 */
const proxyPass = (url: string, name?: string): string => (name && cleanUrl(proxyUrl(name)) === cleanUrl(url) ? String((loaded.openai?.proxies ?? []).find((p: Any) => p.name === name)?.password ?? '') : sameProxy(url) ? String(oai().proxy_password ?? '') : String((loaded.openai?.proxies ?? []).find((p: Any) => p.name !== 'None' && cleanUrl(String(p.url ?? '')) === cleanUrl(url))?.password ?? ''));
export const proxyPassKnown = (url: string): boolean => !!proxyPass(url);
/** 现在用的代理就是这个地址：没填新密钥时接着用原来那把 */
export const sameProxy = (url: string): boolean => !!oai().reverse_proxy && cleanUrl(String(oai().reverse_proxy)) === cleanUrl(url);

/** 换来源以前，先换好代理、地区和请求头。地址空着 = 官方。返回酒馆会不会自己连接。要在 trying 里叫：中途「来源 + 地址」还不是一对 */
function route(source: string, url: string, { proxy, password = '', quiet = false }: { proxy?: string; password?: string; quiet?: boolean } = {}): boolean {
  // 说好的那个代理预设还在，就用它：它填的可能就是官方地址，只是另一把密钥
  const named = !!url && viaProxy({ source, proxy }) && cleanUrl(proxyUrl(proxy)) === cleanUrl(url);
  const relay = named || isRelay(source, url);
  swapHeaders(source, url || (canProxy(source) ? OFFICIAL_URL[source] : '') || urlNow(source), { quiet });
  if (!relay) putSite(source, url);
  return canProxy(source) && setProxy(relay ? { url: cleanUrl(url), password: password || proxyPass(url, proxy), name: proxy } : null);
}

/**
 * 酒馆靠名叫 None 的预设清掉代理。它能被玩家删掉，也能被写进地址（填好代理没改名字就保存），那样代理都清不掉。
 * 删掉的补回来；写进了地址的，把地址挪到一个有名字的预设里，原来记着 None 的配置跟着改成它，连的还是同一个代理。
 */
function ensureNoProxy(): void {
  const list: ProxyPreset[] | undefined = loaded.openai?.proxies;
  const sel = $id<HTMLSelectElement>('openai_proxy_preset');
  if (!list || !sel) return;
  let none = list.find((p) => p.name === 'None');
  if (!none) list.unshift(none = { name: 'None', url: '', password: '' });
  if (none.url) {
    const { name, exists } = proxyFor(none.url, String(none.password ?? ''), list);
    // 整个改名，不是另存一份：正选着它的，改完还是选着
    if (!exists) {
      none.name = name;
      for (const o of sel.options) if (o.value === 'None') { o.value = name; o.textContent = name; }
      if (proxyPicked() === name) window.jQuery?.('#openai_reverse_proxy_name').val(name);
      list.unshift({ name: 'None', url: '', password: '' });
    } else Object.assign(none, { url: '', password: '' });
    for (const p of rawProfiles()) if (p.proxy === 'None' && canProxy(savedConn(p, ctx().CONNECT_API_MAP).source)) p.proxy = name;
    saveSettings();
  }
  if (![...sel.options].some((o) => o.value === 'None')) sel.add(new Option('None', 'None'), 0);
}
/** 把一个代理存进酒馆的列表，不选它。已经有一样的就用那个 */
function addProxy(url: string, password: string): string {
  const { name, exists } = proxyFor(url, password, proxyList());
  if (!exists) { proxyList().push({ name, url, password }); $id<HTMLSelectElement>('openai_proxy_preset')?.add(new Option(name, name)); ctx().saveSettingsDebounced(); }
  return name;
}
/** 换 API 以前叫：手填的、没存过的代理，换走以后密码就没有了，先存下来 */
function keepRelay(): void {
  ensureNoProxy();
  const url = String(oai().reverse_proxy ?? '');
  if (url) addProxy(url, String(oai().proxy_password ?? ''));
}
function setProxy(want: { url: string; password: string; name?: string } | null): boolean {
  if (!want) { if (!oai().reverse_proxy && proxyPicked() === 'None') return false; ensureNoProxy(); put('#openai_proxy_preset', 'None', 'change'); return true; }
  const list = proxyList();
  const known = list.some((p) => p.name === want.name && p.name !== 'None' && cleanUrl(String(p.url ?? '')) === cleanUrl(want.url) && String(p.password ?? '') === want.password);
  const { name, exists } = known ? { name: want.name!, exists: true } : proxyFor(want.url, want.password, list);
  if (exists) { if (proxyPicked() === name && proxyNow() === name) return false; put('#openai_proxy_preset', name, 'change'); return true; }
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

export const bump = (): void => {
  claimTried();
  if (!switching.peek() && !trying) { noteHome(); noteKey(); }
  apiTick.value = apiTick.peek() + 1;
};

export async function installApiBridge(): Promise<void> {
  const { eventSource: es, eventTypes: et } = ctx();
  for (const k of ['ONLINE_STATUS_CHANGED', 'CHATCOMPLETION_MODEL_CHANGED', 'CHATCOMPLETION_SOURCE_CHANGED', 'MAIN_API_CHANGED', 'CONNECTION_PROFILE_LOADED', 'CONNECTION_PROFILE_CREATED',
    'CONNECTION_PROFILE_UPDATED', 'SECRET_WRITTEN', 'SECRET_ROTATED', 'SECRET_DELETED', 'SECRET_EDITED', 'OAI_PRESET_CHANGED_AFTER', 'CUSTOM_CONNECTION_CHANGED', 'SETTINGS_UPDATED']) if (et?.[k]) es.on(et[k], bump);
  if (et?.CHAT_COMPLETION_SETTINGS_READY) es.on(et.CHAT_COMPLETION_SETTINGS_READY, () => claimTried(true));
  if (et?.CONNECTION_PROFILE_DELETED) es.on(et.CONNECTION_PROFILE_DELETED, (p: Any) => { if (p?.id) unlink(p); bump(); });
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
    now: () => { const id = liveId(); if (id) return { profile: id }; const c = liveConn(); return { profile: null, at: { url: c.url, key: viaProxy(c) || keyStray(c.source) ? '' : c.key, ...(canProxy(c.source) ? { proxy: c.proxy } : {}) } }; },
    same: (a, b) => !lost(a) && !lost(b) && sameConn(whereOf(a), whereOf(b)),
    extra: (source) => { const x = extras(source); return Object.values(x).some(Boolean) ? x : undefined; },
    go: goTo,
    name: (id) => String(rawOf(id)?.name ?? ''),
  });
  secretsMod = await stModule('/scripts/secrets.js');
  tgInputs = (await stModule('/scripts/textgen-settings.js').catch(() => null))?.SERVER_INPUTS ?? {};
  bump();
}
