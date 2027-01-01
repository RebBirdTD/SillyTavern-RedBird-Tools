/** 给角色卡、预设选 API 和模型时的选项（角色档案、角色列表、预设详情共用） */
import type { ModelChoice } from '../core/cards';
import { stModelList } from '../tools/model';
import type { Opt } from '../ui/pages/setupParts';
import { liveId } from './bridge';

/** 这个 API 的模型。「自定义」的列表来自现在连着的地址，不是它就没有列表，只能手动填 */
export const modelOpts = (value: ModelChoice, pick: (m: ModelChoice) => void): Opt[] => (value.source !== 'custom' || !value.profile || value.profile === liveId() ? stModelList(value.source) : [])
  .map((o) => ({ key: o.id, title: o.label, selected: value.model === o.id, onPick: () => pick({ ...value, model: o.id }) }));
