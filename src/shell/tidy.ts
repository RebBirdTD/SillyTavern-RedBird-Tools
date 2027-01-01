/**
 * API、设置、背景三个面板没有重做，只整理了样子（分块、主按钮、加大点击区、藏掉重复的标题）。
 * 标题栏里同样给一个「原版界面 / 红鸟版界面」切换：切到原版，这些整理全部不生效，面板和酒馆的一样。
 * 整理都写在 CSS 里，跟着 body 上的 rbt-tidy-<面板> 走；这里只管这个 class、按钮和记住选择。
 * 选择记在工具箱设置里（panelTidy），每个面板各记各的，默认红鸟版。
 */
import { signal } from '@preact/signals';
import { h, render } from 'preact';
import { saveSettings, settings } from '../st/st';
import { ModeBtn } from '../ui/TitleBtn';
import { t } from '../i18n/i18n';

type Key = 'api' | 'settings' | 'backgrounds';
const PANELS: { key: Key; id: string }[] = [
  { key: 'api', id: 'rm_api_block' },
  { key: 'settings', id: 'user-settings-block' },
  { key: 'backgrounds', id: 'Backgrounds' },
];
type Store = { panelTidy?: Partial<Record<Key, 'red' | 'st'>> };

/** 各个面板现在是不是红鸟版，给界面跟着变用 */
export const tidyRed = signal<Partial<Record<Key, boolean>>>({});

export function tidyOn(key: Key): boolean {
  return (settings() as Store).panelTidy?.[key] !== 'st';
}

function draw(key: Key, slot: HTMLElement): void {
  const red = tidyOn(key);
  document.body.classList.toggle(`rbt-tidy-${key}`, red);
  tidyRed.value = { ...tidyRed.peek(), [key]: red };
  render(h(ModeBtn, { red, title: red ? t('酒馆原来的样子') : t('换回红鸟版界面'), onClick: () => setTidy(key, !red) }), slot);
}

/** 换成红鸟版（true）或原版界面 */
export function setTidy(key: Key, red: boolean): void {
  const s = settings() as Store;
  s.panelTidy = { ...s.panelTidy, [key]: red ? 'red' : 'st' };
  saveSettings();
  const slot = document.querySelector<HTMLElement>(`#${PANELS.find((p) => p.key === key)!.id} > .rbt-sheet-head > .rbt-titlebar-left`);
  if (slot) draw(key, slot);
}

export function installTidy(): void {
  for (const { key, id } of PANELS) {
    const head = document.querySelector<HTMLElement>(`#${id} > .rbt-sheet-head`);
    const title = head?.querySelector('.rbt-titlebar-title');
    if (!head || !title || head.querySelector(':scope > .rbt-titlebar-left')) { document.body.classList.toggle(`rbt-tidy-${key}`, tidyOn(key)); tidyRed.value = { ...tidyRed.peek(), [key]: tidyOn(key) }; continue; }
    const slot = document.createElement('span');
    slot.className = 'rbt-titlebar-left rbt-scope';
    title.after(slot);
    draw(key, slot);
  }
}
