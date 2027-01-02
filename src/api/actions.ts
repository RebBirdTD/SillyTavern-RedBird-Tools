/**
 * API 页面上的几个动作：哪个是全局、换全局、绑定角色卡和预设、删除。
 * 「绑定」还是工具箱原来那一份（角色档案里的模型、预设文件里的模型），只是多记了用哪个 API。
 */
import { signal } from '@preact/signals';
import { savedConn } from '../core/apiProfile';
import type { ModelChoice } from '../core/cards';
import { t } from '../i18n/i18n';
import { APP_NAME, confirmBox, ctx, escHtml, settings, toast, type Any } from '../st/st';
import { openDrawer } from '../shell/drawers';
import { setTidy } from '../shell/tidy';
import { globalValue, heldByCard, holdsApi, inTurn, presetModel, setCardItem, setGlobal, setPresetModel } from '../tools/env/setup';
import { apiConnected, currentModel, modelsApply, sameModel, setModel, withoutModelGuard } from '../tools/model';
import { backTo, blocked, bump, deleteSaved, isSpot, liveConn, liveId, openForEdit, type Profile, profiles, profilesOn, saveLive, saveModel, settled, spot, useProfile } from './bridge';

/** 正在改、但现在的连接和它存着的还对不上的那一个（密钥删掉了，换过去也连不上）：照样当成「现在这个」让玩家改 */
export const editing = signal('');

/** 全局用的是哪一个。'' = 现在用的、没有保存过的 */
export function globalApi(): string {
  const m = modelsApply() ? globalValue('model') as ModelChoice | null : null;
  return m ? (profiles().some((p) => p.id === m.profile) ? String(m.profile) : '') : liveId();
}
/** 全局用的没保存过，而且现在连着的是别的（正在聊的卡用自己的） */
export const globalModel = (): ModelChoice | null => (modelsApply() ? globalValue('model') as ModelChoice | null : null);

/** 绑定时记下来的：这个 API 和它的默认模型 */
export const choiceOf = (p: Profile, model = p.conn.model ?? ''): ModelChoice => ({ source: p.conn.source, model, profile: p.id });

/** 聊天补全的预设。现在用的是别的 API 类型时，酒馆默认给的是那一种的预设，名字可能一样 */
export const ccPresets = (): string[] => { try { return ctx().getPresetManager?.('openai')?.getAllPresets?.() ?? []; } catch { return []; } };

export interface BoundCard { avatar: string; name: string; model: ModelChoice }
export const boundCards = (): BoundCard[] => {
  const all = settings().profiles;
  return (ctx().characters ?? []).filter((c: Any) => all[c.avatar]?.model).map((c: Any) => ({ avatar: String(c.avatar), name: String(c.name), model: all[c.avatar]!.model! }));
};
export const boundPresets = (): { name: string; model: ModelChoice }[] => ccPresets().flatMap((name) => { const model = presetModel(name); return model ? [{ name, model }] : []; });

/**
 * 换走以前：现在连着的没有保存过，问要不要先保存。返回能不能接着换。
 */
export async function leaveUnsaved(): Promise<boolean> {
  if (!profilesOn() || liveId() || !apiConnected()) return true;
  const r = await ctx().Popup?.show?.confirm?.(escHtml(t('先保存当前的 API 吗？')), escHtml(t('保存后，以后可以直接换回来。不保存，想换回来要重新填写地址和密钥。')),
    { okButton: t('保存并切换'), cancelButton: t('取消'), customButtons: [t('直接切换')] });
  // 酒馆的弹窗：确定是 1，取消是 0 或 null，第一个自定义按钮是 2
  if (r === 1 || r === true) { if (await inTurn(() => saveLive(''))) return true; toast('error', t('没能保存当前的 API，所以没有切换。请再试一次。'), APP_NAME); return false; }
  return r === 2;
}

/**
 * 换成全局 API。正在聊的卡用自己的 API 时，离开这张卡后才换。
 * 没连上就换回原来的；stay = 留在新的上面（要去改它的地址、密钥时）。返回换成没有。
 */
export function useAsGlobal(p: Profile, o: { stay?: boolean } = {}): Promise<boolean> {
  // 从换到确认要几秒。这时又点了另一个：等这次整个做完，不然会把后来的那个当成「没换成」，又换回去
  const job = moving.then(() => switchTo(p, o));
  moving = job.catch(() => {});
  return job;
}
let moving: Promise<unknown> = Promise.resolve();
async function switchTo(p: Profile, { stay = false }: { stay?: boolean }): Promise<boolean> {
  // 换的时候可能进了一张用自己 API 的卡，所以每一步动连接以前都再看一次
  const own = holdsApi;
  const held = own();
  const no = blocked(p.id);
  if (no && (!stay || !p.conn.source || no === 'native')) {
    // 文本补全、没记来源的，地址和密钥只能在原版界面里填
    toast('warning', no === 'native' ? t('「{name}」要在原版界面里切换。', { name: p.name }) : !p.conn.source ? t('「{name}」要在原版界面里修改，没有切换。', { name: p.name }) : no === 'nourl' ? t('「{name}」没有记录地址，没有切换。点「切换并编辑」填写地址。', { name: p.name }) : no === 'gone' ? t('「{name}」的密钥已删除，没有切换。点「切换并编辑」重新选择密钥。', { name: p.name }) : t('「{name}」没有记录密钥，没有切换。点「切换并编辑」选择密钥。', { name: p.name }), APP_NAME);
    return false;
  }
  if (!held && !await leaveUnsaved()) return false;
  if (no) { await inTurn(async () => { if (!own()) { await openForEdit(p.id); editing.value = p.id; } }); return false; }
  // 别的那份编辑到一半的，连接已经换走了
  editing.value = '';
  const was = globalModel();
  const before = spot();
  if (p.conn.source && modelsApply()) await setGlobal('model', choiceOf(p));
  if (held) return true;
  // 另一种 API 类型、和原来连的是同一处的副本：上面不会换，直接选它
  if (liveId() !== p.id) await inTurn(async () => {
    if (own()) return;
    // 只绑了模型的卡：换的是 API，它绑的模型不能跟着换成这一份的默认模型
    const mine = heldByCard('model') !== null ? currentModel() : null;
    await useProfile(p.id, { apiOnly: true });
    if (mine && !sameModel(currentModel(), mine)) await withoutModelGuard(() => setModel(mine));
  });
  // 连着的可能还是原来那个（密钥没换成，就没有切换）
  const ok = await settled() && liveId() === p.id;
  if (ok || stay) return ok;
  // 正在进卡的，等它换完再看：连着的是卡的，不是没连上。全局已经记成新的，离开这张卡才换
  await inTurn(async () => {});
  if (own()) return true;
  if (was?.profile || was?.at) await setGlobal('model', was);
  await settled();
  let back = true;
  await inTurn(async () => {
    if (own()) return;
    // 原来那把密钥可能已经删掉，换不回去：照样要告诉玩家
    if (!isSpot(before)) await backTo(before).catch((e) => console.warn('[RedBird] could not go back to the previous API', e));
    back = isSpot(before);
  });
  toast('error', back ? t('没有连上「{name}」，已换回原来的 API。', { name: p.name }) : t('没有连上「{name}」，也没能换回原来的 API。请在这里检查连接。', { name: p.name }), APP_NAME);
  return false;
}

/** 换默认模型：存进这个 API；它是全局的，全局也跟着换 */
export async function setDefaultModel(id: string, model: string): Promise<void> {
  const g = globalApi();
  // 还没有模型的（没读到列表、第一次填）：先当成「这个 API，没选模型」
  const now = globalModel() ?? (modelsApply() ? { source: liveConn().source, model: '', ...(id ? { profile: id } : {}) } : null);
  if (id) saveModel(id, model);
  if (now && (id ? g === id : !g)) await setGlobal('model', { ...now, model });
  bump();
}

export async function bindCard(p: Profile, c: { avatar: string; name: string }): Promise<void> { await setCardItem(c.avatar, c.name, 'model', choiceOf(p)); bump(); }
export async function unbindCard(c: { avatar: string; name: string }): Promise<void> { await setCardItem(c.avatar, c.name, 'model', null); bump(); }
export async function bindPreset(p: Profile, name: string): Promise<void> {
  await setPresetModel(name, choiceOf(p)); bump();
}
export async function unbindPreset(name: string): Promise<void> { await setPresetModel(name, null); bump(); }

/** 删除几个 API：先列出会受影响的角色卡和预设。返回删了没有 */
export async function removeApis(ids: string[]): Promise<boolean> {
  const list = profiles().filter((p) => ids.includes(p.id));
  if (!list.length) return false;
  const cards = boundCards().filter((c) => ids.includes(String(c.model.profile)));
  const pres = boundPresets().filter((x) => ids.includes(String(x.model.profile)));
  const names = [...cards.map((c) => c.name), ...pres.map((x) => x.name)];
  const title = list.length === 1 ? t('删除「{name}」？', { name: list[0].name }) : t('删除 {n} 个 API？', { n: list.length });
  const shown = names.slice(0, 5).join(t('、')) + (names.length > 5 ? t(' 等 {n} 个', { n: names.length }) : '');
  const text = names.length ? t('{names} 绑定了它。删除后，它们改用全局 API。', { names: shown }) : t('保存的地址和模型会一起删除。');
  const note = [ids.includes(liveId()) ? t('当前聊天会继续使用它，直到你换成别的 API。') : '', t('密钥不会删除，仍在酒馆的密钥管理里。')].filter(Boolean).join(' ');
  if (!await confirmBox(title, text, note, t('删除'))) return false;
  // 先解除绑定再删：解除时正在聊的卡要换回全局，全局可能就是要删的这个
  for (const c of cards) await unbindCard(c);
  for (const x of pres) await unbindPreset(x.name);
  deleteSaved(ids);
  return true;
}

/** 打开酒馆原来的 API 界面。没在用的要先换过去：酒馆那一页只能改现在连着的 */
export async function openNative(p?: Profile): Promise<void> {
  // 换不过去、也只能在原版界面里改的：直接打开，不换
  if (p && p.id !== liveId() && p.id !== editing.peek() && (p.conn.source ? blocked(p.id) !== 'native' : !blocked(p.id))) {
    if (heldByCard('model') !== null) { toast('info', holdNote(), APP_NAME); return; }
    if (!await confirmBox(t('切换并打开原版界面？'), t('酒馆只能编辑当前的 API。继续会把全局 API 换成「{name}」。', { name: p.name }), null, t('切换并打开'))) return;
    if (!await useAsGlobal(p, { stay: true }) && liveId() !== p.id && editing.peek() !== p.id) return;
  }
  setTidy('api', false);
  openDrawer('api');
}
/** 正在聊的卡用自己的 API 时，别的 API 换不过去，也就不能改 */
export const holdNote = (): string => t('「{name}」正在使用它绑定的 API。回到首页后，可以编辑别的 API。', { name: heldByCard('model') ?? '' });

export const connOf = (raw: Any) => savedConn(raw, ctx().CONNECT_API_MAP);
