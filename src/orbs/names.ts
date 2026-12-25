/** 悬浮球的名字（id、类名）：哪些刷新后还是同一个，哪些能用来认出是谁加的。纯计算，不碰页面。 */

/** 表示状态的、大家通用的类名：会变，或者到处都是 */
const STATE = /^(fa|fa-.+|ui-.+|interactable|active|open(ed)?|closed?|hidden|show(n|ing)?|visible|collapsed|expanded|dragging|moving|hover|focus|pressed|left|right|snapped|idle|on|off|dark|light|animate.*|flex-.+)$/i;

export const isState = (name: string): boolean => STATE.test(name);

/** 看着像每次随机生成的：有一段又有字母又有数字、6 个字以上，或者一长串数字 */
export function looksRandom(name: string): boolean {
  return /\d{4,}/.test(name) || name.split(/[-_]/).some((x) => x.length >= 6 && /\d.*\d/.test(x) && /[a-z]/i.test(x)) || /^[0-9a-f]{8,}$/i.test(name);
}

/** 刷新后还会是这个名字：代码里原样写着，或者不像随机的 */
export const isFixed = (name: string, inCode: (n: string) => boolean): boolean => !!name && !isState(name) && (inCode(name) || !looksRandom(name));

/** 够特别，不会碰巧出现在别家的代码里：有分隔、大写或非英文的字 */
export const isDistinct = (name: string): boolean => name.length >= 5 && !isState(name) && /[-_\d]|[a-z][A-Z]|[^\x00-\x7f]/.test(name);

/** 名字常是拼出来的（前缀 + "-ball"）：整个找不到时，从长到短试它的前几段，至少留两段 */
export function prefixes(name: string): string[] {
  const cut = [...name.matchAll(/[-_]+/g)].map((m) => m.index!).filter((i) => i > 0);
  return cut.slice(1).reverse().map((i) => name.slice(0, i)).filter((x) => x.length >= 5);
}

/** 只有一家的代码提到，才算是它的；没有或不止一家就不猜。先找完整的名字，再找前几段 */
export function ownerOf<T>(names: string[], code: [T, Set<string>][]): T | undefined {
  const good = names.filter(isDistinct);
  for (const list of [good, good.flatMap(prefixes)]) {
    for (const name of list) {
      const who = code.filter(([, words]) => words.has(name));
      if (who.length === 1) return who[0][0];
    }
  }
  return undefined;
}
