/**
 * 标题停在列表顶部时点它收起：先滚回这一段的开头再收，不然收起以后它跑到屏幕外面。
 * box 是标题管着的整段。离顶部留多少，由 box 的 scroll-margin-top 决定。
 * 返回是否停着：收起时上面的内容也会变高变矮的，收完要再对准一次。
 */
export function scrollToStuckHead(head: Element | null | undefined, box: Element | null | undefined): boolean {
  if (!head || !box) return false;
  // 段和段之间的线、留白也算在 box 里：标题没停住时，本来就比 box 低这么多
  const start = box.getBoundingClientRect().top + box.clientTop + parseFloat(getComputedStyle(box).paddingTop);
  if (start >= head.getBoundingClientRect().top - 1) return false;
  box.scrollIntoView({ block: 'start' });
  return true;
}
