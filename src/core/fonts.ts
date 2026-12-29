/** 聊天字体：玩家加的字体存成什么样，谷歌字体的名字怎么认。 */
export interface ChatFont {
  id: string;
  /** 列表里显示的名字 */
  name: string;
  kind: 'file' | 'google';
  /** file：酒馆里的地址（/user/files/…）和大小（字节） */
  path?: string;
  size?: number;
  /** google：谷歌字体里的名字 */
  family?: string;
  /** google：有没有粗体。没有时浏览器自己加粗 */
  bold?: boolean;
}

const FAMILY = /^[A-Za-z0-9][A-Za-z0-9 ]{0,60}$/;

/**
 * 从玩家粘贴的东西里认出谷歌字体的名字：直接写名字、字体页的网址（/specimen/…），或者网页代码里的样式地址（family=…）。
 * 认不出返回 null。名字只留字母、数字和空格，写进网址和 CSS 都安全。
 */
export function googleFamily(input: string): string | null {
  let s = input.trim();
  const m = s.match(/[?&;]family=([^&:"'>\s]+)/) ?? s.match(/fonts\.google\.com\/(?:[a-z]+\/)?specimen\/([^/?#"'\s]+)/i);
  if (m) {
    try { s = decodeURIComponent(m[1]).split(':')[0]; } catch { return null; }
  } else if (/[:/]/.test(s)) return null;
  s = s.replace(/\+/g, ' ').replace(/\s+/g, ' ').trim();
  return FAMILY.test(s) ? s : null;
}

/** 谷歌字体的样式地址。text：只要这几个字（画示例用，几 KB） */
export function googleCss(family: string, { bold, text }: { bold?: boolean; text?: string } = {}): string {
  const f = family.replace(/ /g, '+');
  return `https://fonts.googleapis.com/css2?family=${f}${bold ? ':wght@400;700' : ''}${text ? `&text=${encodeURIComponent(text)}` : ''}&display=swap`;
}

/** 设置里存的字体要写进 CSS、还会拿去删文件：不是自己存的样子就不认（设置可能从别处导入，或者被改过） */
export function validFonts(raw: unknown): ChatFont[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((f): f is ChatFont => !!f && typeof f.name === 'string' && /^[a-z0-9]+$/.test(f.id) && (
    f.kind === 'google' ? typeof f.family === 'string' && FAMILY.test(f.family) : f.kind === 'file' && /^\/user\/files\/rbt-font-[a-z0-9]+\.(ttf|otf|woff2?)$/.test(f.path)));
}

export const FONT_EXT = ['ttf', 'otf', 'woff', 'woff2'];
export const fontExt = (file: string): string | null => {
  const e = file.split('.').pop()?.toLowerCase() ?? '';
  return FONT_EXT.includes(e) ? e : null;
};
