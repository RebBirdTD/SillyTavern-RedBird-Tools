/**
 * 预设里内容来自别处的条目（角色描述、用户人设、世界书、聊天记录）：名字前面放图标或头像，
 * 展开后直接看发送的原文，再去来源那里改。预设自己写的提示词没有图标。图标和花费明细用同一套。
 */
import type { ComponentChildren } from 'preact';
import { t } from '../i18n/i18n';
import { PART_ICON, type Part } from '../core/costSplit';
import { ctx, currentCharacter, substitute } from '../st/st';
import { currentPersona, personaName, personaThumb } from '../st/personas';
import { openDrawer, type DrawerKey } from '../shell/drawers';
import { thumbnailUrl } from '../tools/cards/cards';
import { LinkBtn } from '../ui/Btn';
import { SentText } from '../ui/SentText';
import { sentText } from './bridge';
import { withFormat } from '../core/macros';
import type { Prompt } from './model';

const PART: Record<string, Part> = {
  worldInfoBefore: 'wi', worldInfoAfter: 'wi', personaDescription: 'persona', chatHistory: 'chat',
  charDescription: 'character', charPersonality: 'character', scenario: 'character', dialogueExamples: 'character',
};
const EDIT: Partial<Record<Part, [string, DrawerKey]>> = {
  wi: [t('编辑世界书'), 'worldinfo'], persona: [t('编辑人设'), 'persona'], character: [t('编辑角色'), 'characters'],
};

interface Source { part?: Part; icon: string; /** 现在是哪个角色、哪个人设 */ name?: string; img?: string; edit?: { text: string; go: () => void } }

/** 预设自己写的提示词返回 null。群聊里角色有好几个，只放图标 */
export function sourceOf(p: Prompt): Source | null {
  if (!p.marker) return null;
  const part = PART[p.identifier];
  if (!part) return { icon: 'fa-gear' };
  const src: Source = { part, icon: PART_ICON[part] };
  if (part === 'character') {
    const c = ctx().groupId ? null : currentCharacter();
    if (!c) return src;
    src.name = String(c.name ?? '');
    if (c.avatar && c.avatar !== 'none') src.img = thumbnailUrl(c.avatar);
  }
  if (part === 'persona') {
    const id = currentPersona();
    if (id) { src.name = personaName(id); src.img = personaThumb(id); }
  }
  const e = EDIT[part];
  if (e) src.edit = { text: e[0], go: () => openDrawer(e[1]) };
  return src;
}

export function SourceIcon({ s }: { s: Source | null }) {
  if (!s) return null;
  return s.img ? <img class="rbt-ps-src" src={s.img} alt="" loading="lazy" /> : <i class={`rbt-ps-src fa-solid ${s.icon}`} aria-hidden="true" />;
}

/** 设成「聊天中」的，酒馆拼好后并进了聊天记录，单独取不到：用角色卡和人设里的原文。会改变量的宏不替换 */
function inChatText(p: Prompt): string | undefined {
  if (Number(p.injection_position) !== 1) return undefined;
  const c = ctx(), oai = c.chatCompletionSettings, card = c.groupId ? null : currentCharacter();
  const text = ({ charDescription: card?.description, charPersonality: withFormat(oai?.personality_format, 'personality', card?.personality ?? ''), scenario: withFormat(oai?.scenario_format, 'scenario', c.chatMetadata?.scenario || card?.scenario || ''), personaDescription: c.powerUserSettings?.persona_description } as Record<string, string | undefined>)[p.identifier];
  return text && substitute(text);
}

/** 展开后：酒馆最近一次拼好的原文，下面是去改它的链接 */
export function SourceBody({ p, s }: { p: Prompt; s: Source }): ComponentChildren {
  const sent = (sentText(p.identifier) ?? inChatText(p))?.trim();
  return <>
    {sent ? <SentText text={sent} /> : <small class="rbt-muted">{t('暂无发送内容')}</small>}
    {s.edit && <div class="rbt-ps-edit"><LinkBtn onClick={s.edit.go}>{s.edit.text} <i class="fa-solid fa-arrow-up-right-from-square" aria-hidden="true" /></LinkBtn></div>}
  </>;
}
