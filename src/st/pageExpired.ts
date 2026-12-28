/**
 * 页面已过期的提示。
 *
 * 酒馆打开页面时发一个令牌（CSRF），之后每个请求都要核对。令牌对不上时（浏览器的 Cookie 没了、换了登录），
 * 导入、保存全被拒绝，酒馆却只说「文件可能无效或已损坏」，看着像卡坏了。
 * 403 也可能是没有权限，所以不看错误码下结论：再问酒馆要一次现在的令牌，和页面手里的不一样才提示。
 */
import { t } from '../i18n/i18n';
import { ctx, toast } from './st';

/** 页面手里的令牌还能不能用。问不到、没有令牌时不下结论，算能用。 */
export async function tokenExpired(mine: string | undefined, get: typeof fetch): Promise<boolean> {
  if (!mine) return false;
  try {
    const res = await get('/csrf-token', { cache: 'no-store', signal: AbortSignal.timeout?.(15000) });
    const now = res.ok ? (await res.json())?.token : undefined;
    return typeof now === 'string' && !!now && now !== mine;
  } catch { return false; }
}

const CLS = 'rbt-page-expired';
let asking = false;

/** 酒馆拒绝了一个请求（403）时调用。提示还开着就不再弹。 */
export async function checkPageExpired(): Promise<void> {
  if (asking || document.querySelector(`.${CLS}`)) return;
  asking = true;
  try {
    if (await tokenExpired(ctx().getRequestHeaders?.()?.['X-CSRF-Token'], window.fetch.bind(window))) {
      toast('error', t('酒馆不再接受这个页面的请求，导入和保存都不会成功。请先复制还没保存的内容，再刷新页面。'), t('页面已过期'), { timeOut: 0, extendedTimeOut: 0, toastClass: `toast ${CLS}` });
    }
  } catch { /* 只是提示，出错不影响别的 */ } finally { asking = false; }
}
