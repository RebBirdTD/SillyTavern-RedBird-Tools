import { describe, expect, it } from 'vitest';
import { avatarOf } from './avatarUrl';

const base = 'http://h:8000/';
describe('avatarOf', () => {
  it('同一张图的几种写法认成同一张', () => {
    for (const name of ["D'Arc.png", '小 鸟.png', 'a&b#2.png', '100%.png', 'Pat&t=123.png']) {
      const short = `/thumbnail?type=avatar&file=${encodeURIComponent(name)}`;
      for (const u of [short, new URL(short, base).href, `${short}&t=5`]) expect(avatarOf(u, base)).toEqual({ kind: 'avatar', file: name });
      const full = `User Avatars/${encodeURIComponent(name)}`;
      for (const u of [full, new URL(full, base).href, `${full}?t=5`]) expect(avatarOf(u, base)).toEqual({ kind: 'personaFull', file: name });
    }
  });
  it('别的图不认', () => {
    for (const u of ['', 'img/five.png', 'blob:http://h:8000/x', '/thumbnail?type=bg&file=a.png', 'http://other/thumbnail?type=avatar&file=a.png', 'characters/joy/smile.png', 'characters/100%.png', `data:image/png;base64,${'A'.repeat(1_000_000)}`]) expect(avatarOf(u, base)).toBe(null);
  });
});
