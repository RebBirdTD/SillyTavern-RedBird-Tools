/**
 * 手机上在输入栏（快速回复按钮、输入框）左右滑，不切换回复、不重 roll。
 * 酒馆的手势本来只管最后一条消息，但它判断写错了（RossAscends-mods.js：jQuery 的 closest() 从不返回 null），
 * 整个聊天区都算；三栏界面的快速回复按钮排成一行、要左右滑，所以很容易误触。
 * 在 document 的捕获阶段拦下：酒馆挂在 document 的冒泡阶段，轮不到它。原版界面不拦，和酒馆一样。
 */
export function installSwipeGuard(): void {
  for (const type of ['swiped-left', 'swiped-right']) {
    document.addEventListener(type, (e) => {
      if (document.body.classList.contains('rbt-shell') && e.target instanceof Element && e.target.closest('#form_sheld')) e.stopPropagation();
    }, true);
  }
}
