/**
 * 把红鸟版 API 面板放进酒馆的 API 面板（#rm_api_block），只在三栏界面里出现。
 * 酒馆自己的内容一个都不移动、不删：平时藏着（CSS），「这个来源的全部选项」打开时、来源要用酒馆的表单填时，接在下面显示。
 * 标题栏「⇄ 原版界面」（shell/tidy.ts）切到原版时，这一页整个不出现。
 */
import { effect } from '@preact/signals';
import { h, render } from 'preact';
import { openDrawers } from '../shell/drawers';
import { shellOn } from '../shell/Shell';
import { tidyRed } from '../shell/tidy';
import { installApiBridge } from './bridge';
import { ApiPage, apiView, moreOpen, nativeShown } from './Panel';

const panel = () => document.getElementById('rm_api_block');
const red = () => shellOn.value && !!tidyRed.value.api;
const Root = () => (red() && openDrawers.value.includes('api') ? h(ApiPage, {}) : null);

export function installApiPanel(): void {
  const p = panel();
  const head = p?.querySelector(':scope > .rbt-sheet-head');
  if (!p || !head || document.getElementById('rbt-api-root')) return;
  const root = document.createElement('div');
  root.id = 'rbt-api-root';
  root.className = 'rbt-scope';
  head.after(root);
  void installApiBridge();
  render(h(Root, {}), root);
  effect(() => {
    p.classList.toggle('rbt-api-own', red());
    p.classList.toggle('rbt-api-native', red() && openDrawers.value.includes('api') && nativeShown());
  });
  // 每次打开都从主页开始
  let was = false;
  effect(() => {
    const on = openDrawers.value.includes('api');
    if (on && !was) { apiView.value = 'home'; moreOpen.value = false; }
    was = on;
  });
  let view = apiView.peek();
  effect(() => { const v = apiView.value; if (v !== view) { view = v; moreOpen.value = false; p.scrollTop = 0; } });
}
