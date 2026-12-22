/**
 * 记下打开页面后没人处理的报错（只在内存里，最多 10 种），「排查信息」里用。
 * 控制台里插件自己打印的内容不记：里面常有聊天内容。
 */
import { cleanError, errorPlace, type ReportError } from '../core/report';

const MAX = 10;
const list: ReportError[] = [];

function add(err: unknown, message: string, where = ''): void {
  try {
    const e = err as { name?: string; message?: string; stack?: string } | null | undefined;
    const raw = e?.message ? `${e.name || 'Error'}: ${e.message}` : typeof err === 'string' ? err : message;
    const text = cleanError(raw);
    // 浏览器自己的提醒，不影响使用
    if (!text || /ResizeObserver loop/.test(text)) return;
    const place = errorPlace(e?.stack ?? '') || where;
    const i = list.findIndex((x) => x.text === text && x.where === place);
    const old = i >= 0 ? list.splice(i, 1)[0] : null;
    list.push({ at: Date.now(), text, where: place, count: (old?.count ?? 0) + 1 });
    if (list.length > MAX) list.shift();
  } catch { /* 记不下来就算了，不能让记录本身再报错 */ }
}

export function installErrorLog(): void {
  window.addEventListener('error', (e) => add(e.error, e.message ?? '', e.filename ? errorPlace(`${e.filename}:${e.lineno}`) : ''));
  window.addEventListener('unhandledrejection', (e) => add(e.reason, 'Unhandled rejection'));
}

export const recentErrors = (): ReportError[] => [...list];
