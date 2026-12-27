/**
 * 删掉的角色卡不会又冒出来。
 *
 * 酒馆在后台保存卡（刚打开新导入的卡、刚改过卡时），删卡时不等它。保存比删除晚到，
 * 服务器就按旧内容把文件重新写出来，头像变成问号；列表这时已经刷新过，要到下次导入或刷新页面才看到。
 * 这里在请求这一层排好先后，酒馆自己的删除按钮也管用：
 * - 删卡的请求，等这张卡正在进行的保存完成再发。一直等不到就不删，告诉酒馆没删成；
 * - 正在删的时候又来的保存，等删完再说。删过的卡，保存前先问服务器文件在不在（可能又导入了同名的），不在就不发。
 * 每个请求都要先登记再等，不能反过来：登记前等一下，另一个请求就看不到它。
 */
import { ctx } from './st';

const DELETE = /\/api\/characters\/delete(?:[?#]|$)/;
const EDIT = /\/api\/characters\/edit(?:[?#]|$)/;
const WRITE = /\/api\/characters\/(?:edit|edit-attribute|edit-avatar|merge-attributes)(?:[?#]|$)/;
/** 保存最多等这么久 */
const MAX_WAIT = 30000;

const urlOf = (input: RequestInfo | URL): string => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

/** 这个请求写的（删的）是哪张卡：头像文件名。认不出来是空的，照常放行。 */
function cardOf(init?: RequestInit): string {
  try {
    if (init?.body instanceof FormData) return String(init.body.get('avatar_url') ?? '');
    const b = JSON.parse(typeof init?.body === 'string' ? init.body : '{}');
    return String(b.avatar_url ?? b.avatar ?? '');
  } catch { return ''; }
}

/** `headers`：查文件还在不在时用的请求头。 */
export function guardCardDeletes(orig: typeof fetch, headers: () => HeadersInit, maxWait = MAX_WAIT): typeof fetch {
  /** 正在进行的保存 */
  const writes = new Map<string, Set<Promise<unknown>>>();
  /** 正在进行的删除 */
  const deletes = new Map<string, Promise<unknown>>();
  /** 发过删除请求的（没删成的也算：删聊天失败时酒馆会报错，卡却已经没了），还没确认文件在 */
  const deleted = new Set<string>();
  /** 保存正在排队的卡。确认文件在以后，也要等排着的都做完，后来的才能照常直接发 */
  const queued = new Set<string>();

  /** 等这些请求做完，成没成都算。超时返回 false */
  const settled = async (list: Promise<unknown>[]): Promise<boolean> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = await Promise.race([Promise.allSettled(list).then(() => true), new Promise<boolean>((r) => { timer = setTimeout(() => r(false), maxWait); })]);
    clearTimeout(timer);
    return done;
  };

  const check = (avatar: string): Promise<Response> => orig('/api/characters/get', { method: 'POST', headers: headers(), cache: 'no-cache', body: JSON.stringify({ avatar_url: avatar }), signal: AbortSignal.timeout(maxWait) });
  const tooLate = (): Response => new Response('', { status: 504, statusText: 'An earlier request for this character has not finished' });

  const remove = async (avatar: string, busy: Promise<unknown>[], input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    // 等不到就不删：现在删，晚到的保存又会把它写回来
    if (busy.length && !(await settled(busy))) return tooLate();
    deleted.add(avatar);
    return orig(input, init);
  };

  const write = async (avatar: string, before: Promise<unknown>[], input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    // 等不到就不存：删除可能还没轮到，现在存了又会写回来
    if (before.length && !(await settled(before))) return tooLate();
    // 只有这一种保存会重新建文件，别的在文件没了时自己会失败
    if (deleted.has(avatar) && EDIT.test(urlOf(input))) {
      const res = await check(avatar);
      if (res.status === 404) {
        console.warn('[RedBird] 这张卡已经删除，不再保存', avatar);
        return new Response('OK', { status: 200 });
      }
      // 问不到：不敢存，也不能当作存好了，让酒馆提示没存上
      if (!res.ok) return new Response('', { status: res.status, statusText: res.statusText });
      deleted.delete(avatar);
    }
    return orig(input, init);
  };

  return ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = urlOf(input);
    const isDelete = DELETE.test(url);
    const avatar = isDelete || WRITE.test(url) ? cardOf(init) : '';
    if (!avatar) return orig(input, init);
    const forget = () => { /* 出错由调用的人处理 */ };
    if (isDelete) {
      const p = remove(avatar, [...(writes.get(avatar) ?? [])], input, init);
      deletes.set(avatar, p);
      p.catch(forget).finally(() => { if (deletes.get(avatar) === p) deletes.delete(avatar); });
      return p;
    }
    const set = writes.get(avatar) ?? new Set();
    const deleting = deletes.get(avatar);
    // 平时的保存照常各发各的。删过、正在删的，一个做完再做下一个，先后不会乱
    if (deleting || deleted.has(avatar)) queued.add(avatar);
    const p = write(avatar, queued.has(avatar) ? [...(deleting ? [deleting] : []), ...set] : [], input, init);
    writes.set(avatar, set.add(p));
    p.catch(forget).finally(() => { set.delete(p); if (!set.size && writes.get(avatar) === set) { writes.delete(avatar); queued.delete(avatar); } });
    return p;
  }) as typeof fetch;
}

export function installCardDeleteGuard(): void {
  window.fetch = guardCardDeletes(window.fetch.bind(window), () => ctx().getRequestHeaders());
}
