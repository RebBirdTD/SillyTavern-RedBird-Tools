import { t } from '../i18n/i18n';
import type { Prompt } from './model';

/** 酒馆自带的几条，酒馆里显示的是英文名：没改过名字的写中文 */
export const BUILTIN: Record<string, [string, string]> = {
  main: ['Main Prompt', t('主提示词')], nsfw: ['Auxiliary Prompt', t('辅助提示词')], jailbreak: ['Post-History Instructions', t('历史后指令')], enhanceDefinitions: ['Enhance Definitions', t('增强定义')],
  worldInfoBefore: ['World Info (before)', t('世界书（角色之前）')], worldInfoAfter: ['World Info (after)', t('世界书（角色之后）')], personaDescription: ['Persona Description', t('用户人设')],
  charDescription: ['Char Description', t('角色描述')], charPersonality: ['Char Personality', t('角色性格')], scenario: ['Scenario', t('场景')], dialogueExamples: ['Chat Examples', t('对话示例')], chatHistory: ['Chat History', t('聊天记录')],
};
export const nameOf = (p: Pick<Prompt, 'identifier' | 'name'>): string => { const b = BUILTIN[p.identifier]; return b && (!p.name || p.name === b[0]) ? b[1] : p.name?.trim() || t('（没有名字）'); };
