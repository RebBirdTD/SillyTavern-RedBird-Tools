/**
 * 换了头像，页面上所有同一张图马上换成新的。
 *
 * 酒馆换角色卡头像后会重新下载缩略图，再把页面上地址以「/thumbnail…」开头的图重设一遍，但重设时写回去的是完整地址
 * （http://…/thumbnail…），所以第二次换时就认不出来了：左栏、顶栏、聊天里的头像都停在旧图，要刷新网页才变。
 * 「替换角色卡」时酒馆只重新下载，不换页面上的图。
 * 这里等酒馆（或工具箱）重新下载完，按解析后的地址去找图，并写回短地址，酒馆自己那一步以后也认得出。
 */
import { forgetSharp } from '../shell/sharpImg';
import { restampPersona } from './personas';

const AVATAR = /^(?:\/thumbnail\?type=(?:avatar|persona)&file=|\/?characters\/|\/?User Avatars\/)/;

/** 解析后的地址，去掉工具箱加的时间；写法不同（完整地址、有没有转码）的同一张图结果一样。 */
function key(url: string): string {
  const u = new URL(url, location.href);
  u.searchParams.delete('t');
  return `${u.origin}${decodeURIComponent(u.pathname)}?${u.searchParams}`;
}

function refresh(url: string): void {
  const u = new URL(url, location.href);
  const file = u.searchParams.get('file') ?? decodeURIComponent(u.pathname.split('/').pop() ?? '');
  if (u.searchParams.get('type') === 'avatar') forgetSharp(file);
  const t = u.searchParams.get('type') === 'persona' || /User(?: |%20)Avatars\//.test(u.pathname) ? restampPersona(file) : 0;
  const want = key(url);
  for (const img of document.images) {
    const src = img.getAttribute('src');
    if (!src || !src.includes(file) && !src.includes(encodeURIComponent(file))) continue;
    try {
      if (key(src) !== want) continue;
      const timed = /[?&]t=\d+/.test(src);
      // 先清空再写回，浏览器才会重新取图
      img.src = '';
      img.src = timed ? src.replace(/([?&]t=)\d+/, `$1${t || Date.now()}`) : url;
    } catch { /* 地址不规范的图不管 */ }
  }
}

export function installAvatarRefresh(): void {
  const orig = window.fetch;
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const p = orig.call(window, input, init);
    // cache: 'reload' 是酒馆换掉旧图时才用的写法，平时的请求在这里只多看一眼
    if (init?.cache !== 'reload' || typeof input !== 'string' || !AVATAR.test(input)) return p;
    return p.then((res) => {
      // 等整张图下载完、进了浏览器缓存再换
      if (res.ok) void res.clone().arrayBuffer().then(() => refresh(input)).catch(() => { /* 换不了就等下次刷新网页 */ });
      return res;
    });
  }) as typeof fetch;
}
