/**
 * 慢操作日志：玩家说「卡死了」时，请他们打开浏览器控制台，把带 [RedBird] 的几行贴过来，就能看出是哪一步慢。
 * 只往控制台写，不弹提示。
 */
import { ownPath, type ReportSpeed } from '../core/report';

/** 从 t0（performance.now()）到现在超过 limit 毫秒，就记一行。 */
export function slow(name: string, t0: number, limit = 50): void {
  const ms = performance.now() - t0;
  if (ms > limit) { console.warn(`[RedBird] 慢：${name} 用了 ${Math.round(ms)}ms`); mark(`慢：${name} ${Math.round(ms)}ms`); }
}

/**
 * 启动记录：打开页面后头两分钟里，做到哪一步（marks）、页面哪几段卡住不动（stalls）。
 * 只记在内存里，「导出诊断文件」时带上（diag.ts）。查「手机上打开很慢」用：电脑上复现不了的，要看那台手机上实际花在哪。
 * 时间都是打开页面后的毫秒数。
 */
const RECORD_MS = 120_000;
const marks: [number, string][] = [];
const stalls: [number, number][] = [];

/** 记一步：做到哪了。 */
export function mark(name: string): void {
  const at = performance.now();
  if (at < RECORD_MS && marks.length < 400) marks.push([Math.round(at), name]);
}

/**
 * 每 100 毫秒看一次表：两次之间隔了 300 毫秒以上，就是页面这段时间被占住了（Safari 没有 longtask，用这个量）。
 * 页面在后台时浏览器会放慢计时，那种不算。
 */
export function installStartupLog(): void {
  let last = performance.now();
  const iv = setInterval(() => {
    const now = performance.now();
    if (now - last > 300 && !document.hidden && stalls.length < 400) stalls.push([Math.round(last), Math.round(now - last)]);
    last = now;
    if (now > RECORD_MS) clearInterval(iv);
  }, 100);
  document.addEventListener('visibilitychange', () => mark(document.hidden ? '页面到后台' : '页面回到前台'));
}

/** 导出用：步骤、卡住的时段、头两分钟里大的（200 KB 以上）或慢的（半秒以上）请求。 */
export function startupLog(): unknown {
  const requests = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
    .filter((e) => e.startTime < RECORD_MS && (e.duration >= 500 || e.transferSize >= 200 * 1024 || e.name.includes('/api/chats/save') || e.name.includes('/api/settings/save')))
    .map((e) => {
      let path = e.name;
      try { const u = new URL(e.name); path = (u.origin === location.origin ? '' : u.host) + decodeURIComponent(u.pathname); } catch { /* 原样 */ }
      return { at: Math.round(e.startTime), ms: Math.round(e.duration), kb: Math.round(e.transferSize / 1024), path };
    });
  return { exportedAtMs: Math.round(performance.now()), marks: marks.map(([at, name]) => ({ at, name })), stalls: stalls.map(([at, ms]) => ({ at, ms })), requests };
}

/** 「排查信息」用的几个数。请求只留路径，步骤的名字不带（里面可能有角色名）。 */
export function startupNumbers(): Pick<ReportSpeed, 'readyMs' | 'stalls' | 'longestStallMs' | 'slowest'> {
  const slowest = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
    .filter((e) => e.startTime < RECORD_MS && e.duration >= 500)
    .map((e) => ({ path: ownPath(e.name, location.origin), ms: Math.round(e.duration) }))
    .filter((e) => e.path).sort((a, b) => b.ms - a.ms).slice(0, 3);
  return {
    readyMs: marks.find(([, name]) => name === READY)?.[0] ?? null,
    stalls: stalls.length, longestStallMs: Math.max(0, ...stalls.map(([, ms]) => ms)), slowest,
  };
}
export const READY = '工具箱准备好';

/** 等 p 最多 ms 毫秒；超时返回 fallback（p 照样在后台跑完）。 */
export function withTimeout<T>(p: Promise<T>, ms: number, fallback: T, what: string): Promise<T> {
  let timer = 0;
  const late = new Promise<T>((r) => {
    timer = window.setTimeout(() => { console.warn(`[RedBird] ${what}超过 ${ms}ms 还没完成，先不等了`); r(fallback); }, ms);
  });
  return Promise.race([p.finally(() => clearTimeout(timer)), late]);
}

/** 页面整个卡住（主线程一次被占用超过 300ms）时记一行，带上时间，方便和上面的「慢」对上。 */
export function installLongTaskLog(): void {
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.duration > 300) console.warn(`[RedBird] 页面卡住 ${Math.round(e.duration)}ms（打开页面后第 ${Math.round(e.startTime / 1000)} 秒）`);
      }
    }).observe({ type: 'longtask', buffered: false });
  } catch { /* 有的浏览器（Safari）不支持 longtask */ }
}
