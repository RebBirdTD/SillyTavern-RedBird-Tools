/**
 * 换掉正在用的预设之前：提示词、参数改了还没保存时先问一句。
 * 玩家自己点的「换预设」（全局预设、角色卡专用预设）都从这里走；进卡时自动换的不问。
 */
import { confirmText, currentCharacter } from '../st/st';
import { t } from '../i18n/i18n';
import { currentPresetName } from '../tools/cards/cards';
import { globalValue, heldByCard, setCardItem, setGlobal } from '../tools/env/setup';
import { ready, unsaved } from './bridge';

/** 换到 to 之前问；不用问、或者选了「不保存，直接换」是 true */
export async function mayLeave(to: string): Promise<boolean> {
  const name = currentPresetName();
  return to === name || !ready() || !unsaved() || confirmText(t('换到「{name}」？', { name: to }), t('「{name}」的改动还没保存，换了就没了。', { name }), t('不保存，直接换'));
}

/** 换全局预设。正在聊的卡用着自己的预设时，现在用的不会变，不用问 */
export async function setGlobalPreset(name: string): Promise<boolean> {
  if (heldByCard('preset') === null && !(await mayLeave(name))) return false;
  await setGlobal('preset', name);
  return true;
}

/** 清除一张卡的全部专用设置之前：正在聊的卡会换回全局预设 */
export const mayRevertCard = async (avatar: string): Promise<boolean> =>
  String(currentCharacter()?.avatar ?? '') !== avatar || heldByCard('preset') === null || mayLeave(String(globalValue('preset') ?? ''));

/** 设、取消（null）一张卡的专用预设。是正在聊的卡时会马上换 */
export async function setCardPreset(avatar: string, cardName: string, name: string | null): Promise<boolean> {
  if (String(currentCharacter()?.avatar ?? '') === avatar && !(await mayLeave(name ?? String(globalValue('preset') ?? '')))) return false;
  await setCardItem(avatar, cardName, 'preset', name);
  return true;
}
