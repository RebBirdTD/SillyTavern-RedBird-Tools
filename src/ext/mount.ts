/**
 * 把红鸟版放进酒馆的「扩展」面板（#rm_extensions_block），只在三栏界面里出现。
 * 红鸟版：酒馆自己的内容藏起来（CSS），看某个扩展的设置时借过来显示，看完放回。酒馆原版：原样显示。
 * 选哪个记在工具箱设置里（extEditor），默认红鸟版。
 */
import { effect } from '@preact/signals';
import { Fragment, h, render } from 'preact';
import { createPortal } from 'preact/compat';
import { useLayoutEffect } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { openDrawers, setGuide } from '../shell/drawers';
import { compact, shellOn } from '../shell/Shell';
import { ctx, saveSettings, settings } from '../st/st';
import { sheetOpen } from '../ui/views';
import { ExtensionsPanel } from './Extensions';
import { flushChat, redrawStRegex, rxTick, setCovered } from './regex';
import { onRegexWritten } from '../st/regexStore';
import { RegexPanel, RegexSheet } from './RegexPanel';
import { extDetail, extMode, extTab, ownPanel, rxDetail, rxSheet, setShellCheck, type ExtMode } from './state';

const panel = () => document.getElementById('rm_extensions_block');
function applyClass(): void { panel()?.classList.toggle('rbt-ext-own', extMode.value === 'red'); }

export function setExtMode(mode: ExtMode): void {
  extMode.value = mode;
  (settings() as { extEditor?: ExtMode }).extEditor = mode;
  saveSettings();
  applyClass();
  if (mode === 'st') redrawStRegex();
}

function slot(): HTMLElement | null {
  const title = panel()?.querySelector<HTMLElement>(':scope > .rbt-sheet-head .rbt-titlebar-title');
  if (!title) return null;
  let el = title.parentElement!.querySelector<HTMLElement>(':scope > .rbt-ext-headslot');
  if (!el) { el = document.createElement('span'); el.className = 'rbt-ext-headslot rbt-scope'; title.after(el); }
  return el;
}

function ModeSwitch() {
  const toSt = extMode.value === 'red';
  return h('button', {
    type: 'button', class: `rbt-wi-modebtn${toSt ? '' : ' cta'}`,
    title: toSt ? t('酒馆原来的扩展面板') : t('换回红鸟版扩展面板'),
    onClick: () => setExtMode(toSt ? 'st' : 'red'),
  }, h('i', { class: 'fa-solid fa-right-left', 'aria-hidden': 'true' }), toSt ? t('原版界面@@按钮') : t('红鸟版界面'));
}

function Tabs() {
  return h('div', { class: 'rbt-side-tabs', role: 'tablist' }, (['ext', 'regex'] as const).map((k) => h('button', {
    key: k, type: 'button', role: 'tab', 'aria-selected': extTab.value === k, class: extTab.value === k ? 'on' : '', onClick: () => { extTab.value = k; },
  }, k === 'regex' ? t('正则') : t('扩展'))));
}

function Body() {
  // 电脑上左右两边各滚各的：内容区从标题栏下面开始
  useLayoutEffect(() => {
    const head = panel()?.querySelector<HTMLElement>(':scope > .rbt-sheet-head');
    if (!head) return;
    const set = () => panel()?.style.setProperty('--rbt-ext-head', `${head.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(head);
    return () => ro.disconnect();
  }, []);
  const phone = compact.value;
  return extTab.value === 'regex' ? h(RegexPanel, { phone, tabs: h(Tabs, {}) }) : h(ExtensionsPanel, { phone, tabs: h(Tabs, {}) });
}

function Root() {
  const open = openDrawers.value.includes('extensions') && shellOn.value;
  const left = open ? slot() : null;
  return h(Fragment, {}, left && createPortal(h(ModeSwitch, {}), left), open && extMode.value === 'red' ? h(Body, {}) : null, h(RegexSheet, {}));
}

export function installExtPanel(): void {
  const p = panel();
  if (!p || document.getElementById('rbt-ext-root')) return;
  setShellCheck(() => shellOn.value);
  extMode.value = (settings() as { extEditor?: ExtMode }).extEditor === 'st' ? 'st' : 'red';
  // 工具箱改过正则：看得到酒馆自己那份列表的（没开三栏、换成了原版界面），马上重画，几次并成一次。
  // 它的每一行记着旧的内容和位置，不重画的话在那里点一下会盖掉别的正则
  let redraw: ReturnType<typeof setTimeout> | undefined;
  onRegexWritten(() => { rxTick.value++; if (!ownPanel() || document.querySelector('.rbt-ext-host #regex_container.rbt-ext-show')) { clearTimeout(redraw); redraw = setTimeout(redrawStRegex); } });
  // 在角色档案、预设详情里打开的正则编辑，换了卡、换了预设要关掉
  const c = ctx();
  for (const e of [c.eventTypes?.CHAT_CHANGED, c.eventTypes?.PRESET_CHANGED]) if (e) c.eventSource.on(e, () => { if (rxSheet.peek()) rxTick.value++; });
  const root = document.createElement('div');
  root.id = 'rbt-ext-root';
  root.className = 'rbt-scope';
  p.append(root);
  applyClass();
  render(h(Root, {}), root);
  const covered = () => openDrawers.value.includes('extensions') || sheetOpen.value || !!rxSheet.value;
  setCovered(covered);
  let was = false;
  effect(() => {
    const on = covered();
    // 关掉面板：手机上下次从列表看起；改过正则的，这时才重画聊天
    if (was && !on) { rxDetail.value = false; extDetail.value = false; flushChat(); }
    was = on;
  });
  // 标题的链接跟着标签走：看正则时打开正则的说明
  effect(() => {
    const regex = extMode.value === 'red' && extTab.value === 'regex';
    setGuide('extensions', regex ? 'extensions/regex/' : 'extensions/', regex ? t('正则') : t('扩展'));
  });
  let shellWas = shellOn.peek();
  effect(() => { const on = shellOn.value; if (shellWas && !on) redrawStRegex(); shellWas = on; });
}
