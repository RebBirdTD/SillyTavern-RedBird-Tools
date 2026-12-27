/**
 * 删掉的角色卡不会又冒出来。
 *
 * 酒馆在后台保存卡（刚打开新导入的卡、刚改过卡时），删卡时不等它。保存比删除晚到，
 * 服务器就按旧内容把文件重新写出来，头像变成问号；列表这时已经刷新过，要到下次导入或刷新页面才看到。
 * 这里在请求这一层排好先后，酒馆自己的删除按钮也管用：
 * - 删卡的请求，等这张卡正在进行的保存完成再发；
 * - 正在删的时候又来的保存，等删完再说。文件确实没了，就不发会重新建文件的那种保存。
 */
import { bodyText } from './chatGuard';
import { ctx } from './st';

const DELETE = /\/api\/characters\/delete(?:[?#]|$)/;
const EDIT = /\/api\/characters\/edit(?:[?#]|$)/;
const WRITE = /\/api\/characters\/(?:edit|edit-attribute|edit-avatar|merge-attributes)(?:[?#]|$)/;
/** 保存一直没有回复时，最多等这么久，不能让卡删不掉 */
const MAX_WAIT = 15000;

const urlOf = (input: RequestInfo | URL): string => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

/** 这个请求写的（删的）是哪张卡：头像文件名。认不出来是空的，照常放行。 */
async function cardOf(init?: RequestInit): Promise<string> {
  try {
    if (init?.body instanceof FormData) return String(init.body.get('avatar_url') ?? '');
    const b = JSON.parse((await bodyText(init)) || '{}');
    return String(b.avatar_url ?? b.avatar ?? '');
  } catch { return ''; }
}

/** `headers`：查文件还在不在时用的请求头。 */
export function guardCardDeletes(orig: typeof fetch, headers: () => HeadersInit): typeof fetch {
  /** 正在进行的保存 */
  const writes = new Map<string, Set<Promise<unknown>>>();
  /** 正在进行的删除 */
  const deletes = new Map<string, Promise<unknown>>();
  /** 这次打开页面后删过的。可能又导入了同名的，所以保存前还要问服务器文件在不在 */
  const deleted = new Set<string>();

  const exists = async (avatar: string): Promise<boolean> => {
    try { return (await orig('/api/characters/get', { method: 'POST', headers: headers(), cache: 'no-cache', body: JSON.stringify({ avatar_url: avatar }) })).status !== 404; } catch { return true; }
  };

  const remove = async (avatar: string, input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const busy = [...(writes.get(avatar) ?? [])];
    if (busy.length) await Promise.race([Promise.allSettled(busy), new Promise((r) => setTimeout(r, MAX_WAIT))]);
    const res = await orig(input, init);
    if (res.ok) deleted.add(avatar);
    return res;
  };

  const write = async (avatar: string, input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    await deletes.get(avatar)?.catch(() => { /* 没删成：照常保存 */ });
    if (deleted.has(avatar) && EDIT.test(urlOf(input))) {
      if (!(await exists(avatar))) {
        console.warn('[RedBird] 这张卡已经删除，不再保存', avatar);
        return new Response('OK', { status: 200 });
      }
      deleted.delete(avatar);
    }
    const p = orig(input, init);
    const set = writes.get(avatar) ?? new Set();
    writes.set(avatar, set.add(p));
    try { return await p; } finally { set.delete(p); if (!set.size) writes.delete(avatar); }
  };

  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlOf(input);
    const isDelete = DELETE.test(url);
    if (!isDelete && !WRITE.test(url)) return orig(input, init);
    const avatar = await cardOf(init);
    if (!avatar) return orig(input, init);
    if (!isDelete) return write(avatar, input, init);
    const p = remove(avatar, input, init);
    deletes.set(avatar, p);
    try { return await p; } finally { if (deletes.get(avatar) === p) deletes.delete(avatar); }
  }) as typeof fetch;
}

export function installCardDeleteGuard(): void {
  window.fetch = guardCardDeletes(window.fetch.bind(window), () => ctx().getRequestHeaders());
}
