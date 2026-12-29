/**
 * 消息「⋯」里别的扩展加的按钮，是谁加的。酒馆不记这个，所以到装着的扩展（和酒馆助手脚本）的代码里找按钮的类名：
 * 只有一家提到才算，都没提到或不止一家提到就当不知道，不猜。
 * 只在打开菜单、而且真有这样的按钮时才读代码；查到的记在内存里，刷新页面后重来。
 */
import { namesIn } from '../core/findNames';
import { ctx, loaded } from '../st/st';
import { pluginName } from './flow/usage';
import { currentGroups, type ThNode } from './scripts/th';

const BASE = '/scripts/extensions/third-party/';
const MAX_FILES = 150;
/** 一个文件这么久还没读完就先跳过，不让后面的都等着 */
const FILE_MS = 15_000;

const known = new Map<string, Owner>();

/** 一个扩展的每个代码文件：从清单里的入口文件开始，顺着 import 往下读。返回有没有读全。读完就放手，不把代码留在内存里（手机上装几十个扩展时很占地方） */
async function readFiles(id: string, cache: RequestCache, each: (text: string) => void): Promise<boolean> {
  let whole = true;
  const js = loaded.extensions?.getExtensionManifest?.(`third-party/${id}`)?.js;
  if (!js) return true;
  const root = new URL(`${BASE}${encodeURIComponent(id)}/`, location.href).href;
  const seen = new Set<string>();
  let queue = [new URL(String(js), root).href];
  while (queue.length && seen.size < MAX_FILES) {
    // 同一个文件有时带着不同的 ?v= 被引用几次：只读一次
    const now = queue.filter((u) => { const at = new URL(u).pathname; return !seen.has(at) && seen.size < MAX_FILES && !!seen.add(at); });
    queue = [];
    const texts = await Promise.all(now.map(async (u) => {
      const stop = new AbortController(), timer = setTimeout(() => stop.abort(), FILE_MS);
      try {
        const r = await fetch(u, { cache, signal: stop.signal });
        if (r.status >= 500) whole = false;
        return r.ok ? await r.text() : ''; // 没有这个文件（404）就是没有，不用再试
      } catch { whole = false; return ''; } finally { clearTimeout(timer); }
    }));
    texts.forEach((text, i) => {
      each(text);
      for (const m of text.matchAll(/(?:from|import)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
        const next = new URL(m[1], now[i]).href;
        if (next.startsWith(root)) queue.push(next);
      }
    });
  }
  return whole;
}

type Found = Map<string, Set<string>>;
/** 每个扩展的代码里提到了哪些问过的名字 */
const found: Found = new Map();
/** 每个扩展已经查过的名字：读全了才算查过，没读全的下次再查 */
const asked = new Map<string, Set<string>>();
let missing = false;
let waiting = new Set<string>();
let next: Promise<Found> | null = null;
let last: Promise<unknown> = Promise.resolve();

/** 自己装的、开着的扩展，不算红鸟 */
function running(): string[] {
  const off: string[] = ctx().extensionSettings?.disabledExtensions ?? [];
  const own = new URL(import.meta.url).pathname;
  return ((loaded.extensions?.extensionNames ?? []) as string[])
    .filter((k) => k.startsWith('third-party/') && !off.includes(k)).map((k) => k.slice(12))
    .filter((id) => !own.startsWith(`${BASE}${encodeURIComponent(id)}/`));
}

/** 开着的扩展（文件夹名）→ 它的代码里提到了这些名字里的哪些。同时来问的合成一次读 */
export function extensionsNaming(names: string[]): Promise<Found> {
  const ids = running();
  for (const n of names) if (ids.some((id) => !asked.get(id)?.has(n))) waiting.add(n);
  if (!waiting.size) return last.then(() => found);
  if (next) return next;
  const run = last.then(() => new Promise((go) => setTimeout(go, 0))).then(async () => {
    const names = [...waiting];
    waiting = new Set(); next = null; missing = false;
    // 一个一个读，不一下子发几百个请求
    for (const id of running()) {
      const done = asked.get(id) ?? new Set<string>(), want = names.filter((n) => !done.has(n));
      if (!want.length) continue;
      const has = found.get(id) ?? new Set<string>(), pick = namesIn(want);
      found.set(id, has);
      const whole = await readFiles(id, done.size ? 'force-cache' : 'default', (text) => pick(text).forEach((n) => has.add(n)));
      if (whole) asked.set(id, new Set([...done, ...want])); else missing = true;
    }
    return found;
  });
  last = run.catch(() => {});
  return next = run;
}

function scripts(names: string[]): [string, Set<string>][] {
  const out: [string, Set<string>][] = [], pick = namesIn(names);
  const walk = (nodes: ThNode[]) => { for (const n of nodes) { if (!n.enabled) continue; if (n.type === 'folder') walk(n.scripts); else out.push([n.name, new Set(pick(String((n as { content?: string }).content ?? '')))]); } };
  try { for (const g of currentGroups()) if (g.allowed) walk(g.nodes); } catch { /* 没装酒馆助手 */ }
  return out;
}

/** 按钮自己的类名和 id（图标、酒馆通用的不算） */
export const tokens = (el: Element) => [el.id, ...el.classList].filter((c) => c.length > 4 && !/^(fa-|mes_button$|interactable$|menu_button|right_menu_button$)/.test(c));

/** 是哪个扩展或脚本加的；认不出返回 '' */
export const buttonSource = (el: Element): Promise<string> => sourceOf(tokens(el));

/** 哪一家：显示的名字；是扩展的话带文件夹名，酒馆助手脚本没有 */
export interface Owner { name: string; ext?: string }

export const sourceOf = async (names: string[]): Promise<string> => (await ownerOfNames(names))?.name ?? '';

/** 代码里只有一家提到这些名字，就是它加的；认不出返回 null */
export async function ownerOfNames(names: string[]): Promise<Owner | null> {
  const key = names.join(' ');
  if (!key) return null;
  const hit = known.get(key);
  if (hit !== undefined) return hit;
  const ext = [...(await extensionsNaming(names))].map(([id, code]): [string, Set<string>, string] => [pluginName(`third-party/${id}`), code, id]);
  const mine = scripts(names);
  for (const name of names) {
    const who = new Set([...ext, ...mine].filter(([, code]) => code.has(name)).map(([n]) => n));
    if (who.size !== 1) continue;
    const n = [...who][0];
    const owner: Owner = { name: n, ext: ext.find(([x, code]) => x === n && code.has(name))?.[2] };
    // 脚本跟着角色卡和预设变，不记；有扩展没读全时，可能还有别家也提到，也不记
    if (!missing && owner.ext) known.set(key, owner);
    return owner;
  }
  return null;
}
