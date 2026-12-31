/** 扩展·正则面板现在看的是什么；别处要打开某一条正则、某个扩展的设置，都从这里走。 */
import { closeSheet } from '../ui/views';
import { signal } from '@preact/signals';
import { openDrawer } from '../shell/drawers';
import { scriptsOf, type RxScope } from './regex';

export type ExtMode = 'red' | 'st';
export const extMode = signal<ExtMode>('red');
export type ExtTab = 'regex' | 'ext';
export const extTab = signal<ExtTab>('ext');

/** 选中的那一条；detail：手机上是不是在详情里 */
export const rxSel = signal<{ scope: RxScope; id: string } | null>(null);
export const rxDetail = signal(false);
/** 扩展的文件夹名（third-party/… 或酒馆自带的名字）；block:… 是认不出属于哪个扩展的设置块 */
export const extSel = signal('');
export const extDetail = signal(false);
/** 在别的页面上打开一条正则的编辑（盖在上面，关掉回到原处） */
export const rxSheet = signal<{ scope: RxScope; id: string; owner: string } | null>(null);

/** 「全部」里展开着的来源。默认都收起来：先看到分成哪几份，再点开要找的那份。只是看的方式，不存 */
export const openScopes = signal<ReadonlySet<RxScope>>(new Set());
export const setScope = (x: RxScope, on: boolean): void => { const s = new Set(openScopes.value); if (on) s.add(x); else s.delete(x); openScopes.value = s; };

let shellOn: () => boolean = () => false;
export function setShellCheck(f: () => boolean): void { shellOn = f; }
/** 红鸟版的扩展·正则面板是不是在用：三栏界面开着，而且没换成原版界面 */
export const ownPanel = (): boolean => shellOn() && extMode.value === 'red';

export function showRegexPanel(scope?: RxScope): void {
  extTab.value = 'regex';
  if (scope) setScope(scope, true);
  const first = scope && scriptsOf(scope)[0];
  if (scope && first) rxSel.value = { scope, id: String(first.id) };
  rxDetail.value = false;
  closeSheet();
  openDrawer('extensions');
}

export function showExtension(key: string): void {
  extTab.value = 'ext';
  extSel.value = key;
  closeSheet();
  // 放在关掉工具箱之后：关掉时会清掉它（mount.ts），手机上就只看到列表
  extDetail.value = true;
  openDrawer('extensions');
}
