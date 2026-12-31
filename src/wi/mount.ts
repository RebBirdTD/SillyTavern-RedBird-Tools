/**
 * 把红鸟版世界书编辑器放进酒馆的世界书面板（#wi-holder 的最前面），只在三栏界面里出现。
 * 红鸟版：酒馆自己的全局区和编辑器藏起来（CSS，元素不动）。酒馆原版：原样显示。
 * 两个版本在面板标题栏「世界书」右边切换（二选一）。
 * 选哪个版本记在工具箱设置里（wiEditor），默认红鸟版。
 */
import { effect, signal } from '@preact/signals';
import { shellOn } from '../shell/Shell';
import { Fragment, h, render } from 'preact';
import { createPortal } from 'preact/compat';
import { useLayoutEffect } from 'preact/hooks';
import { saveSettings, settings } from '../st/st';
import { openDrawers } from '../shell/drawers';
import { editorBook, installBridge, redrawStEditor } from './bridge';
import { GlobalButton, ModeSwitch, WiEditor } from './Editor';

export type WiMode = 'red' | 'st';
export const wiMode = signal<WiMode>('red');

function applyClass(): void {
  document.getElementById('WorldInfo')?.classList.toggle('rbt-wi-own', wiMode.value === 'red');
}

/** 换版本。切到酒馆原版时让酒馆的编辑器按现在的数据重画；search：顺便在酒馆原版里搜这条（「更多设置」用）。 */
export function setWiMode(mode: WiMode, search?: string): void {
  wiMode.value = mode;
  const s = settings() as { wiEditor?: WiMode };
  s.wiEditor = mode;
  saveSettings();
  applyClass();
  if (mode !== 'st') return;
  const book = editorBook();
  redrawStEditor(book);
  if (search) {
    // 酒馆换书时会清空搜索框，等它画完再填
    setTimeout(() => {
      const box = document.getElementById('world_info_search') as HTMLInputElement | null;
      if (!box) return;
      const $ = window.jQuery;
      if ($) $(box).val(search).trigger('input');
      else { box.value = search; box.dispatchEvent(new Event('input', { bubbles: true })); }
    }, 400);
  }
}

/** 标题栏里放切换的位置：「世界书」后面。 */
function headSlot(): HTMLElement | null {
  const head = document.querySelector<HTMLElement>('#WorldInfo > .rbt-sheet-head');
  if (!head) return null;
  let slot = head.querySelector<HTMLElement>(':scope > .rbt-wi-headslot');
  if (!slot) {
    slot = document.createElement('span');
    slot.className = 'rbt-wi-headslot rbt-titlebar-left rbt-scope';
    head.querySelector('.rbt-titlebar-title')?.after(slot);
  }
  return slot;
}

/** 标题栏右边、✕ 前面：「全局设置」按钮的位置。 */
function rightSlot(): HTMLElement | null {
  const head = document.querySelector<HTMLElement>('#WorldInfo > .rbt-sheet-head');
  const x = head?.querySelector<HTMLElement>(':scope > .rbt-titlebar-x');
  if (!head || !x) return null;
  let slot = head.querySelector<HTMLElement>(':scope > .rbt-wi-headright');
  if (!slot) {
    slot = document.createElement('span');
    slot.className = 'rbt-wi-headright rbt-titlebar-right rbt-scope';
    x.before(slot);
  }
  return slot;
}

/** 标题栏多高（字大、窗口窄时会换成两行）：展开的条目标题停在它下面，见 wi.css */
function HeadHeight() {
  useLayoutEffect(() => {
    const panel = document.getElementById('WorldInfo'), head = panel?.querySelector<HTMLElement>(':scope > .rbt-sheet-head');
    if (!panel || !head) return;
    const set = () => panel.style.setProperty('--rbt-wi-head', `${head.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(head);
    return () => ro.disconnect();
  }, []);
  return null;
}

function Root() {
  // 面板关着时不画（书很大时省得白算）
  if (!openDrawers.value.includes('worldinfo')) return null;
  const slot = headSlot();
  const right = rightSlot();
  const red = wiMode.value === 'red';
  return h(Fragment, {},
    slot && createPortal(h(ModeSwitch, { mode: wiMode.value }), slot),
    right && red && createPortal(h(GlobalButton, {}), right),
    red ? h(HeadHeight, {}) : null,
    red ? h(WiEditor, { embedded: false }) : null);
}

export function installWorldEditor(): void {
  const holder = document.getElementById('wi-holder');
  if (!holder || document.getElementById('rbt-wi-root')) return;
  installBridge();
  wiMode.value = (settings() as { wiEditor?: WiMode }).wiEditor === 'st' ? 'st' : 'red';
  const root = document.createElement('div');
  root.id = 'rbt-wi-root';
  root.className = 'rbt-scope';
  holder.prepend(root);
  applyClass();
  render(h(Root, {}), root);
  // 关掉三栏界面后看到的是酒馆原版编辑器：按缓存里最新的重画一次（红鸟版改过的书，它手上那份是旧的）
  let wasOn = shellOn.peek();
  effect(() => {
    const on = shellOn.value;
    if (wasOn && !on) redrawStEditor(editorBook());
    wasOn = on;
  });
}
