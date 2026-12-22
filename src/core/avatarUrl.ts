/** 这个地址是哪张头像。同一张图有几种写法（短地址、完整地址、有没有转码、工具箱加的时间），认出来的结果都一样。 */
export interface AvatarRef { kind: 'avatar' | 'persona' | 'avatarFull' | 'personaFull'; file: string }

export function avatarOf(url: string, base: string): AvatarRef | null {
  // 先粗看一眼：data: 图片可能有几 MB，不拿去解析
  if (!/^[^,]{0,300}(?:\/thumbnail\?|characters\/|User(?: |%20)Avatars\/)/.test(url.slice(0, 400))) return null;
  try {
    const u = new URL(url, base);
    if (u.origin !== new URL(base).origin) return null;
    const type = u.searchParams.get('type');
    const file = u.searchParams.get('file');
    if (u.pathname === '/thumbnail') return file && (type === 'avatar' || type === 'persona') ? { kind: type, file } : null;
    const m = /^\/(characters|User%20Avatars)\/([^/]+)$/.exec(u.pathname);
    return m ? { kind: m[1] === 'characters' ? 'avatarFull' : 'personaFull', file: decodeURIComponent(m[2]) } : null;
  } catch {
    return null;
  }
}
