/**
 * 聊天里的状态栏（像 Mac 菜单栏右上角）：现在用的预设、模型、世界书、人设，一眼看到。
 * 每一项只露一点点字——够看出「不是空的」「是不是那个」就行，完整的在鼠标悬停的提示里。
 * 和这张卡专用的（或它专用预设的预设专用模型）不一样时，前面亮一个琥珀色小点；点一下打开酒馆对应的面板。
 */
import { t } from '../i18n/i18n';
import { ctx, currentCharacter, loaded, settings } from '../st/st';
import { currentPresetName, cardInfo } from '../tools/cards/cards';
import { currentBookScopes } from '../tools/flow/capture';
import { activeConnection, currentModel, modelLabel, modelsApply, sameModel } from '../tools/model';
import { concrete, presetModel } from '../tools/env/setup';
import { sourcesTick } from '../tools/sources';
import { working } from '../st/busy';
import { openDrawer, openDrawers, type DrawerKey } from './drawers';
import { planForView, statusTick } from './EnvStatus';
import { apiOnline, chatTick, connectingApi, personaTick } from './Shell';
import { personaThumb } from '../st/personas';
import { openView } from '../ui/views';
import { pickPersona } from '../ui/pages/setupParts';

interface ItemProps {
  kind: string;
  icon?: string;
  img?: string;
  text: string;
  title: string;
  warn?: string;
  badge?: string;
  drawer: DrawerKey;
  /** 正在换：图标换成转圈 */
  busy?: boolean;
  /** 点了不开酒馆面板、做别的（人设：打开聊天工具箱里的人设选择框） */
  onOpen?: () => void;
}

function Item({ kind, icon, img, text, title, warn, badge, drawer, busy, onOpen }: ItemProps) {
  const active = openDrawers.value.includes(drawer);
  return (
    <button
      type="button"
      class={`rbt-stat rbt-stat-${kind} ${warn ? 'warn' : ''} ${active ? 'active' : ''}`}
      title={warn ? `${title}\n${warn}` : title}
      aria-busy={busy || undefined}
      onClick={onOpen ?? (() => openDrawer(drawer))}
    >
      {busy ? <span class="rbt-spin rbt-stat-spin" role="status" aria-label={t('正在换')} />
        : img ? <img class="rbt-stat-img" src={img} alt="" /> : <i class={`fa-solid ${icon} fa-fw`} />}
      <span class="rbt-stat-text">{text}</span>
      {badge && <i class={`fa-solid ${badge} rbt-stat-badge`} />}
      {warn && <span class="rbt-stat-dot" />}
    </button>
  );
}

const PERSONA_SOURCE: Record<string, { icon: string; label: string }> = {
  chat: { icon: 'fa-lock', label: t('锁定在这个聊天') },
  character: { icon: 'fa-link', label: t('绑定了这张卡') },
  group: { icon: 'fa-link', label: t('绑定了这个群聊') },
  default: { icon: 'fa-star', label: t('默认人设') },
};

/**
 * 顶栏（电脑上的状态栏、手机上的人设头像）点人设：点开是为了换人设或者改人设，
 * 所以打开聊天工具箱「角色档案」，展开「用户人设」的选择框：点一个就换，最下面「编辑人设 ↗」打开人设页。
 */
export function openPersonaPicker(): void {
  pickPersona.value = true;
  openView('card');
}

/** The persona in use and why it was picked (same order ST uses: chat lock > card/group > default). */
export function personaStatus(): { name: string; avatar: string; source: string } {
  const c = ctx();
  const avatar = String(loaded.personas?.user_avatar ?? '');
  const pu = c.powerUserSettings ?? {};
  const name = String(c.name1 ?? pu.personas?.[avatar] ?? '');
  let source = '';
  if (avatar && c.chatMetadata?.persona === avatar) source = 'chat';
  else {
    const char = currentCharacter();
    const target = c.groupId ? { type: 'group', id: c.groupId } : char ? { type: 'character', id: char.avatar } : null;
    const conns: { type: string; id: string }[] = pu.persona_descriptions?.[avatar]?.connections ?? [];
    if (target && conns.some((x) => x.type === target.type && x.id === target.id)) source = target.type;
    else if (avatar && pu.default_persona === avatar) source = 'default';
  }
  return { name, avatar, source };
}

export function StatusBar() {
  void chatTick.value;
  void personaTick.value;
  void statusTick.value;
  void sourcesTick.value;
  void openDrawers.value; // a change made in ST's panel shows up when the panel closes
  const c = ctx();
  const char = currentCharacter();
  if (!char && !c.groupId) return null;
  const info = char ? cardInfo(char) : null;
  const s = settings();

  // 预设
  const preset = currentPresetName();
  const recPreset = info?.preset?.name;
  const presetWarn = recPreset && recPreset !== preset ? t('这张卡绑定了「{name}」', { name: recPreset }) : undefined;

  // 模型
  const model = modelsApply() ? currentModel() : null;
  const cardModel = char ? s.profiles[char.avatar]?.model : undefined;
  const bound = cardModel ?? (char && recPreset ? presetModel(recPreset) ?? undefined : undefined);
  const wantModel = bound && concrete(bound);
  const conn = activeConnection();
  // 正在连 API：模型那一项转圈、写正在连什么；这时不算「没连上」，预设那一项也不转（预设已经换好了）
  const api = connectingApi();
  const modelWarn = api ? undefined : !apiOnline.value ? t('API 没连上') : wantModel && !sameModel(wantModel, model) ? (cardModel ? t('这张卡绑定了 {model}', { model: modelLabel(wantModel) }) : t('预设绑定 {model}', { model: modelLabel(wantModel) })) : undefined;
  const shortModel = conn.model ? conn.model.split('/').pop()! : t('没选模型');

  // 世界书
  const w = worldStatus();

  // 人设
  const p = personaStatus();
  const src = PERSONA_SOURCE[p.source];

  return (
    <div class="rbt-statusbar" aria-label={t('当前的预设、模型、世界书和人设')}>
      <Item kind="preset" drawer="preset" icon="fa-sliders" text={preset || t('无')} title={t('预设：{name}', { name: preset || t('（没有）') })} warn={presetWarn} busy={working.value.has('preset') && !api} />
      <Item kind="model" drawer="api" icon="fa-plug" text={api ? t('正在连接 {api}', { api }) : shortModel} title={t('API：{api}\n模型：{model}', { api: conn.api, model: conn.model || t('（没选）') })} warn={modelWarn} busy={working.value.has('model') || !!api} />
      <Item kind="world" drawer="worldinfo" icon="fa-book-atlas" text={w.count ? String(w.count) : t('无')} title={w.title} warn={w.warn} />
      {p.avatar && (
        <Item
          kind="persona" drawer="persona"
          onOpen={openPersonaPicker}
          img={personaThumb(p.avatar)}
          text={p.name || t('人设')}
          badge={src?.icon}
          title={`${t('人设：{name}', { name: p.name })}\n${src ? src.label : t('手动选的，没有绑定')}`}
        />
      )}
    </div>
  );
}

/** How many books are loaded, which, and whether a stray one is on. */
export function worldStatus(): { count: number; title: string; warn?: string } {
  void chatTick.value;
  void statusTick.value;
  const char = currentCharacter();
  const scopes = currentBookScopes();
  const books = [...new Set([...scopes.character, ...scopes.chat, ...scopes.persona, ...scopes.global])];
  const stray = char ? planForView(char).worldsOff : [];
  const worldWarn = stray.length ? t('全局开着别的卡的世界书：{list}', { list: stray.join(t('、')) }) : undefined;
  const worldTitle = books.length
    ? [t('这张卡'), t('这个聊天'), t('用户人设'), t('全局')].map((label, i) => {
      const list = [...[scopes.character, scopes.chat, scopes.persona, scopes.global][i]];
      return list.length ? t('{label}：{list}', { label, list: list.join(t('、')) }) : '';
    }).filter(Boolean).join('\n')
    : t('现在没有加载世界书');

  return { count: books.length, title: `${t('世界书（{n} 本）', { n: books.length })}\n${worldTitle}`, warn: worldWarn };
}
