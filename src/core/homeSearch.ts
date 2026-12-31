/** 首页搜索：在哪几个字上搜到的（标蓝用）、搜到的排先后。比较的规则和 matchSearch 一样 */
import { searchKey } from './text';

/** q 在 text 里从第几个字到第几个字；没有是 null。空格、分隔号不算，所以「雨 夜」里也能标出「雨夜」 */
export function hitRange(text: string, q: string): [number, number] | null {
  const want = searchKey(q);
  if (!want || !searchKey(text).includes(want)) return null;
  let key = '';
  const at: number[] = [];
  const ends: number[] = [];
  let i = 0;
  for (const ch of text) {
    const k = searchKey(ch);
    for (let j = 0; j < k.length; j++) { at.push(i); ends.push(i + ch.length); }
    key += k;
    i += ch.length;
  }
  const from = key.indexOf(want);
  return from < 0 ? null : [at[from], ends[from + want.length - 1]];
}

export interface Findable { name: string; /** 名字以外也搜的 */ also?: string[]; now?: boolean }

/** 每样东西比较用的字只算一次：最后一条消息可能有几千字，打一个字算一遍会卡 */
const keys = new WeakMap<Findable, string[]>();
function keysOf(x: Findable): string[] {
  let k = keys.get(x);
  if (!k) keys.set(x, k = [x.name, ...(x.also ?? [])].map(searchKey));
  return k;
}

/** 搜到的，排好先后：当前的、名字开头就是、名字里有、别处有；同一档里保持原来的次序 */
export function findIn<T extends Findable>(list: T[], q: string): T[] {
  const want = searchKey(q);
  if (!want) return [];
  const rank = (x: T): number => {
    const k = keysOf(x)[0];
    return x.now ? 0 : k.startsWith(want) ? 1 : k.includes(want) ? 2 : 3;
  };
  return list.filter((x) => keysOf(x).some((k) => k.includes(want))).map((x) => [rank(x), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
}
