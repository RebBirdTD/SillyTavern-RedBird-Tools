/**
 * 「排查信息」的文字部分：把收集到的内容排成一段能直接贴给人或 AI 看的文字，报错先去掉隐私。
 * 收集在 tools/report.ts，窗口在 ui/Report.tsx。
 */
import { t } from '../i18n/i18n';

export interface ReportScope { global: string[]; preset: string[]; character: string[]; chat: string[]; persona: string[] }
/** 预设 / 角色卡里有内容，但没有允许运行：写出来，不然看着像没有 */
export interface ReportBlocked { preset: boolean; character: boolean }

export interface ReportError { at: number; text: string; where: string; count: number }

/** 酒馆请求失败：只记路径和错误码。status 0 = 没连上 */
export interface FailedRequest { at: number; path: string; status: number; count: number }
/** 「界面检查」的结果；checked = false：酒馆原版界面，没有检查 */
export type ReportLayout = { checked: false; failed?: boolean } | { checked: true; wrong: { name: string; what: string; from: { source: string; rules: string[] }[]; unfinished?: boolean }[] };
/** 最近打开的面板在窗口里的位置 */
export interface PanelSpot { name: string; left: number; top: number; width: number; height: number }

export interface ReportSpeed {
  cards: number;
  /** 打开页面时下载的大小（解开后，KB）；浏览器没记下是 null */
  cardsKB: number | null;
  settingsKB: number | null;
  /** 打开页面到工具箱可以用（毫秒） */
  readyMs: number | null;
  /** 头两分钟里页面卡住（0.3 秒以上）几次、最长多久 */
  stalls: number;
  longestStallMs: number;
  slowest: { path: string; ms: number }[];
}

export interface ReportData {
  stVersion: string;
  toolVersion: string;
  browser: string;
  phone: boolean;
  width: number;
  height: number;
  shell: boolean;
  /** 酒馆的「可移动界面」开着：面板位置可能被拖动过 */
  movingUI: boolean;
  theme: string;
  redbirdLook: boolean;
  css: string;
  extensions: { name: string; version: string; url: string }[];
  extensionsOff: number;
  regex: ReportScope;
  regexBlocked: ReportBlocked;
  scripts: ReportScope;
  /** 酒馆助手的脚本跟着「对话补全」的预设走，可能和现在的预设不是同一个 */
  helperPreset: string;
  scriptsBlocked: ReportBlocked;
  /** 酒馆的「正则」扩展关着：一条都不跑 */
  regexOff: boolean;
  helper: 'ok' | 'off' | 'unreadable';
  preset: string;
  worlds: ReportScope;
  /** 绑着、但酒馆里已经没有的书 */
  worldsMissing: string[];
  errors: ReportError[];
  requests: FailedRequest[];
  /** 像素比：系统缩放 × 浏览器缩放 */
  pixelRatio: number;
  fontScale: number;
  panels: PanelSpot[];
  layout: ReportLayout;
  /** 会影响显示的设置：[名字, 现在的值] */
  toolSettings: [string, string][];
  api: { type: string; model: string; state: 'on' | 'off' | 'unchecked' | 'badUrl' };
  speed: ReportSpeed;
}

export const emptyScope = (): ReportScope => ({ global: [], preset: [], character: [], chat: [], persona: [] });

const SCOPE_LABEL: [keyof ReportScope, string][] = [
  ['global', '全局'], ['preset', '预设'], ['character', '角色卡'], ['chat', '存档@@这段'], ['persona', '人设'],
];

const all = (s: ReportScope) => SCOPE_LABEL.flatMap(([k]) => s[k]);

function scopeLines(s: ReportScope, blocked?: ReportBlocked): string[] {
  return SCOPE_LABEL.flatMap(([k, label]) => {
    if ((k === 'preset' || k === 'character') && blocked?.[k]) return [t('{scope}：未允许运行', { scope: t(label) })];
    return s[k].length ? [t('{scope}：{names}', { scope: t(label), names: s[k].join(t('、')) })] : [];
  });
}

const API_STATE = { on: t('已连接'), off: t('未连接'), unchecked: t('没有检查连接'), badUrl: t('接口地址无效') };

const head = (title: string, rest = '') => t('【{title}】', { title }) + rest;

/** 最上面的问题描述。和下面的内容分开：玩家每打一个字，只有这一小块要重画。 */
export function problemText(problem: string): string {
  const x = problem.trim();
  return x ? `${head(t('问题'))}\n${x}` : `${t('问题：')}\n${t('怎么触发的：')}`;
}

/** 很长的文字按行分成一段一段（每段几千字），窗口里滚到哪段才排版哪段；连起来和原文一字不差。 */
export function textChunks(text: string, size = 3000): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length;) {
    // 压缩过的 CSS 整份只有一行：找不到换行就在 } 后面断
    const near = text.slice(i + size, i + size * 2);
    const at = near.search(/\n/) >= 0 ? near.indexOf('\n') : near.indexOf('}');
    const end = text.length - i <= size || at < 0 && near.length < size ? text.length : i + size + (at < 0 ? size : at + 1);
    out.push(text.slice(i, end));
    i = end;
  }
  return out;
}

function layoutLines(x: ReportLayout, hide: (s: string) => string): string[] {
  if (!x.checked) return [head(t('界面检查'), x.failed ? t('没有查成') : t('酒馆原版界面，没有检查'))];
  if (!x.wrong.length) return [head(t('界面检查'), t('位置正常'))];
  const groups = new Map<string, typeof x.wrong>();
  for (const w of x.wrong) { const k = JSON.stringify([w.from, !!w.unfinished]); groups.set(k, [...(groups.get(k) ?? []), w]); }
  return [
    head(t('界面检查'), t('{n} 处不对', { n: x.wrong.length })),
    // 同一个来源弄乱好几处：放在一起，来源只写一次
    ...[...groups.values()].flatMap((g) => [
      ...g.map((w) => t('{name}：{value}', { name: w.name, value: w.what })),
      ...(g[0].from.length ? g[0].from.flatMap((f) => [t('改动来自：{source}', { source: hide(f.source) }), ...f.rules.map(hide), ...(f.rules.length ? [] : [t('样式太多，没有查完是哪条改的')])]) : [g[0].unfinished ? t('样式太多，没有查完是哪条改的') : t('没有找到是哪条样式改的')]),
    ]),
  ];
}

/** 问题描述以外的全部内容 */
export function formatReport(d: ReportData, opts: { hideNames: boolean; fullCss: boolean }): string {
  const p2 = (n: number) => String(n).padStart(2, '0');
  const clock = (ms: number) => { const x = new Date(ms); return `${p2(x.getHours())}:${p2(x.getMinutes())}`; };
  const books = new Set(all(d.worlds)).size;
  const mb = (kb: number | null) => (kb === null ? t('没记下') : kb < 1024 ? `${kb} KB` : `${(kb / 1024).toFixed(1)} MB`);
  const sec = (ms: number) => t('{n} 秒', { n: (ms / 1000).toFixed(1) });
  const sp = d.speed;
  // 正则、脚本常以预设或世界书的名字开头：隐藏名字时一起去掉
  const secret = opts.hideNames ? [...new Set([d.preset, d.helperPreset, ...all(d.worlds), ...d.worldsMissing])].filter(Boolean).sort((a, b) => b.length - a.length) : [];
  const hide = (x: string) => secret.reduce((y, n) => y.replaceAll(n, t('（已隐藏）')), x);
  const hidden = (x: ReportScope) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, (v as string[]).map(hide)])) as unknown as ReportScope;
  const blocks: string[][] = [
    [
      head(t('环境')),
      t('酒馆 {st} · 红鸟工具箱 {tool}', { st: d.stVersion || t('版本未知'), tool: d.toolVersion }),
      `${d.browser} · ${d.phone ? t('手机布局') : t('电脑布局')} · ${t('窗口 {w} × {h}', { w: d.width, h: d.height })}`,
      t('界面：{ui}', { ui: d.shell ? t('红鸟三栏') : t('酒馆原版') }),
      t('像素比 {r} · 酒馆字体大小 {f}', { r: +d.pixelRatio.toFixed(2), f: d.fontScale }),
      ...d.panels.map((p) => t('面板「{name}」：左 {x}，上 {y}，宽 {w}，高 {h}', { name: p.name, x: p.left, y: p.top, w: p.width, h: p.height })),
      ...(d.movingUI ? [t('酒馆的「可移动界面」：开着')] : []),
    ],
    layoutLines(d.layout, hide),
    [
      head(t('美化')),
      d.redbirdLook ? d.theme : t('{name}（不是红鸟适配美化）', { name: hide(d.theme) || t('未知') }),
      d.css ? t('自定义 CSS：{n} 字', { n: d.css.length.toLocaleString('en-US') }) : t('自定义 CSS：没有'),
    ],
    [head(t('工具箱设置')), ...d.toolSettings.map(([k, v]) => t('{name}：{value}', { name: k, value: v }))],
    [
      head(t('接口')),
      `${d.api.type} · ${API_STATE[d.api.state]}`,
      ...(d.api.model ? [t('模型：{model}', { model: d.api.model })] : []),
    ],
    [
      head(t('扩展'), t('开着 {on} 个，关掉 {off} 个', { on: d.extensions.length, off: d.extensionsOff })),
      ...d.extensions.map((e) => [e.name, e.version, e.url].filter(Boolean).join(' ')),
    ],
    d.regexOff ? [head(t('正则'), t('酒馆的「正则」扩展关着，都不会运行'))]
      : [head(t('正则'), t('开着 {n} 条@@正则', { n: all(d.regex).length })), ...scopeLines(hidden(d.regex), d.regexBlocked)],
    d.helper !== 'ok' ? [head(t('酒馆助手脚本'), d.helper === 'off' ? t('酒馆助手没有运行') : t('没能读到'))]
      : [head(t('酒馆助手脚本'), t('开着 {n} 个', { n: all(d.scripts).length })), ...scopeLines(hidden(d.scripts), d.scriptsBlocked)],
    [head(t('预设'), !d.preset ? t('没有') : opts.hideNames ? t('名字已隐藏') : d.preset)],
    [
      head(t('世界书'), t('开着 {n} 本', { n: books }) + (opts.hideNames && books ? t('，名字已隐藏') : '')),
      ...(opts.hideNames ? [] : scopeLines(d.worlds)),
      ...(d.worldsMissing.length ? [opts.hideNames ? t('绑着但酒馆里没有：{n} 本', { n: d.worldsMissing.length }) : t('绑着但酒馆里没有：{names}', { names: d.worldsMissing.join(t('、')) })] : []),
    ],
    [
      head(t('打开速度')),
      t('{n} 张角色卡，下载 {size}', { n: sp.cards, size: mb(sp.cardsKB) }),
      t('设置下载 {size}', { size: mb(sp.settingsKB) }),
      ...(sp.readyMs === null ? [] : [t('打开页面到工具箱可用：{time}', { time: sec(sp.readyMs) })]),
      sp.stalls ? t('页面卡住 {n} 次，最长 {time}', { n: sp.stalls, time: sec(sp.longestStallMs) }) : t('页面没有卡住过'),
      ...(sp.slowest.length ? [t('最慢的请求：')] : []),
      ...sp.slowest.map((r) => `${sec(r.ms)} ${r.path}`),
    ],
    [
      head(t('失败的请求'), d.requests.length ? t('{n} 种', { n: d.requests.length }) : t('没有')),
      ...d.requests.map((r) => `${clock(r.at)} ${requestName(r.path)} ${r.status || t('没连上@@请求')}${r.count > 1 ? ` ×${r.count}` : ''}`),
    ],
    [
      head(t('最近的报错'), d.errors.length ? t('{n} 条@@报错', { n: d.errors.length }) : t('没有')),
      ...d.errors.map((e) => `${clock(e.at)} ${e.text}${e.where ? t('（{where}）', { where: e.where }) : ''}${e.count > 1 ? ` ×${e.count}` : ''}`),
    ],
  ];
  if (opts.fullCss && d.css) blocks.push([head(t('自定义 CSS 全文')), d.css]);
  return blocks.map((b) => b.join('\n')).join('\n\n');
}

const REQUESTS: Record<string, string> = {
  '/api/chats/get': t('读取聊天'), '/api/chats/save': t('保存聊天'), '/api/chats/group/get': t('读取群聊'), '/api/chats/group/save': t('保存群聊'),
  '/api/settings/get': t('读取设置'), '/api/settings/save': t('保存设置'), '/api/worldinfo/get': t('读取世界书'), '/api/worldinfo/edit': t('保存世界书'),
  '/api/characters/all': t('读取角色卡列表'), '/api/characters/get': t('读取角色卡'), '/api/characters/edit': t('保存角色卡'),
  '/api/backends/chat-completions/generate': t('生成回复'), '/api/backends/text-completions/generate': t('生成回复'),
};
const requestName = (path: string) => (REQUESTS[path] ? t('{what}（{where}）', { what: REQUESTS[path], where: path }) : path);

/*
 * 去隐私的做法：只写认得出、确定没有隐私的内容，别的一律不写。
 * 反过来「认出隐私再删掉」总会漏：没加引号的聊天内容、没有特征的密钥、内网地址都看不出来。
 */

/** 酒馆自己的目录，里面的文件名是角色、存档、世界书的名字，或者（proxy）别的网址 */
const DIRS = ['characters', 'chats', 'group chats', 'backgrounds', 'User Avatars', 'user/files', 'user/images', 'worlds', 'themes', 'thumbnail', 'proxy'];

/** 脚本文件：「插件名/index.js」，酒馆自己的只写文件名。不是脚本返回空。path 要解码过。 */
function scriptName(path: string): string {
  const plugin = /\/scripts\/extensions\/third-party\/([^/]{1,80})\/(?:[^/]+\/)*([\w.-]{1,80}\.m?js)$/.exec(path);
  if (plugin) return `${plugin[1]}/${plugin[2]}`;
  return /\/(?:(?:scripts|lib)\/(?:[\w.-]+\/)*[\w.-]{1,80}\.m?js|script\.js|lib\.js)$/.test(path) ? path.slice(path.lastIndexOf('/') + 1) : '';
}

/** 只留酒馆自己的请求的路径：别的网站返回空（网址可能是玩家的私人接口）。认不出的路径写「/…」。 */
export function ownPath(url: string, origin: string): string {
  try {
    const base = new URL(origin), u = new URL(url, origin);
    if (u.protocol !== base.protocol || u.host !== base.host) return '';
    let p = u.pathname;
    try { p = decodeURIComponent(p); } catch { /* 保持原样 */ }
    if (p.startsWith('/api/')) {
      // 插件自己加的接口，后面的路径不知道会带什么
      const seg = p.split('/').slice(1, p.startsWith('/api/plugins/') ? 4 : 7);
      const safe = seg.map((x) => (/^[a-z][a-z0-9_-]{0,31}$/.test(x) ? x : '…'));
      return `/${safe.join('/')}${p.split('/').length - 1 > seg.length ? '/…' : ''}`;
    }
    const dir = DIRS.find((d) => p === `/${d}` || p.startsWith(`/${d}/`));
    if (dir) return `/${dir}/…`;
    if (/^\/(?:csrf-token|version)$/.test(p)) return p;
    return p.length <= 200 && scriptName(p) ? p : '/…';
  } catch { return ''; }
}

const ID = String.raw`[\w$.]{1,60}`;
/** 方括号里取的名字可能是运行时的内容（网址、密钥），只认像代码里会写的短名字 */
const KEY = '[A-Za-z_$][A-Za-z_$]{0,29}';
/** 浏览器自己的报错句子：里面只有代码里的名字。整句都对上才写，每句的写法是固定的。 */
const SAFE = [
  String.raw`Cannot (?:read|set) properties of (?:null|undefined)(?: \((?:reading|setting) '${KEY}'\))?`,
  String.raw`(?:\(intermediate value\)\.?)?${ID}(?:\(\.\.\.\)\.${ID})? is not (?:a function|defined|iterable|an object|a constructor)`,
  String.raw`Cannot access '${ID}' before initialization`, String.raw`Can't find variable: ${ID}`, String.raw`${ID} is (?:undefined|null)`,
  String.raw`can't access property "${KEY}", ${ID} is (?:undefined|null)`,
  String.raw`(?:undefined|null) is not (?:an object|a function) \(evaluating '${ID}'\)`,
  'Assignment to constant variable\\.?', "Identifier '" + ID + "' has already been declared", 'Invalid or unexpected token',
  'Maximum call stack size exceeded\\.?', 'too much recursion', 'Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource\\.?',
  'Unexpected end of (?:JSON )?input', 'Script error\\.?', 'Internal Server Error', 'Bad Request', 'Not Found', 'Unauthorized', 'Forbidden', 'Too Many Requests',
].map((x) => new RegExp(`^${x}$`));

/** 一条报错写成什么：认得的句子原样写，别的只写错误类型和能确定的部分（可能带着聊天内容、密钥、地址）。 */
export function cleanError(name: string, message: string): string {
  const kind = /^[A-Z][A-Za-z]{0,39}$/.test(name) ? name : 'Error';
  // 先截短：报错可能带着整段聊天，在主线程上不能慢慢找
  const m = message.slice(0, 300).replace(/\s+/g, ' ').trim();
  if (SAFE.some((re) => re.test(m))) return `${kind}: ${m}`;
  if (kind === 'SyntaxError' && /JSON/.test(m)) return t('{kind}: 读到的内容不是 JSON', { kind });
  if (/^Failed to fetch dynamically imported module/.test(m)) return `${kind}: Failed to fetch dynamically imported module`;
  const call = /^Failed to execute '(\w{1,40})' on '(\w{1,40})'/.exec(m);
  if (call) return `${kind}: ${call[0]}`;
  const status = /\b(?:HTTP|status)(?: error!?)?(?: code)?[ :=]{0,3}([45]\d\d)\b/i.exec(m)?.[1];
  return status ? `${kind}: HTTP ${status}` : t('{kind}（报错内容可能带隐私，没有写出）', { kind });
}

/** 从调用栈的第一行里找脚本位置：「插件名/index.js:212」。认不出是酒馆或插件的脚本就返回空。 */
export function errorPlace(stack: string, message = ''): string {
  // 调用栈开头是报错内容，里面的网址不是位置
  const at = message ? stack.indexOf(message) : -1;
  const frames = (at >= 0 ? stack.slice(at + message.length) : stack).slice(0, 4000).split('\n', 20);
  for (const line of frames) {
    if (line.length > 600) continue;
    const m = /^(?:\s*at (?:[^()]{0,200} \()?|[^@]{0,200}@)?((?:https?|tauri|blob):\S+?):(\d{1,7})(?::\d{1,7})?\)?$/.exec(line);
    if (!m) continue;
    try {
      const u = new URL(m[1]);
      const name = u.protocol === 'blob:' ? '' : scriptName(decodeURIComponent(u.pathname));
      return name && `${name}:${m[2]}`;
    } catch { return ''; }
  }
  return '';
}

/** 名字（插件、正则、脚本、美化）：一行，不带网址，太长截断。 */
export function plainName(s: string, max = 80): string {
  const x = String(s ?? '').slice(0, 400).replace(/\b[a-z]{2,10}:\/\/\S+/gi, '').replace(/\s+/g, ' ').trim();
  return x.length > max ? `${x.slice(0, max)}…` : x;
}

const REPO_HOSTS = /^(?:www\.)?(?:github\.com|gitlab\.com|gitee\.com|codeberg\.org|bitbucket\.org|gitgud\.io|huggingface\.co)$/;
/** 插件主页：只写公开代码网站上的仓库，网址重新拼，不带账号和参数。 */
export function repoLink(url: string): string {
  try {
    const u = new URL(url);
    const [owner, repo] = u.pathname.split('/').filter(Boolean);
    return REPO_HOSTS.test(u.host) && [owner, repo].every((x) => /^[\w.-]{1,100}$/.test(x ?? '')) ? `https://${u.host}/${owner}/${repo}` : '';
  } catch { return ''; }
}

/** 模型名是玩家或接口自己填的：文件路径只留文件名；像网址或密钥的不写。 */
export function modelName(raw: string): string {
  const s = raw.slice(0, 400).trim();
  if (!s) return '';
  const name = /^(?:[A-Za-z]:)?[\\/]|\\/.test(s) ? s.split(/[\\/]/).pop() ?? '' : s;
  const bad = /:\/\/|^[\w.-]+:\d{2,5}$|\[?[0-9a-f]{0,4}:[0-9a-f]{0,4}:[0-9a-f:]*|[0-9a-f]{8}-[0-9a-f]{4}-|\.(?:local|lan|home|arpa|internal|intranet|ts\.net)\b|[?=&@\n]|\d+\.\d+\.\d+\.\d+|localhost|^(?:[\w-]+\.)+[a-z]{2,}(?::\d+|\/)|:\d{2,5}\/|\b(?:sk|pk|key|AIza)[-_A-Za-z0-9]{12,}|[A-Za-z0-9]{32,}/i;
  return !name || name.length > 120 || bad.test(name) ? t('像网址或密钥，没有写出') : name;
}

/** 「Chrome 143 · Windows」。认不出来的写「未知浏览器」。 */
export function browserName(ua: string, touchMac = false): string {
  const pick = (re: RegExp) => re.exec(ua)?.[1];
  const list: [string, RegExp][] = [
    ['Edge', /Edg(?:A|iOS)?\/(\d+)/], ['Opera', /OPR\/(\d+)/], ['Samsung Internet', /SamsungBrowser\/(\d+)/],
    ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/], ['Chrome', /(?:Chrome|CriOS)\/(\d+)/], ['Safari', /Version\/(\d+(?:\.\d+)?).*Safari/],
  ];
  let browser = t('未知浏览器');
  for (const [name, re] of list) { const v = pick(re); if (v) { browser = `${name} ${v}`; break; } }
  const ios = pick(/OS (\d+(?:_\d+)?) like Mac/)?.replace('_', '.');
  const android = pick(/Android (\d+(?:\.\d+)?)/);
  const os = /iPad/.test(ua) || touchMac ? ['iPadOS', ios].filter(Boolean).join(' ')
    : ios ? `iOS ${ios}` : android ? `Android ${android}`
      : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return [browser, os].filter(Boolean).join(' · ');
}
