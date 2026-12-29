/**
 * 预设里内容来自别处的条目（角色描述、用户人设、世界书、聊天记录）：名字前面放图标或头像，
 * 展开后直接看发送的原文，再去来源那里改。预设自己写的提示词没有图标。图标和花费明细用同一套。
 */
import type { ComponentChildren } from 'preact';
import { t } from '../i18n/i18n';
import { PART_ICON, type Part } from '../core/costSplit';
import { confirmBox, ctx, currentCharacter, substitute } from '../st/st';
import { currentPersona, personaName, personaThumb } from '../st/personas';
import { drawerByKey, openDrawer, type DrawerKey } from '../shell/drawers';
import { thumbnailUrl } from '../tools/cards/cards';
import { Btn } from '../ui/Btn';
import { Empty } from '../ui/common';
import { copySent, useTextTap } from '../ui/SentText';
import { sentText } from './bridge';
import { withFormat } from '../core/macros';
import { nameOf } from './names';
import type { Prompt } from './model';

const PART: Record<string, Part> = {
  worldInfoBefore: 'wi', worldInfoAfter: 'wi', personaDescription: 'persona', chatHistory: 'chat',
  charDescription: 'character', charPersonality: 'character', scenario: 'character', dialogueExamples: 'character',
};
const EDIT: Partial<Record<Part, [string, DrawerKey]>> = {
  wi: [t('编辑世界书'), 'worldinfo'], persona: [t('编辑人设'), 'persona'], character: [t('编辑角色'), 'characters'],
};
const KIND: Partial<Record<Part, string>> = { wi: t('世界书'), persona: t('人设'), character: t('角色卡'), chat: t('聊天记录') };

interface Source { part?: Part; icon: string; /** 现在是哪个角色、哪个人设 */ name?: string; img?: string; edit?: { text: string; /** 那个面板的名字 */ panel: string; go: () => void } }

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
  if (e) src.edit = { text: e[0], panel: drawerByKey[e[1]].label, go: () => openDrawer(e[1]) };
  return src;
}

export function SourceIcon({ s }: { s: Source | null }) {
  if (!s) return null;
  return s.img ? <img class="rbt-ps-src" src={s.img} alt="" loading="lazy" /> : <i class={`rbt-ps-src fa-solid ${s.icon}`} aria-hidden="true" />;
}

/** 角色卡或人设里这一项就是空的。群聊里有好几张卡，说不准 */
function sourceBlank(p: Prompt): boolean {
  const c = ctx(), card = c.groupId ? null : currentCharacter();
  if (p.identifier === 'personaDescription') return !String(c.powerUserSettings?.persona_description ?? '').trim();
  if (!card) return false;
  const text = ({ charDescription: card.description, charPersonality: card.personality, scenario: c.chatMetadata?.scenario || card.scenario, dialogueExamples: c.chatMetadata?.mes_example || card.mes_example } as Record<string, string | undefined>);
  return p.identifier in text && !String(text[p.identifier] ?? '').trim();
}

/** 设成「聊天中」的，酒馆拼好后并进了聊天记录，单独取不到：用角色卡和人设里的原文。会改变量的宏不替换 */
function inChatText(p: Prompt): string | undefined {
  if (Number(p.injection_position) !== 1) return undefined;
  const c = ctx(), oai = c.chatCompletionSettings, card = c.groupId ? null : currentCharacter();
  const text = ({ charDescription: card?.description, charPersonality: withFormat(oai?.personality_format, 'personality', card?.personality ?? ''), scenario: withFormat(oai?.scenario_format, 'scenario', c.chatMetadata?.scenario || card?.scenario || ''), personaDescription: c.powerUserSettings?.persona_description } as Record<string, string | undefined>)[p.identifier];
  return text && substitute(text);
}

/**
 * 展开后：一张引用卡片，标题栏写内容来自哪里，下面是酒馆最近一次拼好的原文。
 * 在预设里不能改，所以不能像输入框：输入框比周围深，这里是浅底板加标题栏。点原文就问要不要去来源那里改。
 */
export function SourceBody({ p, s, off }: { p: Prompt; s: Source; /** 这一条或它的分组关着 */ off?: boolean }): ComponentChildren {
  const sent = (sentText(p.identifier) ?? inChatText(p))?.trim();
  const kind = (s.part && KIND[s.part]) ?? t('未识别来源');
  const ask = async () => {
    if (!s.edit) return;
    const { text, go, panel } = s.edit;
    const from = s.name ? t('{kind}「{name}」', { kind, name: s.name }) : kind;
    if (await confirmBox(t('去「{panel}」面板编辑？', { panel }), t('这段内容来自{from}，在「{panel}」面板里修改。', { from, panel }), null, text)) go();
  };
  const tap = useTextTap(() => void ask());
  return (
    <div class="rbt-quote">
      <div class="rbt-quote-head">
        <SourceIcon s={s} />
        <b>{s.name || kind}</b>
        <small>{s.name && kind}</small>
        {sent && <Btn small kind="soft" onClick={() => void copySent(sent)}><i class="fa-regular fa-copy" aria-hidden="true" /> {t('复制@@文字')}</Btn>}
        {s.edit && <Btn small kind="soft" onClick={s.edit.go}>{s.edit.text} <i class="fa-solid fa-chevron-right" aria-hidden="true" /></Btn>}
      </div>
      {sent
        ? <div class={`rbt-quote-text ${s.edit ? 'link' : ''}`} {...(s.edit ? tap : {})}>{sent}</div>
        : <Empty>{sourceBlank(p)
          ? <>{t('未填写「{name}」', { name: nameOf(p) })}<small>{t('在{kind}里填写后才会发送。', { kind })}</small></>
          : <>{t('暂无发送内容')}<small>{off ? t('开启后才会发送。') : s.part === 'wi' ? t('发送时有条目触发，就会显示在这里。') : t('发送后在这里显示原文。')}</small></>}</Empty>}
    </div>
  );
}
