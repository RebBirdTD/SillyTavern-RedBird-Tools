/**
 * 换了头像，页面上所有同一张图马上换成新的。
 *
 * 酒馆换角色卡头像后会重新下载缩略图，再把页面上地址以「/thumbnail…」开头的图重设一遍，但重设时写回去的是完整地址
 * （http://…/thumbnail…），所以第二次换时就认不出来了：左栏、顶栏、聊天里的头像都停在旧图，要刷新网页才变。
 * 「替换角色卡」时，酒馆开着聊天才重新下载，而且不换页面上的图；在首页替换时连下载都没有。
 * 这里等新图下载完，按「哪种图、哪个文件」去找页面上的图，不比较地址的写法。
 */
import { forgetSharp } from '../shell/sharpImg';
import { avatarOf, type AvatarRef } from '../core/avatarUrl';
import { restampPersona } from './personas';

const IMPORT = /\/api\/characters\/import(?:[?#]|$)/;

function refresh(changed: AvatarRef): void {
  if (changed.kind === 'avatar') forgetSharp(changed.file);
  const t = changed.kind === 'persona' || changed.kind === 'personaFull' ? restampPersona(changed.file) : 0;
  for (const img of document.images) {
    const src = img.getAttribute('src');
    const ref = src ? avatarOf(src, location.href) : null;
    if (!src || !ref || ref.kind !== changed.kind || ref.file !== changed.file) continue;
    const u = new URL(src, location.href);
    if (u.searchParams.has('t')) u.searchParams.set('t', String(t || Date.now()));
    // 先清空再写回，浏览器才会重新取图。写完整地址：酒馆自己那一步就不会把同一批图再换一遍
    img.src = '';
    img.src = u.href;
  }
}

const quiet = (p: Promise<unknown>): void => { p.catch(() => { /* 换不了就等下次刷新网页 */ }); };

export function installAvatarRefresh(): void {
  const orig = window.fetch;
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const p = orig.call(window, input, init);
    // cache: 'reload' 是酒馆（和工具箱）换掉旧图时才用的写法，平时的请求在这里只多看一眼
    const cache = init?.cache ?? (input instanceof Request ? input.cache : undefined);
    const url = input instanceof Request ? input.url : String(input);
    const changed = cache === 'reload' ? avatarOf(url, location.href) : null;
    // 等整张图下载完、进了浏览器缓存再换。读的是副本，出错也不影响酒馆拿到的回复
    if (changed) quiet(p.then(async (res) => { if (res.ok) { await res.clone().arrayBuffer(); refresh(changed); } }));
    else if (IMPORT.test(url) && init?.body instanceof FormData && init.body.get('preserved_name')) {
      quiet(p.then(async (res) => {
        const name = res.ok ? (await res.clone().json())?.file_name : '';
        if (name) await window.fetch(`/thumbnail?type=avatar&file=${encodeURIComponent(`${name}.png`)}`, { cache: 'reload' });
      }));
    }
    return p;
  }) as typeof fetch;
}
