/** 在聊天外面显示一楼的内容：正则、对白颜色和聊天里一样，状态栏和脚本不运行 */
import { ctx, escHtml, type Any } from './st';

/**
 * 开场白里的宏（比如改变量的）酒馆显示时就会执行。这里只是看看：除了 {{user}} {{char}}，带宏的照原文显示。
 * 卡片自带的 <style> 去掉：放进页面会连聊天里的一起改。
 */
export function mesHtml(text: string, m: Any, id: number): string {
  if (text.replace(/\{\{(?:user|char)\}\}/gi, '').includes('{{')) return `<div class="rbt-swp-raw">${escHtml(text)}</div>`;
  // 显示第 0 楼时，酒馆会把换好的 {{user}}、<USER> 写回聊天记录：放回原样
  const was = m.mes;
  let html = '';
  try { html = String(ctx().messageFormatting(text, m.name, !!m.is_system, !!m.is_user, id) ?? ''); } finally { if (m.mes !== was) m.mes = was; }
  return html.replace(/<style\b[\s\S]*?<\/style\s*>/gi, '');
}

/** 发送时间，今年的不写年份 */
export function mesTime(when: unknown): string {
  const d = when ? ctx().timestampToMoment?.(when) : null;
  return d?.isValid?.() ? d.format(d.year() === new Date().getFullYear() ? 'M/D HH:mm' : 'YYYY/M/D HH:mm') : '';
}
