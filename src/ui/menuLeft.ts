/**
 * 菜单左边放在哪：和按钮右边对齐往左展开，不会伸到旁边那一栏上。
 * 两种情况改成左边对齐：start（按钮是一段靠左的文字）；往左展开会伸出窗口。
 */
export const menuLeft = (b: { left: number; right: number }, width: number, start = false): number => {
  const right = b.right - width;
  return start || right < 8 ? b.left : right;
};
