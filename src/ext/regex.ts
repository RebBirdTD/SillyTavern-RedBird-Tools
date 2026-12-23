/**
 * 正则的读和写：全局的、正在用的预设带的、正在聊的卡带的。都走酒馆自己的正则引擎，
 * 和酒馆「正则」面板改的是同一份。界面在 Regex.tsx。
 */
import { signal } from '@preact/signals';
import { shift } from '../core/regexText';
import { ctx, currentCharacter, loaded, reloadChatSafe, saveSettings, toast, type Any } from '../st/st';
import { archiveVersion } from '../tools/cards/cards';
import { refreshEnv } from '../tools/env/env';
import { globalValue, setGlobal } from '../tools/env/setup';
import { t } from '../i18n/i18n';

export type RxScope = 'global' | 'preset' | 'card';
export const RX_SCOPES: RxScope[] = ['global', 'preset', 'card'];
/** 酒馆引擎里的编号（SCRIPT_TYPES） */
const TYPE: Record<RxScope, number> = { global: 0, card: 1, preset: 2 };
/** 用在哪些文字上（regex_placement） */
export const PLACE = { user: 1, ai: 2, slash: 3, world: 5, thinking: 6 } as const;

export const rxTick = signal(0);
const engine = (): Any => loaded.regexEngine;

export const scriptsOf = (scope: RxScope): Any[] => engine()?.getScriptsByType?.(TYPE[scope]) ?? [];
export const findScript = (scope: RxScope, id: string): Any | undefined => scriptsOf(scope).find((s) => String(s.id) === id);

/** 这一组现在是谁的：哪张卡、哪个预设。等着写进去的时候换了卡，就不能写到别人那里。 */
export function ownerOf(scope: RxScope): string {
  if (scope === 'card') return String(currentCharacter()?.avatar ?? '');
  if (scope === 'preset') return `${engine()?.getCurrentPresetAPI?.() ?? ''}/${engine()?.getCurrentPresetName?.() ?? ''}`;
  return '';
}
export function ownerName(scope: RxScope): string {
  return String((scope === 'card' ? currentCharacter()?.name : scope === 'preset' ? engine()?.getCurrentPresetName?.() : '') ?? '');
}
/** 能不能往这一组里加：要有正在聊的卡 / 正在用的预设 */
export const hasOwner = (scope: RxScope): boolean => scope === 'global' || !!ownerName(scope);

export function isAllowed(scope: RxScope): boolean {
  if (scope === 'global') return true;
  return scope === 'card' ? !!engine()?.isScopedScriptsAllowed?.(currentCharacter()) : !!engine()?.isPresetScriptsAllowed?.(engine().getCurrentPresetAPI(), engine().getCurrentPresetName());
}
export function setAllowed(scope: RxScope, on: boolean): void {
  const re = engine();
  if (scope === 'card') { if (on) re.allowScopedScripts(currentCharacter()); else re.disallowScopedScripts(currentCharacter()); }
  if (scope === 'preset') { if (on) re.allowPresetScripts(re.getCurrentPresetAPI(), re.getCurrentPresetName()); else re.disallowPresetScripts(re.getCurrentPresetAPI(), re.getCurrentPresetName()); }
  saveSettings();
  changed();
}

// ------------------------------------------------- 聊天要重画 ---
// 正则改了，聊天要重新载入才看得到。面板开着时聊天被挡住，等面板关了再载入一次，
// 免得每拨一个开关就载入一次（长聊天在手机上要好几秒）。

let covered: () => boolean = () => false;
let dirty = '';
let timer: ReturnType<typeof setTimeout> | undefined;
export function setCovered(f: () => boolean): void { covered = f; }
/** 面板关了：有改动就重画聊天；中途换了聊天的，新聊天打开时已经是新的 */
export function flushChat(): void {
  if (!dirty) return;
  const id = dirty;
  dirty = '';
  if (ctx().getCurrentChatId?.() === id) void reloadChatSafe();
}
function chatChanged(): void {
  dirty = String(ctx().getCurrentChatId?.() ?? '');
  clearTimeout(timer);
  if (dirty) timer = setTimeout(() => { if (!covered()) flushChat(); }, 600);
}

function changed(): void {
  rxTick.value++;
  archiveVersion.value++;
  refreshEnv();
  chatChanged();
}

/** 让酒馆自己的正则列表按现在的数据重画（换回原版界面时用）。它没有公开的方法，用它挂在「换聊天」上的那个。 */
export function redrawStRegex(): void {
  // 那个函数顺便会问「要不要启用这张卡的正则」（每张卡只问一次）。换聊天时该问的已经问过；
  // 之后才加进卡里的，界面上有「允许运行」的开关，不要在重画时突然弹一个窗口
  const avatar = currentCharacter()?.avatar;
  if (avatar && scriptsOf('card').length) ctx().accountStorage?.setItem?.(`AlertRegex_${avatar}`, 'true');
  const list: Any[] = ctx().eventSource?.events?.[ctx().eventTypes?.CHAT_CHANGED] ?? [];
  try { void list.find((f) => f?.name === 'checkCharEmbeddedRegexScripts')?.(); } catch { /* 酒馆换了写法：换聊天时它会自己重画 */ }
}

// ------------------------------------------------------------- 写 ---

async function write(scope: RxScope, list: Any[]): Promise<void> {
  await engine().saveScriptsByType(list, TYPE[scope]);
  saveSettings();
  changed();
}

/** 改一条的内容。owner 是开始改的时候这一组属于谁。 */
export async function patchScript(scope: RxScope, owner: string, id: string, patch: Any): Promise<void> {
  if (ownerOf(scope) !== owner || !findScript(scope, id)) return;
  await write(scope, scriptsOf(scope).map((s) => (String(s.id) === id ? { ...s, ...patch } : s)));
}

export const isOn = (scope: RxScope, s: Any): boolean => (scope === 'global' ? !!globalValue(`r:${s.id}`) : !s.disabled);

export async function setOn(scope: RxScope, ids: string[], on: boolean): Promise<void> {
  if (scope === 'global') {
    // 正在聊的卡单独开关了这一条的，按「全局」改，这张卡继续用自己的
    for (const id of ids) await setGlobal(`r:${id}`, on);
    rxTick.value++;
    archiveVersion.value++;
    refreshEnv();
    return;
  }
  await write(scope, scriptsOf(scope).map((s) => (ids.includes(String(s.id)) ? { ...s, disabled: !on } : s)));
}

const newId = (): string => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;

/** 新建一条，返回它的 id。往预设、角色卡里加时顺手允许运行（和酒馆一样），不然加了也没用。 */
export async function createScript(scope: RxScope): Promise<string> {
  const id = newId();
  await write(scope, [...scriptsOf(scope), {
    id, scriptName: t('新正则'), findRegex: '', replaceString: '', trimStrings: [], placement: [PLACE.ai],
    disabled: false, markdownOnly: true, promptOnly: false, runOnEdit: true, substituteRegex: 0, minDepth: null, maxDepth: null,
  }]);
  if (!isAllowed(scope)) setAllowed(scope, true);
  return id;
}

export async function copyScript(scope: RxScope, id: string): Promise<string> {
  const s = findScript(scope, id);
  if (!s) return '';
  const nid = newId();
  const list = [...scriptsOf(scope)];
  list.splice(list.findIndex((x) => String(x.id) === id) + 1, 0, { ...structuredClone(s), id: nid, scriptName: t('{name} 副本', { name: s.scriptName }) });
  await write(scope, list);
  return nid;
}

export const reorder = (scope: RxScope, id: string, by: -1 | 1): Promise<void> => write(scope, shift(scriptsOf(scope), id, by));

/** 删掉预设 / 角色卡里的（全局的走 trash：有备份）。弹一条通知，点一下放回去。 */
export async function removeScripts(scope: RxScope, ids: string[]): Promise<void> {
  const owner = ownerOf(scope);
  const before = scriptsOf(scope);
  const gone = before.map((s, index) => ({ s, index })).filter((x) => ids.includes(String(x.s.id)));
  if (!gone.length) return;
  await write(scope, before.filter((s) => !ids.includes(String(s.id))));
  let undone = false;
  toast('success', t('已删除 {n} 条正则。点这里撤销。', { n: gone.length }), undefined, {
    timeOut: 15000,
    onclick: () => {
      if (undone) return;
      if (ownerOf(scope) !== owner) { toast('error', t('没能撤销。请先回到原来的角色卡或预设，再点这条通知。')); return; }
      undone = true;
      const list = [...scriptsOf(scope)];
      for (const g of gone) if (!list.some((x) => x.id === g.s.id)) list.splice(Math.min(g.index, list.length), 0, g.s);
      void write(scope, list);
    },
  });
}

/** 把预设 / 角色卡里的移到全局：先加进全局，再从原来的地方拿掉。 */
export async function moveToGlobal(scope: RxScope, ids: string[]): Promise<void> {
  const moving = scriptsOf(scope).filter((s) => ids.includes(String(s.id)));
  if (scope === 'global' || !moving.length) return;
  await write('global', [...scriptsOf('global').filter((s) => !ids.includes(String(s.id))), ...moving]);
  await write(scope, scriptsOf(scope).filter((s) => !ids.includes(String(s.id))));
  toast('success', t('已把 {n} 条正则移到全局。', { n: moving.length }));
}
