/**
 * 消息「⋯」里别的扩展加的按钮，是谁加的。酒馆不记这个，所以到装着的扩展（和酒馆助手脚本）的代码里找按钮的类名：
 * 只有一家提到才算，都没提到或不止一家提到就当不知道，不猜。
 * 只在打开菜单、而且真有这样的按钮时才读代码；读过的留在内存里，刷新页面后重来。
 */
import { ctx, loaded } from '../st/st';
import { pluginName } from './flow/usage';
import { currentGroups, type ThNode } from './scripts/th';

const BASE = '/scripts/extensions/third-party/';
const MAX_FILES = 150;

let reading: Promise<Map<string, Set<string>>> | null = null;
const known = new Map<string, string>();

export const addWords = (to: Set<string>, text: string) => { for (const m of text.matchAll(/[\p{L}\p{N}_-]{5,}/gu)) to.add(m[0]); };

/** 一个扩展的代码里出现过的名字：从清单里的入口文件开始，顺着 import 往下读 */
async function codeOf(id: string): Promise<Set<string>> {
  const js = loaded.extensions?.getExtensionManifest?.(`third-party/${id}`)?.js;
  const words = new Set<string>();
  if (!js) return words;
  const root = new URL(`${BASE}${encodeURIComponent(id)}/`, location.href).href;
  const seen = new Set<string>();
  let queue = [new URL(String(js), root).href];
  while (queue.length && seen.size < MAX_FILES) {
    // 同一个文件有时带着不同的 ?v= 被引用几次：只读一次
    const now = queue.filter((u) => { const at = new URL(u).pathname; return !seen.has(at) && seen.size < MAX_FILES && !!seen.add(at); });
    queue = [];
    const texts = await Promise.all(now.map(async (u) => {
      try { const r = await fetch(u); return r.ok ? await r.text() : ''; } catch { return ''; }
    }));
    texts.forEach((text, i) => {
      // 只留代码里出现过的名字，不把整份代码留在内存里（手机上装几十个扩展时很占地方）
      addWords(words, text);
      for (const m of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
        const next = new URL(m[1], now[i]).href;
        if (next.startsWith(root)) queue.push(next);
      }
    });
  }
  return words;
}

/** 开着的扩展（文件夹名）→ 它的代码里出现过的名字。读一次留在内存里 */
export function extensionCode(): Promise<Map<string, Set<string>>> {
  return reading ??= (async () => {
    const off: string[] = ctx().extensionSettings?.disabledExtensions ?? [];
    const ids = ((loaded.extensions?.extensionNames ?? []) as string[])
      .filter((k) => k.startsWith('third-party/') && !off.includes(k)).map((k) => k.slice(12));
    const own = new URL(import.meta.url).pathname;
    const out = new Map<string, Set<string>>();
    // 一个一个读，不一下子发几百个请求
    for (const id of ids) {
      if (own.startsWith(`${BASE}${encodeURIComponent(id)}/`)) continue;
      out.set(id, await codeOf(id));
    }
    return out;
  })();
}

function scripts(): [string, Set<string>][] {
  const out: [string, Set<string>][] = [];
  const walk = (nodes: ThNode[]) => { for (const n of nodes) { if (!n.enabled) continue; if (n.type === 'folder') walk(n.scripts); else { const w = new Set<string>(); addWords(w, String((n as { content?: string }).content ?? '')); out.push([n.name, w]); } } };
  try { for (const g of currentGroups()) if (g.allowed) walk(g.nodes); } catch { /* 没装酒馆助手 */ }
  return out;
}

/** 按钮自己的类名和 id（图标、酒馆通用的不算） */
export const tokens = (el: Element) => [el.id, ...el.classList].filter((c) => c.length > 4 && !/^(fa-|mes_button$|interactable$|menu_button|right_menu_button$)/.test(c));

/** 是哪个扩展或脚本加的；认不出返回 '' */
export const buttonSource = (el: Element): Promise<string> => sourceOf(tokens(el));

/** 代码里只有一家提到这些名字，就是它加的 */
export async function sourceOf(names: string[]): Promise<string> {
  const key = names.join(' ');
  if (!key) return '';
  const hit = known.get(key);
  if (hit !== undefined) return hit;
  const ext = [...(await extensionCode())].map(([id, code]): [string, Set<string>] => [pluginName(`third-party/${id}`), code]);
  const mine = scripts();
  for (const name of names) {
    const who = new Set([...ext, ...mine].filter(([, code]) => code.has(name)).map(([n]) => n));
    if (who.size !== 1) continue;
    const n = [...who][0];
    // 脚本跟着角色卡和预设变，不记
    if (ext.some(([x]) => x === n)) known.set(key, n);
    return n;
  }
  return '';
}
