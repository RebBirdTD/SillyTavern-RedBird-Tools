/** 三个能整理的菜单（魔法棒、☰、消息的「⋯」）共用的部分：排列存在哪、没整理过时怎么排、正在编辑哪一个。排列的算法在 core/wand.ts。 */
import { signal } from '@preact/signals';
import { defaultLayout, fullLayout, type WandLayout } from '../core/wand';
import { saveSettings, settings } from '../st/st';

export interface MenuEntry {
  key: string;
  name: string;
  /** 图标的 class */
  icon: string;
  /** 酒馆自带的 */
  native: boolean;
  /** 没整理过时放进「更多」 */
  rare?: boolean;
  /** 是哪个扩展加的；认不出是 '' */
  source?: () => Promise<string>;
}

export interface EditableMenu {
  /** 排列存在设置里的哪一项 */
  store: 'wandMenu' | 'chatMenu' | 'mesMenu';
  title: () => string;
  /** 现有的条目，按没整理过时的顺序 */
  entries: () => MenuEntry[];
  /** 排列改了以后，菜单要重画的话 */
  apply?: () => void;
}

/** 正在编辑的菜单 */
export const menuEditing = signal<EditableMenu | null>(null);

export function layoutOf(menu: EditableMenu, all: MenuEntry[]): WandLayout {
  const keys = all.map((e) => e.key);
  const saved = settings()[menu.store];
  return saved ? fullLayout(saved, keys) : defaultLayout(keys, all.filter((e) => e.rare).map((e) => e.key));
}
export function saveLayout(menu: EditableMenu, l: WandLayout): void { settings()[menu.store] = l; saveSettings(); menu.apply?.(); }
export function resetLayout(menu: EditableMenu): void { delete settings()[menu.store]; saveSettings(); menu.apply?.(); }
