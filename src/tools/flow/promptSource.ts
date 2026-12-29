/**
 * 插进提示词的一段是谁插的。酒馆只记插入时用的名字：酒馆自带的几个名字是固定的；
 * 别的到开着的扩展和脚本的代码里找，只有一家提到才算，认不出就是未识别来源，不猜。
 */
import { ownerOfNames } from '../buttonSource';
import { t } from '../../i18n/i18n';

export type PromptSource =
  | { kind: 'st'; name: string; icon: string; box: string }
  | { kind: 'ext'; name: string; ext: string }
  | { kind: 'script'; name: string }
  | { kind: 'none'; name: string };

const note = { kind: 'st', name: t('作者注释'), icon: 'fa-note-sticky', box: '#option_toggle_AN' } as const;
const memory = { kind: 'st', name: t('总结@@酒馆自带'), icon: 'fa-align-left', box: '#summarize_container' } as const;
const vectors = { kind: 'st', name: t('向量存储'), icon: 'fa-magnifying-glass', box: '#vectors_container' } as const;
const ST: Record<string, PromptSource> = {
  '2_floating_prompt': note, authorsNote: note, '1_memory': memory, summary: memory,
  '3_vectors': vectors, '4_vectors_data_bank': vectors, vectorsMemory: vectors, vectorsDataBank: vectors,
};
/** /inject 命令插的，前面是酒馆加的 */
const INJECT = 'script_inject_';

export async function promptSource(key: string): Promise<PromptSource> {
  if (Object.hasOwn(ST, key)) return ST[key];
  const name = key.startsWith(INJECT) ? key.slice(INJECT.length) : key;
  // 「status」这种普通的词谁的代码里都可能有，要写着「id=status」才算
  const look = name !== key && /^[a-z]+$/i.test(name) ? `id=${name}` : name;
  const who = await ownerOfNames([look]).catch(() => null);
  if (!who) return { kind: 'none', name };
  return who.ext ? { kind: 'ext', name: who.name, ext: who.ext } : { kind: 'script', name: who.name };
}

/** 同一家插的几段合成一行 */
export const sourceId = (s: PromptSource): string => `${s.kind}:${s.kind === 'ext' ? s.ext : s.name}`;
