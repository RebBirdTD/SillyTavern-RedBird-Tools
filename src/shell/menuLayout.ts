/** 三个能整理的菜单（魔法棒、☰、消息的「⋯」）共用的部分：排列存在哪、没整理过时怎么排、正在编辑哪一个。排列的算法在 core/wand.ts。 */
import { computed, effect, signal } from '@preact/signals';
import { defaultLayout, fullLayout, type WandLayout } from '../core/wand';
import { t } from '../i18n/i18n';
import { saveSettings, settings } from '../st/st';
import { shellOn } from './Shell';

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

export type MenuStore = 'wandMenu' | 'chatMenu' | 'mesMenu';
export interface EditableMenu {
  /** 排列存在设置里的哪一项 */
  store: MenuStore;
  title: () => string;
  /** 现有的条目，按没整理过时的顺序 */
  entries: () => MenuEntry[];
  /** 排列改了以后，菜单要重画的话 */
  apply?: () => void;
}

/** 设置里关掉的几个：用酒馆原来的菜单。排好的顺序留着，再打开时还在 */
const stMenus = signal<MenuStore[]>([]);
export const menuPicked = (store: MenuStore): boolean => !stMenus.value.includes(store);
/** 三个菜单和它们的名字 */
export const MENUS: readonly [MenuStore, () => string][] = [['wandMenu', () => t('魔法棒菜单')], ['chatMenu', () => t('聊天菜单')], ['mesMenu', () => t('消息菜单')]];
export function setMenusPicked(on: boolean): void {
  stMenus.value = on ? [] : MENUS.map(([m]) => m);
  settings().stMenus = stMenus.value;
  saveSettings();
}
/** 现在是不是红鸟的菜单：三栏界面里，设置里也开着 */
export const menuOn = (store: MenuStore): boolean => shellOn.value && menuPicked(store);

/** 样式只在用红鸟的菜单时生效：body 上各有一个 class（rbt-wandMenu、rbt-chatMenu、rbt-mesMenu） */
export function installMenuSwitches(): void {
  stMenus.value = settings().stMenus ?? [];
  const classes = computed(() => MENUS.map(([k]) => [k, menuOn(k)] as const));
  effect(() => { for (const [k, on] of classes.value) document.body.classList.toggle(`rbt-${k}`, on); });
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
