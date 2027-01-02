/**
 * API 面板里和界面无关的判断：一份连接配置（酒馆的 Connection Profile）连的是哪里、用什么模型，
 * 和现在用的差在哪，存的密钥还在不在。只读酒馆已经存着的数据，不另外记东西。
 */
type Any = any;

/** 官方来源的地址。酒馆里写死在服务器上，页面上不显示；和酒馆 src/endpoints/backends/chat-completions.js 里的一致 */
export const OFFICIAL_URL: Record<string, string> = {
  openai: 'https://api.openai.com/v1', claude: 'https://api.anthropic.com/v1', makersuite: 'https://generativelanguage.googleapis.com',
  openrouter: 'https://openrouter.ai/api/v1', deepseek: 'https://api.deepseek.com/beta', mistralai: 'https://api.mistral.ai/v1', xai: 'https://api.x.ai/v1',
  moonshot: 'https://api.moonshot.ai/v1', groq: 'https://api.groq.com/openai/v1', cohere: 'https://api.cohere.ai/v2', perplexity: 'https://api.perplexity.ai',
  ai21: 'https://api.ai21.com/studio/v1', chutes: 'https://llm.chutes.ai/v1', electronhub: 'https://api.electronhub.ai/v1', nanogpt: 'https://nano-gpt.com/api/v1',
  aimlapi: 'https://api.aimlapi.com/v1', fireworks: 'https://api.fireworks.ai/inference/v1',
};
/** 官方来源里，酒馆允许换地址的（酒馆叫「反向代理」）。换了地址，用的是填在代理里的密钥，不是存着的官方密钥 */
export const PROXY_SOURCES = ['openai', 'claude', 'makersuite', 'deepseek', 'mistralai', 'xai', 'moonshot'];
/** 酒馆里也能走代理、但红鸟的表单里没有代理可填的：能换过去，代理要在原版界面里改 */
export const PROXY_NATIVE = ['zai', 'vertexai'];
export const canProxy = (source: string): boolean => PROXY_SOURCES.includes(source) || PROXY_NATIVE.includes(source);

/** 有两个官方地址可选的来源。酒馆存的是 cn、global 这种短名字，不是地址 */
export const SITE_URLS: Record<string, Record<string, string>> = {
  siliconflow: { cn: 'https://api.siliconflow.cn/v1', global: 'https://api.siliconflow.com/v1' },
  minimax: { cn: 'https://api.minimaxi.com/v1', global: 'https://api.minimax.io/v1' },
  zai: { common: 'https://api.z.ai/api/paas/v4', coding: 'https://api.z.ai/api/coding/paas/v4' },
};

export const cleanUrl = (u: string): string => u.trim().replace(/\/+$/, '');

/** 地址里给人看的那一段：api.example.com、192.168.1.20:5001。不是地址就原样返回 */
export function hostOf(url: string | undefined): string {
  const u = String(url ?? '').trim();
  try { return new URL(u).host || u; } catch { return u; }
}
/** 两个地址是不是同一台服务器。填错、填空的不算同一台 */
export function sameHost(a: string, b: string): boolean {
  try { return new URL(a.trim()).origin === new URL(b.trim()).origin; } catch { return false; }
}
export const validUrl = (u: string): boolean => { try { return /^https?:$/.test(new URL(u.trim()).protocol); } catch { return false; } };
/** 自己电脑、家里网络里的地址：多半不用密钥 */
export function isLocal(url: string): boolean {
  let h = '';
  try { h = new URL(url.trim()).hostname; } catch { return false; }
  return h === 'localhost' || h === '[::1]' || h.endsWith('.local') || (/^\d+(\.\d+){3}$/.test(h) && /^(127|10)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(h));
}

/**
 * 这些来源，酒馆存的不是地址，是端点的名字（Vertex AI 是地区）。在这里统一换成真的地址，
 * 存着的、现在的、要换过去的都查这一张表，比较和请求头都按地址来。
 * fallback = 没选过时酒馆用的。
 */
export interface Endpoint { /** 酒馆设置里的字段，也是输入框的 id */ field: string; fallback: string; url: (name: string) => string | undefined; name: (url: string) => string | undefined }
const listed = (field: string, fallback: string, urls: Record<string, string>): Endpoint => ({ field, fallback, url: (n) => urls[n], name: (u) => Object.keys(urls).find((k) => cleanUrl(urls[k]) === cleanUrl(u)) });
export const ENDPOINTS: Record<string, Endpoint> = {
  siliconflow: listed('siliconflow_endpoint', 'global', SITE_URLS.siliconflow),
  minimax: listed('minimax_endpoint', 'global', SITE_URLS.minimax),
  zai: listed('zai_endpoint', 'common', SITE_URLS.zai),
  pollinations: listed('pollinations_endpoint', 'authenticated', { authenticated: 'https://gen.pollinations.ai/v1', anonymous: 'https://text.pollinations.ai/v1' }),
  vertexai: { field: 'vertexai_region', fallback: 'us-central1', url: (r) => `https://${r === 'global' ? '' : `${r}-`}aiplatform.googleapis.com`,
    name: (u) => { const m = /^https:\/\/(?:([a-z0-9-]+)-)?aiplatform\.googleapis\.com$/.exec(cleanUrl(u)); return m ? m[1] ?? 'global' : undefined; } },
};

/** 这个地址不用密钥：酒馆不会把存着的密钥带过去 */
export const keyless = (source: string, url: string): boolean => source === 'pollinations' && ENDPOINTS.pollinations.name(url) === 'anonymous';

export interface SavedConn { /** 聊天补全的来源；别的 API 类型是空的 */ source: string; url?: string; model?: string; key?: string; proxy?: string }

const str0 = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
/** 一份配置里存的连接。没存的、玩家选了不存的，都是 undefined */
export function savedConn(p: Any, apiMap: Any): SavedConn {
  const snap = p?.['custom-connection'];
  const api = String(p?.api ?? '');
  const entry = apiMap?.[api];
  const source = p?.mode === 'tc' ? '' : String(entry?.source ?? (entry && entry.selected !== 'openai' ? '' : api));
  const set = snap?.settings;
  // 别的官方来源地址是固定的。从「自定义」改成它们时，酒馆会把原来的地址留在配置里，不能当真
  const at = str0(p?.['api-url']);
  const end = ENDPOINTS[source];
  const url = end ? at && end.url(at) : !source || source === 'custom' ? at : undefined;
  const key = snap?.credential?.id ?? p?.['secret-id'];
  const str = str0;
  // 1.20 里玩家选了「不存连接」：旧格式的地址、密钥、模型还留着，酒馆不用它们
  if (snap?.excluded === true) return { source, url: undefined, model: undefined, key: undefined };
  return { source, url: str(set?.custom_url) ?? url, model: str(set?.custom_model) ?? str(p?.model), key: str(key),
    // 酒馆存配置时，不管什么来源都记下当时选着的代理；用不上代理的来源不能算
    proxy: canProxy(source) ? str(p?.proxy) : undefined };
}

/** 走酒馆「代理」的：密钥在代理里，不看存着的密钥 */
export const viaProxy = (s: { source: string; proxy?: string }): boolean => canProxy(s.source) && !!s.proxy && s.proxy !== 'None';

/** 酒馆连这些来源时不读模型列表，用页面上自带的 */
const NO_LIST = ['claude', 'ai21', 'vertexai', 'perplexity', 'zai', 'minimax', 'azure_openai', 'workers_ai'];
/**
 * 读一个 API 的模型列表时发给酒馆服务器的内容（和酒馆连接时发的一样）。不换现在的连接。读不了的是 null。
 * 地址和密钥一定来自同一个 API：没记密钥的自定义地址，写一个不存在的编号，不然酒馆会拿当前启用的那把发过去。
 */
export function listRequest(s: SavedConn, snap: Any, proxies: ProxyPreset[]): Record<string, unknown> | null {
  if (!s.source || s.source.includes(':') || NO_LIST.includes(s.source)) return null;
  const body: Record<string, unknown> = { chat_completion_source: s.source, secret_id: s.key };
  if (s.source === 'custom') {
    if (!validUrl(s.url ?? '') || snap?.models?.mode === 'manual') return null;
    Object.assign(body, { custom_url: s.url, secret_id: s.key || 'none' });
    if (snap?.settings?.custom_include_headers) body.custom_include_headers = snap.settings.custom_include_headers;
    if (snap?.version === 1 && snap.auth && snap.credential) body.custom_auth = { version: 1, auth: snap.auth, credential: snap.credential };
    return body;
  }
  const end = ENDPOINTS[s.source];
  if (end) {
    const at = s.url && end.name(s.url);
    if (!at || (!s.key && at !== 'anonymous')) return null; // 没记是哪个站、哪把密钥：两个站的密钥不通用
    body[end.field] = at;
  }
  if (viaProxy(s)) {
    const p = proxies.find((x) => x.name === s.proxy);
    if (!p || !validUrl(p.url ?? '')) return null;
    Object.assign(body, { reverse_proxy: p.url, proxy_password: p.password ?? '', secret_id: 'none' });
  }
  return body;
}
/** 酒馆返回的模型列表，按名字排好、去掉重复的。没读到是 null */
export function listOf(r: Any): { id: string; label: string }[] | null {
  const data = Array.isArray(r?.data) ? r.data : Array.isArray(r?.models) ? r.models.map((m: Any) => ({ id: m?.name, name: m?.name })) : null;
  if (!data || r.error) return null;
  const seen = new Map<string, string>();
  for (const m of data) { const id = String(m?.id ?? ''); if (id && !seen.has(id)) seen.set(id, String(m.name || id)); }
  return [...seen].map(([id, label]) => ({ id, label })).sort((a, b) => a.id.localeCompare(b.id));
}

export interface LiveConn { source: string; url: string; model: string; key: string; /** 用着哪个代理预设，'None' = 不走代理 */ proxy: string }

/** 配置里存的密钥已经被删掉了。secrets 是酒馆的密钥列表（没读到就不判断） */
export function keyGone(s: SavedConn, secrets: Any): boolean {
  if (!s.key || viaProxy(s) || !secrets || typeof secrets !== 'object' || !Object.keys(secrets).length) return false;
  return !Object.values(secrets).some((list) => Array.isArray(list) && list.some((x: Any) => x?.id === s.key));
}

export interface ProxyPreset { name: string; url: string; password: string }
/**
 * 改过的官方地址要存成酒馆的「代理预设」，不然连接配置记不住它。一样的已经有了就用那个；
 * 名字用地址，重名就加 (2)：不能改已有的那个，别的配置可能在用。
 */
export function proxyFor(url: string, password: string, have: ProxyPreset[]): { name: string; exists: boolean } {
  const u = cleanUrl(url);
  const same = have.find((p) => p.name !== 'None' && cleanUrl(p.url ?? '') === u && (p.password ?? '') === password);
  if (same) return { name: same.name, exists: true };
  const base = hostOf(u) || u;
  let name = base;
  for (let i = 2; have.some((p) => p.name === name); i++) name = `${base} (${i})`;
  return { name, exists: false };
}

/** proxy：走的是酒馆的哪个代理预设，'None' = 不走。用不上代理的来源不看它 */
export interface Where { source: string; url?: string; key?: string; proxy?: string }
/**
 * 一份配置连的是哪里。有代理预设就看预设的地址，密钥在预设里。
 * url 空着 = 说不准（没记，或者记着的代理预设已经删掉；删掉的还留着它的名字，所以不会被当成现在这个）。
 */
export function whereSaved(c: SavedConn, proxies: ProxyPreset[]): Where {
  const proxy = c.proxy ?? (PROXY_NATIVE.includes(c.source) ? 'None' : undefined);
  // 玩家也可能没改名字就点了保存：地址会存进 None 里
  const url = canProxy(c.source) && c.proxy ? proxies.find((p) => p.name === c.proxy)?.url || undefined : undefined;
  if (url || viaProxy(c)) return { source: c.source, url, proxy };
  return { source: c.source, key: c.key, url: c.url ?? (proxy === 'None' ? OFFICIAL_URL[c.source] || undefined : undefined), proxy };
}
/**
 * 两处连的是不是同一个 API：来源、地址、密钥都一样。有一边没记的项（undefined）不比；空字符串是「没有」，要比。
 * 全工具箱只用这一个来比：现在的（liveConn）、存着的（whereSaved）、记下来要换回去的，都先变成 Where。
 * 走代理的，密钥在代理预设里：同一个地址可以有两个预设、两把密钥，所以比的是哪个预设。
 */
export function sameConn(a: Where, b: Where): boolean {
  if (a.source !== b.source) return false;
  if (canProxy(a.source) && a.proxy !== undefined && b.proxy !== undefined && a.proxy !== b.proxy) return false;
  if (a.url !== undefined && b.url !== undefined && cleanUrl(a.url) !== cleanUrl(b.url)) return false;
  // 走代理时，酒馆不看存着的官方密钥
  return viaProxy(a) || viaProxy(b) || a.key === undefined || b.key === undefined || a.key === b.key;
}

/** 一个地址和它的密钥：总是一起取。各取一处，会把一个 API 的密钥发给另一台服务器 */
export interface Pair { source: string; url: string; key: string }
/** 这个地址配哪把密钥：只认成对记着的，排在前面的优先。都对不上就空着，让玩家自己选 */
export function keyAt(source: string, url: string, pairs: (Pair | undefined)[]): string {
  return pairs.find((p) => p?.source === source && (sameHost(p.url, url) || cleanUrl(p.url) === cleanUrl(url)))?.key ?? '';
}

/** 列表的顺序：当前的、全局的排最前，其余照酒馆存的顺序 */
export function orderApis<T extends { id: string }>(list: T[], now: string, global: string): T[] {
  const first = [now, global].filter((id, i, a) => id && a.indexOf(id) === i).flatMap((id) => list.filter((x) => x.id === id));
  return [...first, ...list.filter((x) => !first.includes(x))];
}

/** 不重名的名字：已经有了就加 (2) */
export function freeName(base: string, have: string[]): string {
  let out = base;
  for (let i = 2; have.includes(out); i++) out = `${base} (${i})`;
  return out;
}
