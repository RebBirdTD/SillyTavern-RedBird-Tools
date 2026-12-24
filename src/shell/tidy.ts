/**
 * API、设置、背景三个面板没有重做，只整理了样子（分块、主按钮、加大点击区、藏掉重复的标题）。
 * 标题栏里同样给一个「原版界面 / 红鸟版界面」切换：切到原版，这些整理全部不生效，面板和酒馆的一样。
 * 整理都写在 CSS 里，跟着 body 上的 rbt-tidy-<面板> 走；这里只管这个 class、按钮和记住选择。
 * 选择记在工具箱设置里（panelTidy），每个面板各记各的，默认红鸟版。
 */
import { saveSettings, settings } from '../st/st';
import { t } from '../i18n/i18n';

type Key = 'api' | 'settings' | 'backgrounds';
const PANELS: { key: Key; id: string }[] = [
  { key: 'api', id: 'rm_api_block' },
  { key: 'settings', id: 'user-settings-block' },
  { key: 'backgrounds', id: 'Backgrounds' },
];
type Store = { panelTidy?: Partial<Record<Key, 'red' | 'st'>> };

export function tidyOn(key: Key): boolean {
  return (settings() as Store).panelTidy?.[key] !== 'st';
}

function draw(key: Key, btn: HTMLButtonElement): void {
  const red = tidyOn(key);
  document.body.classList.toggle(`rbt-tidy-${key}`, red);
  btn.className = `rbt-wi-modebtn${red ? '' : ' cta'}`;
  btn.title = red ? t('酒馆原来的样子') : t('换回红鸟版界面');
  btn.innerHTML = '<i class="fa-solid fa-right-left" aria-hidden="true"></i><span></span>';
  btn.lastElementChild!.textContent = red ? t('原版界面@@按钮') : t('红鸟版界面');
}

export function installTidy(): void {
  for (const { key, id } of PANELS) {
    const head = document.querySelector<HTMLElement>(`#${id} > .rbt-sheet-head`);
    const title = head?.querySelector('.rbt-titlebar-title');
    if (!head || !title || head.querySelector(':scope > .rbt-wi-headslot')) { document.body.classList.toggle(`rbt-tidy-${key}`, tidyOn(key)); continue; }
    const slot = document.createElement('span');
    slot.className = 'rbt-wi-headslot rbt-scope';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.addEventListener('click', () => {
      const s = settings() as Store;
      s.panelTidy = { ...s.panelTidy, [key]: tidyOn(key) ? 'st' : 'red' };
      saveSettings();
      draw(key, btn);
    });
    slot.append(btn);
    title.after(slot);
    draw(key, btn);
  }
}
