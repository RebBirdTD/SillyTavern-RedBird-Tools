/**
 * 把红鸟版人设面板放进酒馆的人设面板（#PersonaManagement），只在三栏界面里出现。
 * 红鸟版：酒馆自己的内容藏起来（CSS，元素不动）。酒馆原版：原样显示。
 * 两个版本在面板标题栏「人设」右边切换，选哪个记在工具箱设置里（personaEditor），默认红鸟版。
 */
import { effect, signal } from '@preact/signals';
import { Fragment, h, render } from 'preact';
import { createPortal } from 'preact/compat';
import { t } from '../i18n/i18n';
import { loaded, saveSettings, settings } from '../st/st';
import { openDrawers } from '../shell/drawers';
import { shellOn } from '../shell/Shell';
import { PersonaPanel, PersonaSettingsButton, resetPersonaView } from './Panel';

export type PeMode = 'red' | 'st';
export const peMode = signal<PeMode>('red');

const panel = () => document.getElementById('PersonaManagement');
function applyClass(): void { panel()?.classList.toggle('rbt-pe-own', peMode.value === 'red'); }

/** 让酒馆按现在的数据把它的人设列表和当前人设重画一遍 */
function redrawStPanel(): void {
  void loaded.personas?.getUserAvatars?.(true, String(loaded.personas?.user_avatar ?? ''));
  loaded.personas?.setPersonaDescription?.();
}

export function setPeMode(mode: PeMode): void {
  peMode.value = mode;
  (settings() as { personaEditor?: PeMode }).personaEditor = mode;
  saveSettings();
  applyClass();
  if (mode === 'st') redrawStPanel();
}

function slot(cls: string, place: (head: HTMLElement, el: HTMLElement) => void): HTMLElement | null {
  const head = panel()?.querySelector<HTMLElement>(':scope > .rbt-sheet-head');
  if (!head) return null;
  let el = head.querySelector<HTMLElement>(`:scope > .${cls}`);
  if (!el) {
    el = document.createElement('span');
    el.className = `${cls} rbt-scope`;
    place(head, el);
  }
  return el;
}

function ModeSwitch() {
  const toSt = peMode.value === 'red';
  return h('button', {
    type: 'button', class: `rbt-wi-modebtn${toSt ? '' : ' cta'}`,
    title: toSt ? t('酒馆原来的人设面板。别的插件对人设面板的改动在这里') : t('换回红鸟版人设面板'),
    onClick: () => setPeMode(toSt ? 'st' : 'red'),
  }, h('i', { class: 'fa-solid fa-right-left', 'aria-hidden': 'true' }), toSt ? t('原版界面@@按钮') : t('红鸟版界面'));
}

function Root() {
  if (!openDrawers.value.includes('persona')) return null;
  const left = slot('rbt-pe-headslot', (head, el) => head.querySelector('.rbt-titlebar-title')?.after(el));
  const right = slot('rbt-pe-headright', (head, el) => { const x = head.querySelector(':scope > .rbt-titlebar-x'); if (x) x.before(el); else head.append(el); });
  const red = peMode.value === 'red';
  return h(Fragment, {},
    left && createPortal(h(ModeSwitch, {}), left),
    right && red && createPortal(h(PersonaSettingsButton, {}), right),
    red ? h(PersonaPanel, {}) : null);
}

export function installPersonaPanel(): void {
  const p = panel();
  if (!p || document.getElementById('rbt-pe-root')) return;
  peMode.value = (settings() as { personaEditor?: PeMode }).personaEditor === 'st' ? 'st' : 'red';
  const root = document.createElement('div');
  root.id = 'rbt-pe-root';
  root.className = 'rbt-scope';
  p.append(root);
  applyClass();
  render(h(Root, {}), root);
  // 面板每次打开时回到现在用的人设
  let was = false;
  effect(() => {
    const on = openDrawers.value.includes('persona');
    if (on && !was) resetPersonaView();
    was = on;
  });
  // 关掉三栏界面后看到的是酒馆原版面板：重画一次（红鸟版改过的它不知道）
  let shellWas = shellOn.peek();
  effect(() => {
    const on = shellOn.value;
    if (shellWas && !on) redrawStPanel();
    shellWas = on;
  });
}
