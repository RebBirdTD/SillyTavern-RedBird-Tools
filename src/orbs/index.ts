/**
 * 悬浮球管理：独立的一块，别处只用这里的 installOrbs、orbsOn、setOrbsOn。
 * 设置里关掉、或在原版界面时，什么都不做：魔法棒菜单里没有这一项，藏着的球全部放回来。这里出错也不影响工具箱的其他功能。
 */
import { computed, effect, signal } from '@preact/signals';
import { h, render } from 'preact';
import { t } from '../i18n/i18n';
import { saveSettings, settings } from '../st/st';
import { shellOn } from '../shell/Shell';
import { setHiding } from './hide';
import { Orbs, orbsOpen } from './Orbs';
import './orbs.css';

/** 设置里的开关。没设过 = 开 */
export const orbsOn = signal(true);
export function setOrbsOn(v: boolean): void {
  settings().orbs = { ...settings().orbs, off: !v };
  saveSettings();
  orbsOn.value = v;
}

function menuItem(): HTMLElement {
  const item = document.createElement('div');
  item.id = 'rbt_orbs_button';
  item.className = 'list-group-item flex-container flexGap5 interactable';
  item.tabIndex = 0;
  const icon = document.createElement('div');
  icon.className = 'fa-regular fa-circle-dot extensionsMenuExtensionButton';
  const name = document.createElement('span');
  name.textContent = t('悬浮球');
  item.append(icon, name);
  item.addEventListener('click', () => { orbsOpen.value = true; });
  return item;
}

export function installOrbs(): void {
  try {
    orbsOn.value = !settings().orbs?.off;
    const active = computed(() => orbsOn.value && shellOn.value);
    let root: HTMLElement | null = null, item: HTMLElement | null = null;
    effect(() => {
      const on = active.value;
      try {
        if (on && !root) {
          root = document.createElement('div');
          root.id = 'rbt-orbs-root';
          root.className = 'rbt-scope';
          document.documentElement.append(root); // 和 body 并列：酒馆的 body 自成一层，里面的盖不过外面的悬浮球
          render(h(Orbs, null), root);
          item = menuItem();
          document.getElementById('extensionsMenu')?.append(item);
        } else if (!on && root) {
          orbsOpen.value = false;
          render(null, root);
          root.remove(); item?.remove();
          root = item = null;
        }
        setHiding(on);
      } catch (e) { console.error('[RedBird] 悬浮球管理出错', e); }
    });
  } catch (e) { console.error('[RedBird] 悬浮球管理没装上', e); }
}
