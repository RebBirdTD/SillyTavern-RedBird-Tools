/**
 * 作者注释的三个输入框加上「放大编辑」。放大用的是酒馆自己的功能：带 .editor_maximize 和 data-for 的图标，
 * 点了就由酒馆打开窗口、同步文字。酒馆以后自己加上时，这里就不再加。原版界面里不显示。
 */
import { t } from '../i18n/i18n';

export function installNoteExpand(): void {
  for (const id of ['extension_floating_prompt', 'extension_floating_chara', 'extension_floating_default']) {
    const area = document.getElementById(id);
    if (!area?.parentElement || document.querySelector(`.editor_maximize[data-for="${id}"]`)) continue;
    const b = document.createElement('i');
    b.className = 'editor_maximize fa-solid fa-maximize right_menu_button rbt-note-expand';
    b.dataset.for = id;
    b.title = t('放大编辑');
    b.tabIndex = 0;
    b.setAttribute('role', 'button');
    b.setAttribute('aria-label', b.title);
    area.parentElement.prepend(b);
  }
}
