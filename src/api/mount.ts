/**
 * 把红鸟版 API 页面放进酒馆的 API 面板（#rm_api_block），只在三栏界面里出现。
 * 酒馆自己的内容一个都不移动、不删，只是藏着（CSS）。标题栏「⇄ 原版界面」（shell/tidy.ts）切到原版时，这一页整个不出现。
 */
import { effect } from '@preact/signals';
import { h, render } from 'preact';
import { openDrawers } from '../shell/drawers';
import { compact, shellOn } from '../shell/Shell';
import { tidyRed } from '../shell/tidy';
import { isPhone } from '../ui/Menu';
import { GLOBAL_TAB_LABELS, openDetail, openGlobal } from '../ui/views';
import { installApiBridge } from './bridge';
import { ApiPage } from './Panel';

const panel = () => document.getElementById('rm_api_block');
const red = () => shellOn.value && !!tidyRed.value.api;
const onCard = (avatar: string) => { openGlobal('models'); openDetail({ kind: 'card', avatar }, GLOBAL_TAB_LABELS.models); };
const Root = () => { void compact.value; return red() && openDrawers.value.includes('api') ? h(ApiPage, { phone: isPhone(), onCard }) : null; };

export function installApiPanel(): void {
  const p = panel();
  const head = p?.querySelector<HTMLElement>(':scope > .rbt-sheet-head');
  if (!p || !head || document.getElementById('rbt-api-root')) return;
  const root = document.createElement('div');
  root.id = 'rbt-api-root';
  root.className = 'rbt-scope';
  head.after(root);
  void installApiBridge();
  render(h(Root, {}), root);
  new ResizeObserver(() => { if (head.offsetHeight) p.style.setProperty('--rbt-ext-head', `${head.offsetHeight}px`); }).observe(head);
  effect(() => { p.classList.toggle('rbt-api-own', red()); });
}
