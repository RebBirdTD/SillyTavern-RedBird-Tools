/**
 * iPhone（iOS 27）从主屏幕打开时，顶上状态栏的颜色取自页面最上面那条固定的元素（这里是顶栏）的底色，
 * 不读 theme-color。它只在几种时候重新取色，其中一种是「有固定定位的元素加进或移出页面」
 * （WebKit LocalFrameView::fixedContainerEdges、didAddOrRemoveViewportConstrainedObjects）。
 * 所以顶栏底色一变（换美化、角色卡自带美化、背景图），就换掉一个看不见的固定元素，让它重新取一次。
 * 实测（iOS 27.2.1）：红鸟适配美化有背景图时是对的；别的聊天之间切换，有时还会慢一拍。
 * 试过去掉酒馆给 <html> 加的 transform，反而完全不更新了，所以没这么做。
 */
import { ctx } from '../st/st';

export function watchStatusBar(): void {
  let last = '';
  let queued = false;
  let settle = 0;
  const kick = () => {
    document.querySelector('.rbt-edge-kick')?.remove();
    const el = document.createElement('div');
    el.className = 'rbt-edge-kick';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  };
  const sync = () => {
    queued = false;
    const nav = document.querySelector('.rbt-nav');
    const color = nav ? getComputedStyle(nav).backgroundColor : '';
    if (color === last) return;
    last = color;
    kick();
  };
  // 换美化时颜色分几步才定下来（主题 CSS、垫实色、提示框弹出收起），iPhone 可能取到中间某一步：
  // 停下来半秒后不管颜色变没变，再让它取一次
  const soon = () => {
    if (!queued) { queued = true; requestAnimationFrame(sync); }
    clearTimeout(settle);
    settle = window.setTimeout(kick, 500);
  };
  new MutationObserver(soon).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
  new MutationObserver(soon).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  // 主题和角色卡自带美化的 CSS 在 <head> 的 <style> 里，切换时改 media 或增删 <style>
  new MutationObserver(soon).observe(document.head, { childList: true, subtree: true, attributes: true, attributeFilter: ['media'] });
  const ev = ctx().eventTypes?.THEME_UPDATED;
  if (ev) ctx().eventSource?.on?.(ev, soon);
  soon();
}
