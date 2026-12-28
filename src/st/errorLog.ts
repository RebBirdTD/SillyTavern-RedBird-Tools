/**
 * 记下打开页面后没人处理的报错和失败的酒馆请求（只在内存里，各最多 10 种），「排查信息」里用。
 * 请求只记路径和错误码：酒馆和插件自己接住的失败（保存失败、生成失败）从这里才看得到。
 * 控制台里插件自己打印的内容不记：里面常有聊天内容。
 */
import { cleanError, errorPlace, ownPath, type FailedRequest, type ReportError } from '../core/report';
import { checkPageExpired } from './pageExpired';

const MAX = 10;
const list: ReportError[] = [];

function add(err: unknown, message: string, file = ''): void {
  try {
    const e = err as { name?: unknown; message?: unknown; stack?: unknown } | null | undefined;
    const raw = String(e?.message || (typeof err === 'string' ? err : message));
    // 浏览器自己的提醒，不影响使用
    if (/^ResizeObserver loop/.test(raw)) return;
    const text = cleanError(String(e?.name ?? 'Error'), raw);
    const place = errorPlace(String(e?.stack ?? ''), String(e?.message ?? '')) || errorPlace(file);
    const i = list.findIndex((x) => x.text === text && x.where === place);
    const old = i >= 0 ? list.splice(i, 1)[0] : null;
    list.push({ at: Date.now(), text, where: place, count: (old?.count ?? 0) + 1 });
    if (list.length > MAX) list.shift();
  } catch { /* 记不下来就算了，不能让记录本身再报错 */ }
}

const failed: FailedRequest[] = [];
/** upload.ts 自己发的请求不走 fetch，在那边记 */
export function addFailed(url: string, status: number): void {
  try {
    const path = ownPath(url, location.origin);
    // 工具箱自己的文件第一次用时还没有，404 是正常的
    if (!path || (status === 404 && path.startsWith('/user/files/'))) return;
    if (status === 403) void checkPageExpired();
    const i = failed.findIndex((x) => x.path === path && x.status === status);
    const old = i >= 0 ? failed.splice(i, 1)[0] : null;
    failed.push({ at: Date.now(), path, status, count: (old?.count ?? 0) + 1 });
    if (failed.length > MAX) failed.shift();
  } catch { /* 同上 */ }
}

/** 只在旁边看结果：请求、回应、报错都原样放行，这里看的时候出错也不影响。 */
function watchRequests(): void {
  const orig = window.fetch.bind(window);
  const urlOf = (x: RequestInfo | URL) => (typeof x === 'string' ? x : String((x as Request)?.url ?? x));
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => orig(input, init).then((res) => {
    try { if (res.status >= 400) addFailed(urlOf(input), res.status); } catch { /* 不记 */ }
    return res;
  }, (e) => {
    try {
      // 自己取消的（停止生成、关掉页面）不算失败
      const signal = init?.signal ?? (input instanceof Request ? input.signal : null);
      if ((e as Error)?.name !== 'AbortError' && !signal?.aborted) addFailed(urlOf(input), 0);
    } catch { /* 不记 */ }
    throw e;
  });
  // 有些插件还在用 jQuery 发请求。canceled：发出前就被插件自己取消了
  window.jQuery?.(document).on('ajaxError', (_e: unknown, xhr: { status: number; statusText: string }, opt: { url?: string }) => {
    if (xhr.statusText !== 'abort' && xhr.statusText !== 'canceled') addFailed(opt.url ?? '', xhr.status);
  });
}

export const failedRequests = (): FailedRequest[] => [...failed];

export function installErrorLog(): void {
  watchRequests();
  window.addEventListener('error', (e) => add(e.error, e.message ?? '', e.filename ? `${e.filename}:${e.lineno}` : ''));
  window.addEventListener('unhandledrejection', (e) => add(e.reason, 'Unhandled rejection'));
}

export const recentErrors = (): ReportError[] => [...list];
