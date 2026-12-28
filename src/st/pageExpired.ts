/**
 * 页面已过期的提示。
 *
 * 酒馆打开页面时发一个令牌（CSRF），之后每个请求都要核对。令牌对不上时（浏览器的 Cookie 没了、换了登录），
 * 导入、保存全被拒绝，酒馆却只说「文件可能无效或已损坏」，看着像卡坏了。
 * 403 也可能只是那一个操作没有权限，所以不看错误码下结论：再发一个酒馆自带的检查请求（/api/ping），
 * 它也被拒绝，才是整个页面都不行了。不用 /csrf-token 核对：它会发新的 Cookie，同一台机器上另一个酒馆的页面会跟着过期。
 */
import { t } from '../i18n/i18n';
import { ctx, toast } from './st';

/** 酒馆还接不接受这个页面的请求。连不上、没有这个检查（很旧的酒馆）时不下结论，算接受。 */
export async function pageRejected(headers: HeadersInit, send: typeof fetch): Promise<boolean> {
  try { return (await send('/api/ping', { method: 'POST', headers, cache: 'no-store', signal: AbortSignal.timeout?.(15000) })).status === 403; } catch { return false; }
}

const CLS = 'rbt-page-expired';
let asking = false;

/** 酒馆拒绝了一个请求（403）时调用。提示还开着就不再弹。 */
export async function checkPageExpired(): Promise<void> {
  if (asking || document.querySelector(`.${CLS}`)) return;
  asking = true;
  try {
    const headers = ctx().getRequestHeaders?.({ omitContentType: true });
    // 酒馆刚启动、还没拿到令牌时的拒绝不算
    if (headers?.['X-CSRF-Token'] && await pageRejected(headers, window.fetch.bind(window))) {
      toast('error', t('酒馆不再接受这个页面的请求，导入和保存都不会成功。请先复制还没保存的内容，再刷新页面。'), t('页面已过期'), { timeOut: 0, extendedTimeOut: 0, toastClass: `toast ${CLS}` });
    }
  } catch { /* 只是提示，出错不影响别的 */ } finally { asking = false; }
}
