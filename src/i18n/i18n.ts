/**
 * 界面文字的中英两版。中文原句就是 key：代码里写 t('世界书面板')，英文在 en.json 里按原句查。
 * 语言默认跟着酒馆：酒馆用中文（zh-*）就显示中文，别的语言都显示英文；工具箱设置里也可以固定选中文或 English。
 * en.json 里还没有的句子先显示中文。
 * 句子里要换进去的值写成 {名字}：t('改了 {n} 个扩展的开关', { n: 2 })，中英两版都用同一个名字。
 * 英文要分单复数时写 {n|单数|复数}：「{n} {n|book|books}」，n 是 1 用前一个。
 * 同一句中文在不同地方英文不同（「{n} 条」可能是条目，也可能是正则）：原句后面加 @@说明，
 * 比如 t('{n} 条@@正则')。中文只显示 @@ 前面的，英文按整句查。
 * 术语对照见 dev/i18n-glossary.md。
 */
import en from './en.json';

type Lang = 'zh' | 'en';
let lang: Lang | null = null;

/** 工具箱设置里选的语言：auto = 跟随酒馆。存在这台设备上，和酒馆自己的语言一样。 */
export type LangChoice = 'auto' | Lang;
const LANG_KEY = 'rbt_lang';

export function langChoice(): LangChoice {
  try {
    const v = globalThis.localStorage?.getItem(LANG_KEY);
    return v === 'zh' || v === 'en' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

export function setLangChoice(v: LangChoice): void {
  try {
    if (v === 'auto') localStorage.removeItem(LANG_KEY);
    else localStorage.setItem(LANG_KEY, v);
  } catch { /* 存不了就还是跟随酒馆 */ }
}

function detect(): Lang {
  const chosen = langChoice();
  if (chosen !== 'auto') return chosen;
  try {
    const st = (globalThis as { SillyTavern?: { getContext: () => { getCurrentLocale?: () => string } } }).SillyTavern;
    // 不在酒馆里（测试）就用中文
    const locale = String(st?.getContext().getCurrentLocale?.() ?? 'zh').toLowerCase();
    return locale.startsWith('zh') ? 'zh' : 'en';
  } catch {
    return 'zh';
  }
}

/** 现在显示哪种语言。英文时 <html> 带 rbt-en（CSS 里写死的几句字用它换成英文）。 */
export function uiLang(): Lang {
  if (!lang) {
    lang = detect();
    globalThis.document?.documentElement.classList.toggle('rbt-en', lang === 'en');
  }
  return lang;
}

const EN = en as Record<string, string>;

/** 把中文原句换成当前语言；`vars` 里的值替换句子里的 {名字}。 */
export function t(zh: string, vars?: Record<string, string | number>): string {
  const at = zh.indexOf('@@');
  const plain = at < 0 ? zh : zh.slice(0, at);
  const s = uiLang() === 'en' ? EN[zh] || plain : plain;
  if (!vars) return s;
  return s
    .replace(/\{(\w+)\|([^|}]*)\|([^}]*)\}/g, (m, k: string, one: string, many: string) => (k in vars ? (Number(vars[k]) === 1 ? one : many) : m))
    .replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/**
 * 要存起来、以后再显示的名字（比如每轮提示词里各段是谁的）。
 * 玩家自己起的名字（预设条目名、世界书条目名）存字符串，原样显示；
 * 界面上的词存中文原句和值，显示时再 t()：换了语言，旧记录也跟着换。
 */
export type Label = string | { zh: string; vars?: Record<string, string | number> };
/** 界面上的词，存起来以后再翻译（用法同 t）。 */
export const L = (zh: string, vars?: Record<string, string | number>): Label => (vars ? { zh, vars } : { zh });
export const labelText = (l: Label): string => (typeof l === 'string' ? l : t(l.zh, l.vars));
/** 比较两个名字是不是同一个（不受语言影响）。 */
export const labelId = (l: Label): string => (typeof l === 'string' ? l : `${l.zh}${l.vars ? JSON.stringify(l.vars) : ''}`);

/** 一串名字加上引号连起来：「甲」、「乙」／ “A”, “B”。 */
export function quoteNames(names: string[]): string {
  return names.map((name) => t('「{name}」', { name })).join(t('、'));
}
