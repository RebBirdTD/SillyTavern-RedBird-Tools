/** 查一条正则写得对不对，按酒馆自己的读法（utils.js 的 regexFromString）：/内容/标志，或者不带斜杠直接写内容。 */
export interface RegexCheck { /** 写法有错时浏览器给的说明；没错是 '' */ error: string; /** 有没有 g：没有的话每段文字只换第一处 */ global: boolean }

/** 酒馆会用的那个 RegExp；写法有错时抛出浏览器的说明。 */
function build(source: string): RegExp {
  const m = source.match(/(\/?)(.+)\1([a-z]*)/i);
  if (!m) throw new Error('Invalid regular expression');
  return m[3] && !/^(?!.*?(.).*?\1)[gmixXsuUAJ]+$/.test(m[3]) ? new RegExp(source) : new RegExp(m[2], m[3]);
}

export function parseRegex(source: string): RegExp | null {
  if (!source) return null;
  try { return build(source); } catch { return null; }
}

export function checkRegex(source: string): RegexCheck {
  if (!source) return { error: '', global: true };
  try { return { error: '', global: build(source).global }; } catch (e) { return { error: (e as Error).message, global: false }; }
}
