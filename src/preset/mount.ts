/**
 * 把红鸟版预设面板放进酒馆的预设面板（#left-nav-panel），只在三栏界面、用 Chat Completion 时出现。
 * 红鸟版：酒馆自己的内容藏起来（CSS，元素不动）。原版界面：原样显示。
 * 两个版本在标题栏「预设」右边切换，选哪个记在工具箱设置里（presetEditor），默认红鸟版。
 */
import { effect } from '@preact/signals';
import { Fragment, h, render } from 'preact';
import { createPortal } from 'preact/compat';
import { t } from '../i18n/i18n';
import { saveSettings, settings } from '../st/st';
import { openDrawers, setPresetFieldOpener, setPresetPromptOpener } from '../shell/drawers';
import { compact, shellOn } from '../shell/Shell';
import { bump, gate, installPresetBridge, isChatApi, pm, psTick, ready, setGate, tokens } from './bridge';
import { psMode } from './mode';
import { PresetPage } from './Panel';
import { ModeBtn } from '../ui/TitleBtn';
import { currentPresetName } from '../tools/cards/cards';
import { paramsOpen } from './Params';
import { promptOpen } from './Panel';

const panel = () => document.getElementById('left-nav-panel');
/** 真的显示红鸟版：选了红鸟版、三栏界面开着、是 Chat Completion */
const redNow = () => psMode.value === 'red' && shellOn.value && isChatApi();

function slot(): HTMLElement | null {
  const head = panel()?.querySelector<HTMLElement>(':scope > .rbt-sheet-head');
  if (!head) return null;
  let el = head.querySelector<HTMLElement>(':scope > .rbt-ps-headslot');
  if (!el) {
    el = document.createElement('span');
    el.className = 'rbt-ps-headslot rbt-titlebar-left rbt-scope';
    head.querySelector('.rbt-titlebar-title')?.after(el);
  }
  return el;
}

function ModeSwitch() {
  const red = psMode.value === 'red';
  return h(ModeBtn, { red, title: red ? t('酒馆原来的预设面板。别的插件对预设面板的改动在这里') : t('换回红鸟版预设面板'), onClick: () => { psMode.value = red ? 'st' : 'red'; } });
}

function Root() {
  void psTick.value;
  if (!openDrawers.value.includes('preset') || !shellOn.value || !isChatApi()) return null;
  const left = slot();
  return h(Fragment, {}, left && createPortal(h(ModeSwitch, {}), left), psMode.value === 'red' && ready() ? h(PresetPage, { name: currentPresetName(), phone: compact.value }) : null);
}

export function installPresetPanel(): void {
  const p = panel();
  if (!p || document.getElementById('rbt-ps-root')) return;
  const s = settings() as { presetEditor?: 'red' | 'st' };
  psMode.value = s.presetEditor === 'st' ? 'st' : 'red';
  const root = document.createElement('div');
  root.id = 'rbt-ps-root';
  root.className = 'rbt-scope';
  p.append(root);
  installPresetBridge();
  render(h(Root, {}), root);
  setGate(redNow);
  let was = psMode.peek();
  effect(() => {
    const mode = psMode.value;
    if (mode === was) return;
    was = mode;
    s.presetEditor = mode;
    saveSettings();
    gate();
    // 酒馆按现在的数据重画它的列表；关掉的组发不发送也跟着变，Token 一起重算
    pm()?.render?.();
  });
  effect(() => {
    void psTick.value;
    const on = redNow() && ready();
    p.classList.toggle('rbt-ps-own', on);
  });
  let open = false;
  effect(() => {
    const on = openDrawers.value.includes('preset');
    // 打开时还没有 Token 数（刚进酒馆）：让酒馆算一次
    if (on && !open && redNow() && ready() && !tokens('main') && !tokens('chatHistory')) pm()?.render?.();
    if (on && !open) bump();
    if (!on && open) { paramsOpen.value = ''; promptOpen.value = ''; }
    open = on;
  });
  setPresetFieldOpener((f) => { if (!(redNow() && ready())) return false; paramsOpen.value = f; return true; });
  setPresetPromptOpener((id) => { if (redNow() && ready()) promptOpen.value = id; });
}
