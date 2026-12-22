/**
 * 「排查信息」的文字部分：把收集到的内容排成一段能直接贴给人或 AI 看的文字，报错先去掉隐私。
 * 收集在 tools/report.ts，窗口在 ui/Report.tsx。
 */
import { t } from '../i18n/i18n';

export interface ReportScope { global: string[]; preset: string[]; character: string[]; chat: string[]; persona: string[] }
/** 预设 / 角色卡里有内容，但没有允许运行：写出来，不然看着像没有 */
export interface ReportBlocked { preset: boolean; character: boolean }

export interface ReportError { at: number; text: string; where: string; count: number }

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
  scriptsBlocked: ReportBlocked;
  preset: string;
  worlds: ReportScope;
  errors: ReportError[];
}

export const emptyScope = (): ReportScope => ({ global: [], preset: [], character: [], chat: [], persona: [] });

const SCOPE_LABEL: [keyof ReportScope, string][] = [
  ['global', '全局'], ['preset', '预设'], ['character', '角色卡'], ['chat', '存档'], ['persona', '人设'],
];

const all = (s: ReportScope) => SCOPE_LABEL.flatMap(([k]) => s[k]);

function scopeLines(s: ReportScope, blocked?: ReportBlocked): string[] {
  return SCOPE_LABEL.flatMap(([k, label]) => {
    if ((k === 'preset' || k === 'character') && blocked?.[k]) return [t('{scope}：未允许运行', { scope: t(label) })];
    return s[k].length ? [t('{scope}：{names}', { scope: t(label), names: s[k].join(t('、')) })] : [];
  });
}

const head = (title: string, rest = '') => t('【{title}】', { title }) + rest;

export function formatReport(d: ReportData, opts: { hideNames: boolean; fullCss: boolean }): string {
  const p2 = (n: number) => String(n).padStart(2, '0');
  const clock = (ms: number) => { const x = new Date(ms); return `${p2(x.getHours())}:${p2(x.getMinutes())}`; };
  const books = new Set(all(d.worlds)).size;
  const blocks: string[][] = [
    [
      head(t('环境')),
      t('酒馆 {st} · 红鸟工具箱 {tool}', { st: d.stVersion || t('版本未知'), tool: d.toolVersion }),
      `${d.browser} · ${d.phone ? t('手机布局') : t('电脑布局')} · ${t('窗口 {w} × {h}', { w: d.width, h: d.height })}`,
      t('界面：{ui}', { ui: d.shell ? t('红鸟三栏') : t('酒馆原版') }),
      ...(d.movingUI ? [t('酒馆的「可移动界面」：开着')] : []),
    ],
    [
      head(t('美化')),
      d.redbirdLook ? d.theme : t('{name}（不是红鸟适配美化）', { name: d.theme || t('未知') }),
      d.css ? t('自定义 CSS：{n} 字', { n: d.css.length.toLocaleString('en-US') }) : t('自定义 CSS：没有'),
    ],
    [
      head(t('插件'), t('开着 {on} 个，关掉 {off} 个', { on: d.extensions.length, off: d.extensionsOff })),
      ...d.extensions.map((e) => [e.name, e.version, e.url].filter(Boolean).join(' ')),
    ],
    [head(t('正则'), t('开着 {n} 条@@正则', { n: all(d.regex).length })), ...scopeLines(d.regex, d.regexBlocked)],
    [head(t('酒馆助手脚本'), t('开着 {n} 个', { n: all(d.scripts).length })), ...scopeLines(d.scripts, d.scriptsBlocked)],
    [head(t('预设'), !d.preset ? t('没有') : opts.hideNames ? t('名字已隐藏') : d.preset)],
    [
      head(t('世界书'), t('开着 {n} 本', { n: books }) + (opts.hideNames && books ? t('，名字已隐藏') : '')),
      ...(opts.hideNames ? [] : scopeLines(d.worlds)),
    ],
    [
      head(t('最近的报错'), d.errors.length ? t('{n} 条@@报错', { n: d.errors.length }) : t('没有')),
      ...d.errors.map((e) => `${clock(e.at)} ${e.text}${e.where ? t('（{where}）', { where: e.where }) : ''}${e.count > 1 ? ` ×${e.count}` : ''}`),
    ],
  ];
  if (opts.fullCss && d.css) blocks.push([head(t('自定义 CSS 全文')), d.css]);
  return blocks.map((b) => b.join('\n')).join('\n\n');
}

/**
 * 报错里可能带着隐私：酒馆地址、网址参数、密钥、角色名（文件路径里），
 * 还有解析失败时引用的那一小段原文（可能是聊天内容）。只留下能看出是什么错的部分。
 */
export function cleanError(raw: string): string {
  let s = raw.replace(/\s+/g, ' ').trim();
  // 引号里的原文：JSON 解析失败时浏览器会引用一段；"…" 里超过 20 个字的也去掉
  if (/JSON/i.test(s)) s = s.replace(/(?:\.\.\.)?"[^]*"(?:\.\.\.)?/g, '"…"').replace(/token '?[^']{1,2}'?(?=,| )/i, 'token');
  s = s.replace(/"[^"]{21,}"|'[^']{21,}'|`[^`]{21,}`|「[^」]{21,}」/g, '"…"');
  // 网址只留路径，去掉域名和参数
  s = s.replace(/\b(?:https?|wss?):\/\/[^/\s"')]+/gi, '').replace(/\?[^\s"')]*=[^\s"')]*/g, '');
  s = s.replace(/\/(characters|chats|group chats|backgrounds|User(?: |%20)Avatars|user\/files|user\/images|worlds)\/[^\s"')]+/gi, '/$1/…');
  // 密钥、很长的编码
  s = s.replace(/\b(?:sk|pk|key|AIza)[-_A-Za-z0-9]{12,}/g, '…').replace(/[A-Za-z0-9+/_=-]{40,}/g, '…');
  return s.length > 200 ? `${s.slice(0, 200)}…` : s;
}

/** 从调用栈里找第一处脚本位置：「插件名/index.js:212」，别的脚本写文件名。 */
export function errorPlace(stack: string): string {
  const m = /(?:https?|blob|file|tauri):[^\s()]*?:(\d+)(?::\d+)?(?=\)|\s|$)/i.exec(stack);
  if (!m) return '';
  const path = m[0].replace(/(?::\d+){1,2}$/, '').replace(/[?#].*$/, '');
  if (/^blob:|^[a-z]+:\/\/[^/]*\/?$/i.test(path)) return '';
  const parts = path.replace(/^[a-z]+:\/\/[^/]*\//i, '').split('/');
  const at = parts.indexOf('third-party');
  const shown = at >= 0 && parts.length > at + 2 ? `${parts[at + 1]}/${parts[parts.length - 1]}` : parts[parts.length - 1];
  let name = shown;
  try { name = decodeURIComponent(shown); } catch { /* 保持原样 */ }
  return `${name}:${m[1]}`;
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
