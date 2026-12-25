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

let reading: Promise<Map<string, string>> | null = null;
const known = new Map<string, string>();

/** 一个扩展的全部代码：从清单里的入口文件开始，顺着 import 往下读 */
async function codeOf(id: string): Promise<string> {
  const js = loaded.extensions?.getExtensionManifest?.(`third-party/${id}`)?.js;
  if (!js) return '';
  const root = new URL(`${BASE}${encodeURIComponent(id)}/`, location.href).href;
  const seen = new Set<string>();
  let queue = [new URL(String(js), root).href];
  let code = '';
  while (queue.length && seen.size < MAX_FILES) {
    const now = [...new Set(queue)].filter((u) => !seen.has(u)).slice(0, MAX_FILES - seen.size);
    queue = [];
    for (const u of now) seen.add(u);
    const texts = await Promise.all(now.map(async (u) => {
      try { const r = await fetch(u); return r.ok ? await r.text() : ''; } catch { return ''; }
    }));
    texts.forEach((text, i) => {
      code += `\n${text}`;
      for (const m of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
        const next = new URL(m[1], now[i]).href;
        if (next.startsWith(root)) queue.push(next);
      }
    });
  }
  return code;
}

function readAll(): Promise<Map<string, string>> {
  return reading ??= (async () => {
    const off: string[] = ctx().extensionSettings?.disabledExtensions ?? [];
    const ids = ((loaded.extensions?.extensionNames ?? []) as string[])
      .filter((k) => k.startsWith('third-party/') && !off.includes(k)).map((k) => k.slice(12));
    const own = new URL(import.meta.url).pathname;
    const out = new Map<string, string>();
    await Promise.all(ids.map(async (id) => {
      if (own.startsWith(`${BASE}${encodeURIComponent(id)}/`)) return;
      out.set(pluginName(`third-party/${id}`), await codeOf(id));
    }));
    return out;
  })();
}

function scripts(): [string, string][] {
  const out: [string, string][] = [];
  const walk = (nodes: ThNode[]) => { for (const n of nodes) { if (n.type === 'folder') walk(n.scripts); else out.push([n.name, String((n as { content?: string }).content ?? '')]); } };
  try { for (const g of currentGroups()) walk(g.nodes); } catch { /* 没装酒馆助手 */ }
  return out;
}

/** 按钮自己的类名和 id（图标、酒馆通用的不算） */
const tokens = (el: Element) => [el.id, ...el.classList].filter((c) => c.length > 4 && !/^(fa-|mes_button$|interactable$|menu_button|right_menu_button$)/.test(c));

/** 是哪个扩展或脚本加的；认不出返回 '' */
export async function buttonSource(el: Element): Promise<string> {
  const names = tokens(el);
  const key = names.join(' ');
  if (!key) return '';
  const hit = known.get(key);
  if (hit) return hit;
  const all = [...(await readAll()), ...scripts()];
  for (const name of names) {
    const who = new Set(all.filter(([, code]) => code.includes(name)).map(([n]) => n));
    if (who.size === 1) { const n = [...who][0]; known.set(key, n); return n; }
  }
  return '';
}
