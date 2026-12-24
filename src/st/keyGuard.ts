/**
 * 在红鸟自己的输入框、滑条里按的键不传给酒馆：酒馆在整个页面上有快捷键
 * （Ctrl+Enter 重新生成、Alt+Enter 继续、左右键翻回复），在面板里改字时会误触发。
 * 挂在 body 上：各个组件自己的按键先处理完，酒馆挂在 document 上的还没轮到。Esc 照常传，用来关面板。
 */
export function installKeyGuard(): void {
  document.body.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || !(e.target instanceof Element)) return;
    if (e.target.closest('.rbt-scope') && e.target.matches('input, textarea, select, [contenteditable="true"], [role="slider"]')) e.stopPropagation();
  });
}
