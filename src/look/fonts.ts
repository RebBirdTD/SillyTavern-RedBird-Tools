/**
 * 红鸟适配美化的聊天字体：玩家上传的文件（存在酒馆的 user/files 里），或者谷歌字体（打开酒馆时从谷歌下载）。
 * 只换聊天里的正文、思考过程和名字（look.css「聊天字体」），按钮和菜单不变。读不到时浏览器自己退回默认字体。
 */
import { signal } from '@preact/signals';
import { type ChatFont, fontExt, googleCss } from '../core/fonts';
import { t } from '../i18n/i18n';
import { ctx, saveSettings, settings } from '../st/st';

export const chatFonts = signal<ChatFont[]>([]);
/** 现在用的那款，null = 系统默认 */
export const chatFont = signal<ChatFont | null>(null);

/** 上传的字体在 CSS 里叫什么；谷歌字体用它自己的名字 */
export const fontCss = (f: ChatFont): string => `"${f.kind === 'google' ? f.family : `rbt-font-${f.id}`}"`;
const faceRule = (f: ChatFont): string => `@font-face { font-family: ${fontCss(f)}; src: url("${encodeURI(f.path ?? '')}"); font-display: swap; }`;

function put<K extends 'style' | 'link'>(tag: K, id: string, on: boolean): HTMLElementTagNameMap[K] | null {
  let el = document.getElementById(id) as HTMLElementTagNameMap[K] | null;
  if (!on) { el?.remove(); return null; }
  if (!el) { el = document.createElement(tag); el.id = id; document.head.append(el); }
  return el;
}

let lastShown = false;
/** shown：现在用的是红鸟适配美化（不传 = 和上次一样）。没在用时不下载谷歌字体 */
export function applyFont(shown = lastShown): void {
  lastShown = shown;
  const s = settings();
  const all = Array.isArray(s.fonts) ? s.fonts : [];
  if (JSON.stringify(all) !== JSON.stringify(chatFonts.value)) chatFonts.value = [...all];
  const f = all.find((x) => x.id === s.chatFont) ?? null;
  if (f?.id !== chatFont.value?.id) chatFont.value = f;
  const root = document.documentElement;
  // 上传的全写上：浏览器真用到哪款才下载哪款
  const css = shown ? all.filter((x) => x.kind === 'file').map(faceRule).join('\n') : '';
  const st = put('style', 'rbt-font-faces', !!css);
  if (st && st.textContent !== css) st.textContent = css;
  const link = put('link', 'rbt-font-google', shown && f?.kind === 'google');
  if (link && f) {
    const href = googleCss(f.family!, { bold: f.bold });
    if (link.href !== href) { link.rel = 'stylesheet'; link.referrerPolicy = 'no-referrer'; link.href = href; }
  }
  root.classList.toggle('rbt-chat-font', shown && !!f);
  if (shown && f) root.style.setProperty('--rbd-chat-font', fontCss(f)); else root.style.removeProperty('--rbd-chat-font');
}

export function setChatFont(id: string | null): void {
  if (id) settings().chatFont = id; else delete settings().chatFont;
  saveSettings();
  applyFont();
}

function add(f: ChatFont): void {
  settings().fonts = [...(settings().fonts ?? []), f];
  setChatFont(f.id);
}
const newId = (): string => Date.now().toString(36);

/** 加一款谷歌字体并换上。已经加过的直接换上。 */
export async function addGoogleFont(family: string, name = family): Promise<void> {
  const had = chatFonts.value.find((x) => x.family === family);
  if (had) { setChatFont(had.id); return; }
  const ask = async (bold: boolean) => {
    try { return (await fetch(googleCss(family, { bold }), { referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15_000) })).ok; }
    catch { throw new Error(t('没能连上谷歌字体。请检查网络，或者改用「上传字体文件」。')); }
  };
  // 没有粗体的字体，要粗体时谷歌整个不给：再要一次常规的
  const bold = await ask(true);
  if (!bold && !(await ask(false))) throw new Error(t('谷歌字体里没有「{name}」。请核对名字，大小写也要一致。', { name: family }));
  add({ id: newId(), name, kind: 'google', family, bold });
}

/** 上传一个字体文件并换上。先在浏览器里试读，读不了的不存。 */
export async function uploadFont(file: File): Promise<void> {
  const ext = fontExt(file.name);
  if (!ext) throw new Error(t('不支持这种文件。请选 TTF、OTF、WOFF 或 WOFF2 字体文件。'));
  try { await new FontFace('rbt-font-test', await file.arrayBuffer()).load(); }
  catch { throw new Error(t('读不了这个字体文件。请换一个文件再试。')); }
  const data = await new Promise<string>((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => fail(r.error); r.readAsDataURL(file); });
  const id = newId();
  const res = await fetch('/api/files/upload', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ name: `rbt-font-${id}.${ext}`, data }) });
  if (!res.ok) throw new Error(t('没能上传「{name}」。请再试一次。（{error}）', { name: file.name, error: res.status }));
  add({ id, name: file.name.replace(/\.[^.]+$/, ''), kind: 'file', path: String((await res.json()).path), size: file.size });
}

export function renameFont(id: string, name: string): void {
  settings().fonts = (settings().fonts ?? []).map((f) => (f.id === id ? { ...f, name } : f));
  saveSettings();
  applyFont();
}

/** 从列表里去掉；上传的连文件一起删。正在用的换回系统默认。 */
export function removeFont(f: ChatFont): void {
  settings().fonts = (settings().fonts ?? []).filter((x) => x.id !== f.id);
  setChatFont(settings().chatFont === f.id ? null : settings().chatFont ?? null);
  if (f.path) void fetch('/api/files/delete', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ path: f.path }) }).catch(() => undefined);
}

/** 示例已经能画的谷歌字体：名字 → CSS 里叫什么。false = 没下载到 */
export const samples = signal<Record<string, string | false>>({});
const asked = new Set<string>();

/**
 * 谷歌字体的示例：只下载示例里的几个字，起另外的名字（同名的话，聊天里就只剩这几个字是这款字体）。
 * 下载完一款写进 samples 一款；没下载到的下次打开这一页再试。
 */
export function loadSamples(families: string[], text: string): void {
  for (const family of families) {
    if (asked.has(family)) continue;
    asked.add(family);
    void (async () => {
      const name = `rbt-sample-${family.replace(/ /g, '-')}`;
      let got: string | false = false;
      try {
        const res = await fetch(googleCss(family, { text }), { referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15_000) });
        const src = res.ok ? (await res.text()).match(/url\((https:[^)]+)\)/)?.[1] : null;
        if (src) { document.fonts.add(await new FontFace(name, `url(${src})`).load()); got = `"${name}"`; }
      } catch { /* 连不上：下面记成没下载到 */ }
      if (!got) asked.delete(family);
      samples.value = { ...samples.value, [family]: got };
    })();
  }
}
