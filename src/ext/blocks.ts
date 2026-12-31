/**
 * 扩展自己的设置：酒馆「扩展」面板里（#extensions_settings、#extensions_settings2）一个扩展占一整块。
 * 这里认出每块是谁的，再把两个容器整个借到我们的详情里显示那一块，看完放回原处。
 * 元素、id 和扩展绑在上面的事件都不变。
 */
import { APP_NAME } from '../core/name';
import { loaded, ctx } from '../st/st';
import { loose } from '../tools/cards/cards';

export interface ExtItem { /** third-party/… 或酒馆自带的名字；认不出的设置块是 block:… */ key: string; /** 自己装的：文件夹名 */ id: string; name: string; own: boolean; version: string; enabled: boolean; blocks: HTMLElement[] }

/** 酒馆自带的扩展用的块（酒馆的 index.html 里写死的） */
const BUILTIN: Record<string, string> = {
  assets: 'assets_container', caption: 'caption_container', expressions: 'expressions_container', memory: 'summarize_container', 'quick-reply': 'qr_container',
  regex: 'regex_container', 'stable-diffusion': 'sd_container', translate: 'translation_container', tts: 'tts_container', vectors: 'vectors_container',
};
/** 自己装的里，设置块的标题会跟着语言变、和扩展名对不上的 */
const KNOWN: Record<string, string> = { 'JS-Slash-Runner': 'tavern_helper' };
export const HOMES = ['extensions_settings', 'extensions_settings2'];

const header = (el: Element): string => {
  const h = el.matches('.inline-drawer-header') ? el : el.querySelector('.inline-drawer-header');
  const text = (h?.querySelector('b, strong, [data-i18n]') ?? h)?.cloneNode(true) as Element | undefined;
  text?.querySelectorAll('a, button, small').forEach((x) => x.remove()); // 标题后面的「?」帮助链接
  return (text?.textContent ?? '').trim().replace(/\s+/g, ' ');
};

/** 每个装着的扩展，配上它的设置块；认不出是谁的块排在最后 */
export function extensionItems(): ExtItem[] {
  const names: string[] = loaded.extensions?.extensionNames ?? [];
  const disabled: string[] = ctx().extensionSettings?.disabledExtensions ?? [];
  const free = new Set(HOMES.flatMap((id) => [...(document.getElementById(id)?.children ?? [])] as HTMLElement[]).filter((el) => el.childElementCount > 0));
  const items: ExtItem[] = names.map((key) => {
    const own = key.startsWith('third-party/');
    const id = own ? key.slice(12) : '';
    let name = id || key;
    let version = '';
    try { const m = loaded.extensions?.getExtensionManifest?.(key); name = String(m?.display_name || name); version = String(m?.version ?? '').replace(/^v(?=\d)/i, ''); } catch { /* 清单读不到就用文件夹名 */ }
    if (name === '红鸟工具箱 RedBird Toolbox') name = APP_NAME; // 清单里中英都写，这里只用当前语言的
    const item: ExtItem = { key, id, name, own, version, enabled: !disabled.includes(key), blocks: [] };
    if (!own) {
      const el = document.getElementById(BUILTIN[key] ?? '');
      if (el && free.delete(el)) { item.blocks.push(el); name = header(el) || name; } else name = ctx().translate?.(name) ?? name;
      item.name = name;
    }
    return item;
  });
  // 自己装的：酒馆没规定设置块叫什么，按标题对名字。先认一模一样的，再认互相包含的，免得「正则」对上「正则助手」
  // 刚停用、还没刷新的，设置还在页面上，也要认出来
  // 开着的先认：停用的「Foo」不能抢走「Foo Plus」的设置
  const mine = items.filter((x) => x.own).sort((a, b) => Number(b.enabled) - Number(a.enabled));
  for (const x of mine) { const el = document.getElementById(KNOWN[x.id] ?? ''); if (el && free.delete(el)) x.blocks.push(el); }
  const keysOf = (x: ExtItem) => [loose(x.name), loose(x.id)].filter(Boolean);
  const claim = (among: ExtItem[], hit: (title: string, key: string) => boolean) => {
    for (const el of [...free]) {
      // 标题可能跟着语言变，块的 id（prompt_template_settings）不变，两样都对一下
      const titles = [loose(header(el)), loose(el.id.replace(/[_-]*(settings|container|extension|drawer)/gi, ''))].filter(Boolean);
      const who = among.find((x) => keysOf(x).some((k) => titles.some((a) => hit(a, k))));
      if (who) { who.blocks.push(el); free.delete(el); }
    }
  };
  for (const among of [mine.filter((x) => x.enabled), mine.filter((x) => !x.enabled)]) {
    claim(among, (a, k) => a === k);
    claim(among, (a, k) => (k.length >= 3 && a.includes(k)) || (a.length >= 4 && k.includes(a)));
  }
  let n = 0;
  for (const el of free) {
    const name = header(el);
    if (name) items.push({ key: `block:${el.id || name || n++}`, id: '', name, own: false, version: '', enabled: true, blocks: [el] });
  }
  return items;
}

// ------------------------------------------------------------- 借 ---

const homes = new Map<HTMLElement, Comment>();
/** 能原样挪就原样挪（里面有网页框架时不会重新加载），浏览器不支持就普通地挪 */
function put(el: HTMLElement, parent: Node, before: Node | null): void {
  const p = parent as Node & { moveBefore?: (n: Node, b: Node | null) => void };
  try { if (p.moveBefore && el.isConnected && parent.isConnected) { p.moveBefore(el, before); return; } } catch { /* 用下面的 */ }
  parent.insertBefore(el, before);
}

export function borrow(host: HTMLElement): void {
  for (const id of HOMES) {
    const el = document.getElementById(id);
    if (!el || el.parentElement === host) continue;
    if (!homes.has(el)) { const mark = document.createComment('rbt'); el.before(mark); homes.set(el, mark); }
    put(el, host, null);
  }
}
/** 放回原处。已经被另一处借走的不动 */
export function giveBack(host: HTMLElement): void {
  for (const [el, mark] of homes) {
    if (el.parentElement !== host || !mark.parentNode) continue;
    put(el, mark.parentNode, mark);
  }
  markShown([]);
}

const SHOW = 'rbt-ext-show', HEAD = 'rbt-ext-hd', BODY = 'rbt-ext-ct', KEEP = 'rbt-ext-hdbtn';
/** 只显示这几块；一块里只有一个折叠抽屉的，抽屉直接打开（用样式，不去点它） */
export function markShown(blocks: HTMLElement[]): void {
  document.querySelectorAll(`.${SHOW}, .${HEAD}, .${BODY}`).forEach((el) => el.classList.remove(SHOW, HEAD, BODY, KEEP));
  for (const el of blocks) {
    el.classList.add(SHOW);
    const tops = el.matches('.inline-drawer') ? [el] : [...el.querySelectorAll('.inline-drawer')].filter((d) => !el.contains(d.parentElement?.closest('.inline-drawer') ?? null));
    if (blocks.length !== 1 || tops.length !== 1) continue;
    const mine = (sel: string) => [...tops[0].querySelectorAll(sel)].find((x) => x.closest('.inline-drawer') === tops[0]);
    const body = mine('.inline-drawer-content');
    if (!body) continue;
    // 标题行里还有按钮的（酒馆自带「总结」的弹出按钮）：只藏标题，按钮留着
    const head = mine('.inline-drawer-header');
    head?.classList.add(HEAD);
    head?.classList.toggle(KEEP, !!head.querySelector('.menu_button'));
    body.classList.add(BODY);
  }
}
