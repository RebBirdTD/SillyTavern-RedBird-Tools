/**
 * 没上传截图时，按一套美化自己的设置画一张聊天小图：聊天底色、两边消息的底色、正文、斜体、对白、头像形状、有没有气泡。
 * 小的（列表、选择框）只画线条；大的（详情页）放一段固定的示例对话，不用玩家的聊天记录。
 * 自定义 CSS 的效果画不出来。
 */
import { solid } from '../core/lookThumb';
import { t } from '../i18n/i18n';
import type { StTheme } from '../look/look';
import { currentPersona, personaThumb } from '../st/personas';
import { currentCharacter } from '../st/st';
import { allCharacters, thumbnailUrl } from '../tools/cards/cards';

/** 半透明的颜色原样留着，一层层叠出来；美化文件写坏了、不是文字的不用 */
const raw = (c: unknown): string | undefined => (typeof c === 'string' && c.trim() ? c.trim() : undefined);

/** 0–3 的选项；写成文字的数字也认，别的当 0 */
const choice = (v: unknown): number => (typeof v === 'number' || typeof v === 'string' ? Number(v) || 0 : 0);

export function ThemeCover({ th, big }: { th?: StTheme; big?: boolean }) {
  const text = solid(th?.main_text_color) || undefined;
  const italic = solid(th?.italics_text_color) || text;
  const quote = solid(th?.quote_text_color) || text;
  const bubble = choice(th?.chat_display) === 1;
  // 酒馆的「文档」样式不显示头像和名字
  const plain = choice(th?.chat_display) === 2;
  const who = big ? currentCharacter() ?? allCharacters()[0] : undefined;
  const me = big ? currentPersona() : '';
  const row = (user: boolean) => (
    <span class="rbt-cover-mes">
      {!plain && (big
        ? <img src={user ? (me ? personaThumb(me) : '/img/user-default.png') : who ? thumbnailUrl(who.avatar) : '/img/ai4.png'} alt=""
          onError={(e) => { const i = e.currentTarget as HTMLImageElement, no = user ? '/img/user-default.png' : '/img/ai4.png'; if (!i.src.endsWith(no)) i.src = no; }} />
        : <i class="rbt-cover-av" style={{ backgroundColor: user ? italic : text }} />)}
      <span class="rbt-cover-text" style={bubble ? { backgroundColor: raw(user ? th?.user_mes_blur_tint_color : th?.bot_mes_blur_tint_color) } : undefined}>
        {!big ? (user
          ? <i style={{ width: '60%', backgroundColor: text }} />
          : <><i style={{ width: '92%', backgroundColor: text }} /><i style={{ width: '64%', backgroundColor: quote }} /></>)
          : (
            <>
              {!plain && <b>{user ? t('我') : who?.name ?? t('角色')}</b>}
              {user ? t('我点点头，把伞收了起来。') : <><em style={{ color: italic }}>{t('他望向窗外。')}</em>{t('窗推开一条缝，风里有桂花的味道。')}<span style={{ color: quote }}>{t('“那就等雨停了再走。”')}</span></>}
            </>
          )}
      </span>
    </span>
  );
  return (
    <span class={`rbt-cover av${choice(th?.avatar_style)} ${big ? 'big' : ''} ${bubble ? 'bubble' : ''}`} style={{ backgroundColor: solid(th?.blur_tint_color) || undefined, color: text }} aria-hidden="true">
      <span class="rbt-cover-chat" style={{ backgroundColor: raw(th?.chat_tint_color) }}>{row(false)}{row(true)}</span>
    </span>
  );
}
