/** 球是谁加的：先看酒馆助手脚本自己留的标记，再到开着的扩展、脚本、正则的代码里找它的名字。只有一家提到才算，认不出就说来源未知。 */
import { isAllowed, isOn, RX_SCOPES, scriptsOf, type RxScope } from '../ext/regex';
import { addWords, extensionCode } from '../tools/buttonSource';
import { pluginName } from '../tools/flow/usage';
import { currentGroups, type ThGroup, type ThNode } from '../tools/scripts/th';
import { chain } from './find';
import { ownerOf } from './names';

export type Source =
  | { kind: 'ext'; key: string; name: string }
  | { kind: 'script'; group: ThGroup; id: string; name: string }
  | { kind: 'regex'; scope: RxScope; id: string; name: string };
export type Code = [Source, Set<string>][];

const words = (text: string) => { const w = new Set<string>(); addWords(w, text); return w; };

function scripts(): Code {
  const out: Code = [];
  const walk = (group: ThGroup, nodes: ThNode[]) => {
    for (const n of nodes) {
      if (!n.enabled) continue;
      if (n.type === 'folder') walk(group, n.scripts);
      else out.push([{ kind: 'script', group, id: n.id, name: n.name }, words(String((n as { content?: string }).content ?? ''))]);
    }
  };
  try { for (const g of currentGroups()) if (g.allowed) walk(g, g.nodes); } catch { /* 没装酒馆助手 */ }
  return out;
}

function regexes(): Code {
  try {
    return RX_SCOPES.filter(isAllowed).flatMap((scope) => scriptsOf(scope).filter((s) => isOn(scope, s))
      .map((s): Code[number] => [{ kind: 'regex', scope, id: String(s.id), name: String(s.scriptName ?? '') }, words(String(s.replaceString ?? ''))]));
  } catch { return []; }
}

/** 现在开着的所有东西的代码。扩展的读一次就记住；脚本和正则跟着角色卡、预设变，每次重读 */
export async function readCode(): Promise<Code> {
  const ext = [...(await extensionCode())].map(([id, w]): Code[number] => [{ kind: 'ext', key: `third-party/${id}`, name: pluginName(`third-party/${id}`) }, w]);
  return [...ext, ...scripts(), ...regexes()];
}

export function sourceOfOrb(el: Element, code: Code): Source | undefined {
  const up = chain(el);
  const ids = up.flatMap((e) => [e.getAttribute('script_id') ?? '', e.id]).filter(Boolean);
  const marked = code.find(([s]) => s.kind === 'script' && !!s.id && ids.some((x) => x === s.id || (s.id.length > 20 && x.includes(s.id))));
  if (marked) return marked[0];
  return ownerOf(up.flatMap((e) => [e.id, ...e.classList]).filter(Boolean), code);
}
