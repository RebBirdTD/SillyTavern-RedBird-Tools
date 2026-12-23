/** 扩展·正则面板现在看的是什么；别处要打开某一条正则、某个扩展的设置，都从这里走。 */
import { closeSheet } from '../ui/views';
import { signal } from '@preact/signals';
import { openDrawer } from '../shell/drawers';
import { RX_SCOPES, findScript, scriptsOf, type RxScope } from './regex';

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
export const rxSheet = signal<{ scope: RxScope; id: string } | null>(null);

let shellOn: () => boolean = () => false;
export function setShellCheck(f: () => boolean): void { shellOn = f; }
/** 红鸟版的扩展·正则面板是不是在用：三栏界面开着，而且没换成原版界面 */
export const ownPanel = (): boolean => shellOn() && extMode.value === 'red';

export function showRegexPanel(scope?: RxScope): void {
  extTab.value = 'regex';
  const first = scope && scriptsOf(scope)[0];
  if (scope && first) rxSel.value = { scope, id: String(first.id) };
  rxDetail.value = false;
  closeSheet();
  openDrawer('extensions');
}

/** 在哪一组里找得到这条正则 */
export function locate(id: string): { scope: RxScope; id: string } | null {
  for (const scope of RX_SCOPES) if (findScript(scope, id)) return { scope, id };
  return null;
}

export function showExtension(key: string): void {
  extTab.value = 'ext';
  extSel.value = key;
  extDetail.value = true;
  closeSheet();
  openDrawer('extensions');
}
