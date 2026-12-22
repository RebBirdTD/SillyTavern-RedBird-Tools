/**
 * 复制文字。手机用局域网地址（http）打开酒馆时，浏览器不给 navigator.clipboard，改用老办法：选中一个看不见的输入框再复制。
 * 返回有没有复制成功。
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* 用下面的办法 */ }
  const before = document.activeElement as HTMLElement | null;
  const box = document.createElement('textarea');
  box.value = text;
  box.readOnly = true;
  // 字号 16px：再小 iPhone 会放大页面
  box.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px';
  document.body.appendChild(box);
  try {
    box.focus({ preventScroll: true });
    box.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch { return false; } finally {
    box.remove();
    before?.focus?.({ preventScroll: true });
  }
}
