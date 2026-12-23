/** 查一条正则写得对不对，按酒馆自己的读法（utils.js 的 regexFromString）：/内容/标志，或者不带斜杠直接写内容。 */
export interface RegexCheck { /** 写法有错时浏览器给的说明；没错是 '' */ error: string; /** 有没有 g：没有的话每段文字只换第一处 */ global: boolean }

export function checkRegex(source: string): RegexCheck {
  if (!source) return { error: '', global: true };
  try {
    const m = source.match(/(\/?)(.+)\1([a-z]*)/i)!;
    if (!m) return { error: 'Invalid regular expression', global: false };
    const re = m[3] && !/^(?!.*?(.).*?\1)[gmixXsuUAJ]+$/.test(m[3]) ? new RegExp(source) : new RegExp(m[2], m[3]);
    return { error: '', global: re.global };
  } catch (e) {
    return { error: (e as Error).message, global: false };
  }
}

/** 把一条往前或往后挪一位；到头了就原样返回。 */
export function shift<T extends { id: string }>(list: T[], id: string, by: -1 | 1): T[] {
  const i = list.findIndex((x) => x.id === id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
