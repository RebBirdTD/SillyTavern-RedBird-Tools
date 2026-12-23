/**
 * 正则的读和写：全局的、正在用的预设带的、正在聊的卡带的。都走酒馆自己的正则引擎，
 * 和酒馆「正则」面板改的是同一份。界面在 Regex.tsx。
 */
import { signal } from '@preact/signals';
import { insertUnique, putBack } from '../core/regexList';
import { shift } from '../core/regexText';
import { allowPlace, currentApi, currentPreset, isPlaceAllowed, newRegexId as newId, readRegex, regexJob, updateRegex, type RegexPlace } from '../st/regexStore';
import { ctx, currentCharacter, reloadChatSafe, toast, type Any } from '../st/st';
import { archiveVersion } from '../tools/cards/cards';
import { refreshEnv } from '../tools/env/env';
import { globalValue, setGlobalMany } from '../tools/env/setup';
import { t } from '../i18n/i18n';

export type RxScope = 'global' | 'preset' | 'card';
export const RX_SCOPES: RxScope[] = ['global', 'preset', 'card'];
/** 用在哪些文字上（regex_placement） */
export const PLACE = { user: 1, ai: 2, slash: 3, world: 5, thinking: 6 } as const;

export const rxTick = signal(0);

/** 这一组现在是谁的：哪张卡、哪个预设。要在点下去的时候取，等着写进去时换了卡也不会写到别人那里。没有是 null。 */
export function placeOf(scope: RxScope): RegexPlace | null {
  if (scope === 'global') return { kind: 'global' };
  if (scope === 'card') { const key = String(currentCharacter()?.avatar ?? ''); return key ? { kind: 'card', key } : null; }
  const key = currentPreset();
  return key ? { kind: 'preset', key, api: currentApi() } : null;
}
export const scriptsOf = (scope: RxScope): Any[] => { const at = placeOf(scope); return (at && readRegex(at)) || []; };
export const findScript = (scope: RxScope, id: string): Any | undefined => scriptsOf(scope).find((s) => String(s.id) === id);
/** 用来比较是不是还是同一张卡、同一个预设 */
export const ownerOf = (scope: RxScope): string => JSON.stringify(placeOf(scope));
export function ownerName(scope: RxScope): string {
  return String((scope === 'card' ? currentCharacter()?.name : scope === 'preset' ? currentPreset() : '') ?? '');
}
/** 能不能往这一组里加：要有正在聊的卡 / 正在用的预设 */
export const hasOwner = (scope: RxScope): boolean => !!placeOf(scope);

export const isAllowed = (scope: RxScope): boolean => { const at = placeOf(scope); return !!at && isPlaceAllowed(at); };
export function setAllowed(scope: RxScope, on: boolean): void {
  const at = placeOf(scope);
  if (!at) return;
  allowPlace(at, on);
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

const failed = (e: unknown): void => { console.error('[RedBird] regex save failed', e); toast('error', t('没能保存正则。请再试一次。（{error}）', { error: (e as Error).message })); };
/** 做一件写正则的事，做完重画；没存上就告诉玩家，返回 false */
async function save(job: Promise<boolean>): Promise<boolean> {
  try { return await job; } catch (e) { failed(e); return false; } finally { changed(); }
}
const update = (at: RegexPlace | null, change: (list: Any[]) => Any[]): Promise<boolean> => (at ? save(updateRegex(at, change)) : Promise.resolve(false));

/** 改一条的内容。at 是打开这一条时它在哪（那张卡、那个预设），中途换了卡也写回原来那张。 */
export const patchScript = (at: RegexPlace | null, id: string, patch: Any): Promise<boolean> => update(at, (list) => list.map((s) => (String(s.id) === id ? { ...s, ...patch } : s)));

export const isOn = (scope: RxScope, s: Any): boolean => (scope === 'global' ? !!globalValue(`r:${s.id}`) : !s.disabled);

export async function setOn(scope: RxScope, ids: string[], on: boolean, at = placeOf(scope)): Promise<void> {
  if (scope === 'global') {
    // 正在聊的卡单独开关了这一条的，按「全局」改，这张卡继续用自己的。聊天等面板关了一起重画
    await setGlobalMany(ids.map((id) => `r:${id}`), on, { reload: false });
    changed();
    return;
  }
  await update(at, (list) => list.map((s) => (ids.includes(String(s.id)) ? { ...s, disabled: !on } : s)));
}

/** 新建一条，返回它的 id（没建成是空的）。往预设、角色卡里加时顺手允许运行（和酒馆一样），不然加了也没用。 */
export async function createScript(scope: RxScope): Promise<string> {
  const at = placeOf(scope);
  const id = newId();
  if (!at || !(await update(at, (list) => [...list, {
    id, scriptName: t('新正则'), findRegex: '', replaceString: '', trimStrings: [], placement: [PLACE.ai],
    disabled: false, markdownOnly: true, promptOnly: false, runOnEdit: true, substituteRegex: 0, minDepth: null, maxDepth: null,
  }]))) return '';
  if (!isPlaceAllowed(at)) { allowPlace(at, true); changed(); }
  return id;
}

export async function copyScript(scope: RxScope, id: string): Promise<string> {
  const nid = newId();
  let made = false;
  const ok = await update(placeOf(scope), (list) => list.flatMap((s) => {
    if (String(s.id) !== id) return [s];
    made = true;
    return [s, { ...structuredClone(s), id: nid, scriptName: t('{name} 副本', { name: s.scriptName }) }];
  }));
  return ok && made ? nid : '';
}

export const reorder = (scope: RxScope, id: string, by: -1 | 1): Promise<boolean> => update(placeOf(scope), (list) => shift(list, id, by));

/** 删掉预设 / 角色卡里的（全局的走 trash：有备份）。弹一条通知，点一下放回去；放回原来那张卡、那个预设，不管现在在哪。 */
export async function removeScripts(at: RegexPlace | null, ids: string[]): Promise<void> {
  let gone: { s: Any; index: number }[] = [];
  const ok = await update(at, (list) => {
    gone = list.map((s, index) => ({ s, index })).filter((x) => ids.includes(String(x.s.id)));
    return list.filter((s) => !ids.includes(String(s.id)));
  });
  if (!ok || !gone.length) return;
  let undone = false;
  toast('success', t('已删除 {n} 条正则。点这里撤销。', { n: gone.length }), undefined, {
    timeOut: 15000,
    onclick: () => { if (!undone) { undone = true; void update(at, (list) => putBack(list, gone)); } },
  });
}

/** 把预设 / 角色卡里的移到全局：先加进全局，确认存上了，再从原来的地方拿掉。原来的没拿掉就把全局的撤回，不留两份。 */
export async function moveToGlobal(at: RegexPlace | null, ids: string[]): Promise<boolean> {
  if (!at || at.kind === 'global') return false;
  let n = 0;
  const ok = await save(regexJob(async ({ read, write }) => {
    const from = await read(at);
    const moving = from?.filter((s) => ids.includes(String(s.id))) ?? [];
    if (!from || !moving.length) return false;
    const { list, ids: now } = insertUnique((await read({ kind: 'global' }))!, moving, newId);
    const added = new Set(now.values());
    try {
      await write({ kind: 'global' }, list);
      await write(at, from.filter((s) => !ids.includes(String(s.id))));
    } catch (e) {
      await updateRegex({ kind: 'global' }, (cur) => cur.filter((s) => !added.has(String(s.id))));
      throw e;
    }
    n = moving.length;
    return true;
  }));
  if (ok) toast('success', t('已把 {n} 条正则移到全局。', { n }));
  return ok;
}
