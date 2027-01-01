/** 给角色卡、预设选 API 和模型时的选项（角色档案、角色列表、预设详情共用） */
import type { ModelChoice } from '../core/cards';
import { t } from '../i18n/i18n';
import { stModelList } from '../tools/model';
import type { Opt } from '../ui/pages/setupParts';
import { choiceOf } from './actions';
import { liveId, profiles } from './bridge';

/** 存着的 API。选了以后模型先用它的默认模型。没存过模型的不列（不知道该换成哪个模型） */
export const apiOpts = (value: ModelChoice | null | undefined, pick: (m: ModelChoice) => void): Opt[] => profiles().filter((p) => p.conn.source && p.conn.model).map((p) => ({
  key: p.id, title: p.name, sub: p.gone ? t('密钥已删除') : [p.where, p.conn.model].filter(Boolean).join(' · '), selected: value?.profile === p.id, onPick: () => { if (value?.profile !== p.id) pick(choiceOf(p)); },
}));
/** 这个 API 的模型。「自定义」的列表来自现在连着的地址，不是它就没有列表，只能手动填 */
export const modelOpts = (value: ModelChoice, pick: (m: ModelChoice) => void): Opt[] => (value.source !== 'custom' || !value.profile || value.profile === liveId() ? stModelList(value.source) : [])
  .map((o) => ({ key: o.id, title: o.label, selected: value.model === o.id, onPick: () => pick({ ...value, model: o.id }) }));
