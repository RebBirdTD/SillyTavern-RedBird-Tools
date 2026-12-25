/**
 * 悬浮球收纳：独立的一块，别处只用这里的 installOrbs、orbsOn、setOrbsOn。
 * 设置里关掉、或在原版界面时，什么都不做：魔法棒菜单里没有这一项，藏着的球全部放回来。这里出错也不影响工具箱的其他功能。
 */
import { computed, effect, signal } from '@preact/signals';
import { h, render } from 'preact';
import { t } from '../i18n/i18n';
import { saveSettings, settings } from '../st/st';
import { shellOn } from '../shell/Shell';
import { nativeIds, useBodyFont } from './find';
import { again, setHiding } from './hide';
import { Orbs, orbsOpen } from './Orbs';
import { cancelPick } from './pick';
import { inQr, setQrButton } from './qr';
import './orbs.css';

/** 设置里的开关。没设过 = 开 */
export const orbsOn = signal(true);
export function setOrbsOn(v: boolean): void {
  settings().orbs = { ...settings().orbs, off: !v };
  saveSettings();
  orbsOn.value = v;
}

/** 能不能打开：设置里开着，而且在三栏界面 */
export const orbsReady = computed(() => orbsOn.value && shellOn.value);
export const openOrbs = () => {
  const root = document.getElementById('rbt-orbs-root');
  if (root) useBodyFont(root); // 可能刚换过美化
  again();
  orbsOpen.value = true;
};
/** 打开魔法棒菜单时先去读名单，点「悬浮球收纳」时多半已经好了 */
const warmUp = () => { nativeIds().catch(() => {}); };

function menuItem(): HTMLElement {
  const item = document.createElement('div');
  item.id = 'rbt_orbs_button';
  item.className = 'list-group-item flex-container flexGap5 interactable';
  item.tabIndex = 0;
  const icon = document.createElement('div');
  icon.className = 'fa-regular fa-circle-dot extensionsMenuExtensionButton';
  const name = document.createElement('span');
  name.textContent = t('悬浮球收纳');
  item.append(icon, name);
  item.addEventListener('click', openOrbs);
  return item;
}

export function installOrbs(): void {
  try {
    orbsOn.value = !settings().orbs?.off;
    inQr.value = !!settings().orbs?.inQr;
    const active = orbsReady;
    let root: HTMLElement | null = null, item: HTMLElement | null = null;
    effect(() => {
      const on = active.value;
      try {
        if (on && !root) {
          root = document.createElement('div');
          root.id = 'rbt-orbs-root';
          root.className = 'rbt-scope';
          document.documentElement.append(root); // 和 body 并列：酒馆的 body 自成一层，里面的盖不过外面的悬浮球
          useBodyFont(root);
          const app = document.createElement('div');
          root.append(app);
          render(h(Orbs, { host: root }), app);
          item = menuItem();
          document.getElementById('extensionsMenu')?.append(item);
          document.getElementById('extensionsMenuButton')?.addEventListener('click', warmUp);
        } else if (!on && root) {
          orbsOpen.value = false;
          cancelPick();
          render(null, root.firstElementChild!);
          root.remove(); item?.remove();
          document.getElementById('extensionsMenuButton')?.removeEventListener('click', warmUp);
          root = item = null;
        }
        setHiding(on);
      } catch (e) { console.error('[RedBird] 悬浮球收纳出错', e); }
    });
    effect(() => {
      const on = active.value && inQr.value;
      try { setQrButton(on, openOrbs); } catch (e) { console.error('[RedBird] 快速回复那排的悬浮球按钮出错', e); }
    });
  } catch (e) { console.error('[RedBird] 悬浮球收纳没装上', e); }
}
