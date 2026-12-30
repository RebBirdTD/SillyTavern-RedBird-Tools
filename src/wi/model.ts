/**
 * 红鸟版世界书编辑器的数据部分：条目长什么样、怎么筛选 / 搜索 / 排序、批量改。
 * 不碰酒馆，也不碰界面，方便写测试。数据就是酒馆世界书文件里的 entries（酒馆的缓存对象本身），
 * 这里的函数直接改它，改完由调用方用酒馆的 saveWorldInfo 存。
 */
import { t } from '../i18n/i18n';

export interface WiEntry {
  uid: number;
  key: string[];
  keysecondary?: string[];
  comment: string;
  content: string;
  constant: boolean;
  vectorized: boolean;
  disable: boolean;
  order: number;
  position: number;
  depth: number;
  role: number;
  probability: number;
  useProbability: boolean;
  outletName?: string;
  displayIndex?: number;
  [k: string]: unknown;
}

export interface WiData { entries: Record<string, WiEntry>; [k: string]: unknown }

/** 酒馆的插入位置编号（world_info_position）。 */
export const POS = { before: 0, after: 1, anTop: 2, anBottom: 3, atDepth: 4, emTop: 5, emBottom: 6, outlet: 7 } as const;
/** 按深度插入时的角色（extension_prompt_roles）。 */
export const ROLE = { system: 0, user: 1, assistant: 2 } as const;

export type Trigger = 'constant' | 'keyword' | 'vector';

export function triggerOf(e: WiEntry): Trigger {
  if (e.constant) return 'constant';
  if (e.vectorized) return 'vector';
  return 'keyword';
}

export function setTrigger(e: WiEntry, v: Trigger): void {
  e.constant = v === 'constant';
  e.vectorized = v === 'vector';
}

export function roleLabel(role: number): string {
  return role === ROLE.user ? t('用户') : role === ROLE.assistant ? 'AI' : t('系统');
}

/** 不带深度的位置名（菜单里用）。 */
export function positionName(pos: number): string {
  switch (pos) {
    case POS.before: return t('角色定义前');
    case POS.after: return t('角色定义后');
    case POS.anTop: return t('作者注释前');
    case POS.anBottom: return t('作者注释后');
    case POS.emTop: return t('示例消息前');
    case POS.emBottom: return t('示例消息后');
    case POS.atDepth: return t('按深度插入');
    case POS.outlet: return t('出口');
    default: return t('位置 {n}', { n: pos });
  }
}

/** 一行里显示的位置：按深度插入写「深度 4（系统）」，出口写出口名。 */
export function positionLabel(e: Pick<WiEntry, 'position' | 'depth' | 'role' | 'outletName'>): string {
  if (e.position === POS.atDepth) return t('深度 {n}（{role}）', { n: e.depth ?? 4, role: roleLabel(e.role ?? 0) });
  if (e.position === POS.outlet) return e.outletName ? t('出口：{name}', { name: e.outletName }) : t('出口');
  return positionName(e.position);
}

/** 插入位置菜单的选项（按深度插入分成三个角色）。 */
export interface PosChoice { position: number; role?: number; label: string }
export function positionChoices(): PosChoice[] {
  return [
    { position: POS.before, label: positionName(POS.before) },
    { position: POS.after, label: positionName(POS.after) },
    { position: POS.emTop, label: positionName(POS.emTop) },
    { position: POS.emBottom, label: positionName(POS.emBottom) },
    { position: POS.anTop, label: positionName(POS.anTop) },
    { position: POS.anBottom, label: positionName(POS.anBottom) },
    { position: POS.atDepth, role: ROLE.system, label: t('按深度插入（{role}）', { role: roleLabel(ROLE.system) }) },
    { position: POS.atDepth, role: ROLE.user, label: t('按深度插入（{role}）', { role: roleLabel(ROLE.user) }) },
    { position: POS.atDepth, role: ROLE.assistant, label: t('按深度插入（{role}）', { role: roleLabel(ROLE.assistant) }) },
  ];
}

export function samePos(e: WiEntry, c: PosChoice): boolean {
  return e.position === c.position && (c.role === undefined || (e.role ?? 0) === c.role);
}

/** 标题：没写标题就用前几个关键字，再没有就写「未命名」。 */
export function titleOf(e: WiEntry): string {
  const c = String(e.comment ?? '').trim();
  if (c) return c;
  const k = (e.key ?? []).map((s) => String(s).trim()).filter(Boolean);
  return k.length ? k.slice(0, 3).join(', ') : t('未命名条目');
}

export function keysText(e: WiEntry): string {
  return (e.key ?? []).map((s) => String(s).trim()).filter(Boolean).join(', ');
}

/** 触发概率：没开「使用概率」或是 100 都当 100。 */
export function chance(e: WiEntry): number {
  if (e.useProbability === false) return 100;
  const p = Number(e.probability);
  return Number.isFinite(p) ? p : 100;
}

export type Filter = 'all' | 'on' | 'off' | 'constant' | 'keyword' | 'vector';
export const FILTERS: Filter[] = ['all', 'on', 'off', 'constant', 'keyword', 'vector'];
export function filterLabel(f: Filter): string {
  return { all: t('全部'), on: t('已开启'), off: t('已关闭'), constant: t('常驻'), keyword: t('关键字'), vector: t('向量') }[f];
}

export type Sort = 'custom' | 'order' | 'order-asc' | 'title' | 'title-desc' | 'long' | 'short' | 'depth' | 'depth-asc' | 'chance' | 'chance-asc' | 'newest' | 'oldest';
export const SORTS: Sort[] = ['custom', 'order', 'order-asc', 'title', 'title-desc', 'long', 'short', 'depth', 'depth-asc', 'chance', 'chance-asc', 'newest', 'oldest'];
export function sortLabel(s: Sort): string {
  return {
    custom: t('自定义@@排序'),
    order: t('顺序 大→小'), 'order-asc': t('顺序 小→大'), title: t('标题 A→Z'), 'title-desc': t('标题 Z→A'),
    long: t('内容 长→短'), short: t('内容 短→长'), depth: t('深度 大→小'), 'depth-asc': t('深度 小→大'),
    chance: t('触发概率 高→低'), 'chance-asc': t('触发概率 低→高'), newest: t('最新添加'), oldest: t('最早添加'),
  }[s];
}

function matchFilter(e: WiEntry, f: Filter): boolean {
  switch (f) {
    case 'on': return !e.disable;
    case 'off': return !!e.disable;
    case 'constant': case 'keyword': case 'vector': return triggerOf(e) === f;
    default: return true;
  }
}

/**
 * 搜索用的一整段小写文字。书很大（上千条、内容很长）时每打一个字都重新拼会卡，
 * 所以按条目记一份：标题、关键字、内容都还是原来那个值就直接用（只是算出来的结果，条目没了就跟着没了）。
 */
const hayCache = new WeakMap<WiEntry, { c: unknown; k: unknown; s: unknown; t: unknown; h: string }>();
function hay(e: WiEntry): string {
  const m = hayCache.get(e);
  if (m && m.c === e.comment && m.k === e.key && m.s === e.keysecondary && m.t === e.content) return m.h;
  const h = [e.comment, ...(e.key ?? []), ...(e.keysecondary ?? []), e.content].map((s) => String(s ?? '')).join('\n').toLowerCase();
  hayCache.set(e, { c: e.comment, k: e.key, s: e.keysecondary, t: e.content, h });
  return h;
}

/** 搜标题、关键字（主要和次要）、内容；空格分开的几个词都要出现（不分大小写）。 */
export function matchQuery(e: WiEntry, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const h = hay(e);
  return words.every((w) => h.includes(w));
}

const collator = new Intl.Collator(['zh-Hans', 'en'], { numeric: true, sensitivity: 'base' });

/** 每个筛选下有几条（已经按搜索筛过） */
export function filterCounts(data: WiData | null | undefined, q: string): Record<Filter, number> {
  const n: Record<Filter, number> = { all: 0, on: 0, off: 0, constant: 0, keyword: 0, vector: 0 };
  for (const e of Object.values(data?.entries ?? {})) {
    if (!e || !matchQuery(e, q)) continue;
    n.all++; n[e.disable ? 'off' : 'on']++; n[triggerOf(e)]++;
  }
  return n;
}

/** 按筛选、搜索、排序得到要显示的条目。顺序相同时按 uid，保证每次排出来一样。 */
export function visibleEntries(data: WiData | null | undefined, opts: { q: string; filter: Filter; sort: Sort }): WiEntry[] {
  if (!data?.entries) return [];
  const list = Object.values(data.entries).filter((e) => e && matchFilter(e, opts.filter) && matchQuery(e, opts.q));
  const byUid = (a: WiEntry, b: WiEntry) => a.uid - b.uid;
  switch (opts.sort) {
    case 'custom': list.sort((a, b) => shownAt(a) - shownAt(b) || num(b.order === undefined ? 100 : b.order) - num(a.order === undefined ? 100 : a.order) || byUid(a, b)); break;
    case 'title': list.sort((a, b) => collator.compare(titleOf(a), titleOf(b)) || byUid(a, b)); break;
    case 'title-desc': list.sort((a, b) => collator.compare(titleOf(b), titleOf(a)) || byUid(a, b)); break;
    case 'long': list.sort((a, b) => len(b) - len(a) || byUid(a, b)); break;
    case 'short': list.sort((a, b) => len(a) - len(b) || byUid(a, b)); break;
    case 'depth': list.sort((a, b) => num(b.depth) - num(a.depth) || byUid(a, b)); break;
    case 'depth-asc': list.sort((a, b) => num(a.depth) - num(b.depth) || byUid(a, b)); break;
    case 'chance': list.sort((a, b) => chance(b) - chance(a) || byUid(a, b)); break;
    case 'chance-asc': list.sort((a, b) => chance(a) - chance(b) || byUid(a, b)); break;
    case 'newest': list.sort((a, b) => b.uid - a.uid); break;
    case 'oldest': list.sort(byUid); break;
    case 'order-asc': list.sort((a, b) => num(a.order) - num(b.order) || byUid(a, b)); break;
    default: list.sort((a, b) => num(b.order) - num(a.order) || byUid(a, b));
  }
  return list;
}

/** 酒馆「自定义」排序里的位置（displayIndex）；没拖过的用编号，和酒馆一样。只管显示，不影响发给 AI 的先后 */
export function shownAt(e: WiEntry): number { const n = Number(e.displayIndex ?? e.uid); return Number.isFinite(n) ? n : e.uid; }

/** 「自定义」排序里排在最后的位置：新建、搬过来的条目用 */
export function lastPlace(data: WiData): number {
  return Object.values(data.entries ?? {}).reduce((m, e) => (e ? Math.max(m, shownAt(e)) : m), -1) + 1;
}

/**
 * 「自定义」排序里把一条放到 before 前面（null 是放到最后）。
 * 还用原来那些位置，只是换了谁占哪个；有重复的才往后挪开。没动到的条目不写：
 * 酒馆按整条内容认正在生效的黏性、冷却，位置一变它就认不出来了。
 * 按这本书现在的样子算，不按画出来的第几行：拖的时候别处可能刚改过这本书。返回有没有变。
 */
export function placeEntry(data: WiData, uid: number, before: number | null): boolean {
  const list = visibleEntries(data, { q: '', filter: 'all', sort: 'custom' });
  const e = data.entries?.[uid];
  if (!e || before === uid) return false;
  const rest = list.filter((x) => x !== e);
  const at = before === null ? rest.length : rest.findIndex((x) => x.uid === before);
  if (at < 0 || list[at] === e) return false;
  rest.splice(at, 0, e);
  // 只动从原来的地方到新地方这一段；放不下（有重复的）才把后面的往后挪，挪到有空位为止
  const places = list.map(shownAt), from = list.indexOf(e), lo = Math.min(from, at), hi = Math.max(from, at);
  let last = lo > 0 ? places[lo - 1] : -Infinity;
  for (let i = lo; i < places.length && (i <= hi || places[i] <= last); i++) last = places[i] = Math.max(places[i], last + 1);
  rest.forEach((x, i) => { if (shownAt(x) !== places[i]) x.displayIndex = places[i]; });
  return true;
}

/** 两份书在「自定义」排序里的先后一样 */
export function samePlaces(a: WiData, b: WiData): boolean {
  const x = visibleEntries(a, { q: '', filter: 'all', sort: 'custom' }), y = visibleEntries(b, { q: '', filter: 'all', sort: 'custom' });
  return x.length === y.length && x.every((e, i) => e.uid === y[i].uid);
}

function num(v: unknown): number { const n = Number(v); return Number.isFinite(n) ? n : 0; }
function len(e: WiEntry): number { return String(e.content ?? '').length; }

/** 没有标题的条目，用关键字当标题（和酒馆原版的「用关键字填空白标题」一样）。返回填了几条。 */
export function fillTitles(data: WiData): number {
  let n = 0;
  for (const e of Object.values(data.entries ?? {})) {
    if (!e.comment && Array.isArray(e.key) && e.key.length) { e.comment = e.key.join(', ').slice(0, 100); n++; }
  }
  return n;
}

/** 按给的先后写顺序：第一条最大（等于条数），往下依次减 1，最后一条是 1。返回改了几条。 */
export function orderFromList(list: WiEntry[]): number {
  let n = 0;
  list.forEach((e, i) => { const v = list.length - i; if (e.order !== v) { e.order = v; n++; } });
  return n;
}

export function counts(data: WiData | null | undefined): { total: number; on: number } {
  const list = Object.values(data?.entries ?? {});
  return { total: list.length, on: list.filter((e) => !e.disable).length };
}

/** 批量改：返回改了几条（已经是这个值的不算）。 */
export function applyAll(data: WiData, uids: number[], fn: (e: WiEntry) => boolean): number {
  let n = 0;
  for (const uid of uids) {
    const e = data.entries[uid];
    if (e && fn(e)) n++;
  }
  return n;
}

export const ops = {
  enable: (v: boolean) => (e: WiEntry) => { if (!e.disable === v) return false; e.disable = !v; return true; },
  trigger: (v: Trigger) => (e: WiEntry) => { if (triggerOf(e) === v) return false; setTrigger(e, v); return true; },
  position: (c: PosChoice) => (e: WiEntry) => {
    if (samePos(e, c)) return false;
    e.position = c.position;
    if (c.role !== undefined) e.role = c.role;
    return true;
  },
  order: (v: number) => (e: WiEntry) => { if (e.order === v) return false; e.order = v; return true; },
};

/** 把输入框里的一串关键字拆开（逗号、中文逗号、换行都算分隔），去掉空的和重复的。 */
export function splitKeys(text: string): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest) {
    rest = rest.replace(/^[\s,，]+/, '');
    if (!rest) break;
    // 正则关键字（/…/flags）里本来就可能有逗号，整个算一个；里面的 / 要写成 \/（和酒馆一样）
    const m = rest.match(/^\/(?:\\.|[^\\/\n])+\/[a-z]*(?=\s*(?:[,，\n]|$))/) ?? rest.match(/^[^,，\n]+/);
    if (!m) break;
    const s = m[0].trim();
    if (s && !out.includes(s)) out.push(s);
    rest = rest.slice(m[0].length);
  }
  return out;
}
