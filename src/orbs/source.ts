/** 球是谁加的：先看酒馆助手脚本自己留的标记，再到开着的扩展、脚本、正则的代码里找它的名字。只有一家提到才算，认不出就说来源未知。 */
import { isAllowed, RX_SCOPES, scriptsOf, type RxScope } from '../ext/regex';
import { namesIn } from '../core/findNames';
import { extensionsNaming } from '../tools/buttonSource';
import { pluginName } from '../tools/flow/usage';
import { currentGroups, type ThGroup, type ThNode } from '../tools/scripts/th';
import { chain, nativeClasses } from './find';
import { isState, ownerOf, prefixes } from './names';

export type Source =
  | { kind: 'ext'; key: string; name: string }
  | { kind: 'script'; group: ThGroup; id: string; name: string }
  | { kind: 'regex'; scope: RxScope; id: string; name: string };
/** 每一家的代码里，提到了要找的名字里的哪些 */
export type Code = [Source, Set<string>][];
type Pick = (text: string) => string[];

/** 一个球身上能用来认它的：外面几层的标记、id 和类名。球可能不停重建，要在它还在页面上时记下来 */
export interface Labels { ids: string[]; /** 从球自己往外，一层一组 */ names: string[][]; tags: string[] }
export function labelsOf(el: Element): Labels {
  const up = chain(el);
  return {
    ids: up.flatMap((e) => [e.getAttribute('script_id') ?? '', e.id]).filter(Boolean),
    names: up.map((e) => [e.id, ...e.classList].filter((n) => n && !nativeClasses.has(n))),
    tags: up.map((e) => e.localName).filter((x) => x.includes('-')),
  };
}

function scripts(pick: Pick): Code {
  const out: Code = [];
  const walk = (group: ThGroup, nodes: ThNode[]) => {
    for (const n of nodes) {
      if (!n.enabled) continue;
      if (n.type === 'folder') walk(group, n.scripts);
      else out.push([{ kind: 'script', group, id: n.id, name: n.name }, new Set(pick(String((n as { content?: string }).content ?? '')))]);
    }
  };
  try { for (const g of currentGroups()) if (g.allowed) walk(g, g.nodes); } catch { /* 没装酒馆助手 */ }
  return out;
}

function regexes(pick: Pick): Code {
  try {
    return RX_SCOPES.filter(isAllowed).flatMap((scope) => scriptsOf(scope).filter((s) => !s.disabled) // 现在真的在用的：卡单独开关过的，按这张卡的算
     
      .map((s): Code[number] => [{ kind: 'regex', scope, id: String(s.id), name: String(s.scriptName ?? '') }, new Set(pick(String(s.replaceString ?? '')))]));
  } catch { return []; }
}

/** 到现在开着的所有东西的代码里找这些球的名字。扩展的查过就记住；脚本和正则跟着角色卡、预设变，每次重查 */
export async function readCode(all: Labels[]): Promise<Code> {
  const own = all.flatMap((l) => [...l.names.flat(), ...l.tags]).filter((n) => !isState(n));
  const names = [...new Set([...own, ...own.flatMap(prefixes)])], pick = namesIn(names);
  const ext = [...(await extensionsNaming(names))].map(([id, w]): Code[number] => [{ kind: 'ext', key: `third-party/${id}`, name: pluginName(`third-party/${id}`) }, w]);
  return [...ext, ...scripts(pick), ...regexes(pick)];
}

export function sourceOfOrb({ ids, names }: Labels, code: Code): Source | undefined {
  const marked = code.find(([s]) => s.kind === 'script' && !!s.id && ids.some((x) => x === s.id || (s.id.length > 20 && x.includes(s.id))));
  if (marked) return marked[0];
  // 球自己的名字最可靠，认不出再看外面一层
  for (const list of names) { const who = ownerOf(list, code); if (who) return who; }
  return undefined;
}
