/**
 * 一段代码里提到了哪些名字（中间可以有 . : / =；要整个对上，"abc" 不算 "abc-def"）。
 * 扩展的代码动辄几 MB：拆成词再查，手机上要卡好几秒；直接找这几个名字快十几倍。
 */
const WORD = /^(?=.{5})[\p{L}\p{N}_-]+(?:[.:/=]+[\p{L}\p{N}_-]+)*$/u;
const PART = /[\p{L}\p{N}_-]/u;

export function namesIn(names: Iterable<string>): (text: string) => string[] {
  // 长的在前：同一个位置先试完整的
  const list = [...new Set(names)].filter((n) => WORD.test(n)).sort((a, b) => b.length - a.length);
  if (!list.length) return () => [];
  // 前后是不是断开的自己看，不用 (?<!)：iOS 16.4 以前的系统不认
  const re = new RegExp(list.map((n) => n.replaceAll('.', '\\.')).join('|'), 'gu');
  return (text) => {
    const hit = new Set<string>();
    for (const m of text.matchAll(re)) {
      const end = m.index + m[0].length;
      // 名字里外都是同一类字符，断开处只看相邻的一个
      if ((m.index === 0 || !PART.test(at(text, m.index - 1))) && (end >= text.length || !PART.test(String.fromCodePoint(text.codePointAt(end)!)))
        // id=a 不能当成 id=a.b 的一部分（phone 后面跟着 .addEventListener 是正常的）
        && !(m[0].includes('=') && /^[.:/][\p{L}\p{N}_-]/u.test(text.slice(end, end + 3)))) hit.add(m[0]);
    }
    return [...hit];
  };
}

/** 往前的一个字（可能占两格） */
function at(text: string, i: number): string {
  const c = text.charCodeAt(i);
  return c >= 0xdc00 && c <= 0xdfff && i > 0 ? text.slice(i - 1, i + 1) : text[i];
}
