/**
 * Thin bridge to SillyTavern. Everything that touches ST internals lives here so
 * the rest of the code can stay testable and survive ST updates more easily.
 *
 * Two access paths:
 * - `SillyTavern.getContext()`: the stable public API.
 * - Dynamic imports of ST's own modules (/scripts/*.js). The browser module cache
 *   gives us the same live module instances ST uses (e.g. promptManager, selected_world_info).
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
import type { RxGroup } from '../core/regexGroups';
import { t } from '../i18n/i18n';
import { CARD_MACRO, SIDE_EFFECT_MACRO } from '../core/macros';
import type { CardRecord, ModelChoice, RegexOwner, SourceRecord } from '../core/cards';
import type { WandLayout } from '../core/wand';
import { APP_NAME } from '../core/name';

export type Any = any;

declare global {
  interface Window {
    SillyTavern?: { getContext: () => Any };
    toastr?: Any;
    jQuery?: Any;
  }
}

export function ctx(): Any {
  const st = window.SillyTavern;
  if (!st) throw new Error('SillyTavern context not available');
  return st.getContext();
}

/**
 * 认一段聊天用的键：聊天是谁的（角色卡的头像文件名，群聊是「g:」加群 ID）+ 存档名。
 * 只用存档名认不出复制出来的卡：复制的卡存档名和原卡一样。name 是现在开着的卡或群里的存档名。
 */
export const chatKeyOf = (name: string): string => {
  const c = ctx();
  return `${c.groupId ? `g:${c.groupId}` : String(currentCharacter()?.avatar ?? '')}/${name}`;
};
/** 现在开着的聊天（没开 = ''）。要等一会儿的操作开始时记下，结束时再比一次：不一样就是玩家换了聊天 */
export const chatId = (): string => {
  const name = String(ctx().getCurrentChatId?.() ?? '');
  return name ? chatKeyOf(name) : '';
};

const moduleCache = new Map<string, Promise<Any>>();

/** Import one of ST's modules by its public URL, e.g. '/scripts/openai.js'. Returns null if it fails. */
export async function stModule(url: string): Promise<Any | null> {
  if (!moduleCache.has(url)) {
    moduleCache.set(url, import(/* @vite-ignore */ url).catch((e) => {
      console.warn('[RedBird] failed to import', url, e);
      return null;
    }));
  }
  return moduleCache.get(url)!;
}

/**
 * 打开群聊（`chatId`：这个群的哪段聊天，不给就是它上次那段）。
 * `shown()` = 要开的那段聊天已经显示过了：之后玩家可能又换了别的，不能再换回来。
 * 酒馆的 openGroupChat 只在已经选中这个群时换聊天，不会选中群，所以先用 openGroupById 选中群。
 */
export async function openGroup(groupId: string, chatId?: string, shown: () => boolean = () => false): Promise<void> {
  if (!canSwitchChat()) return;
  const c = ctx();
  if (String(c.groupId ?? '') !== groupId) {
    const gc = await stModule('/scripts/group-chats.js');
    if (typeof gc?.openGroupById !== 'function') throw new Error(t('没找到酒馆打开群聊的功能'));
    await gc.openGroupById(groupId);
  }
  if (shown()) return;
  // 酒馆没换过去（正在存档等）：不能接着换聊天，不然会把这个群的聊天开到别处
  if (String(ctx().groupId ?? '') !== groupId) return;
  const g = ctx().groups?.find((x: Any) => String(x.id) === groupId);
  // 选中群时会先显示它上次的聊天，玩家可能已经在那里发了消息：生成时不能换，不然回复会存进别的聊天
  if (chatId && g && g.chat_id !== chatId && canSwitchChat()) await ctx().openGroupChat(groupId, chatId);
}

export const ST_MODULES = {
  openai: '/scripts/openai.js',
  worldInfo: '/scripts/world-info.js',
  extensions: '/scripts/extensions.js',
  regexEngine: '/scripts/extensions/regex/engine.js',
  powerUser: '/scripts/power-user.js',
  personas: '/scripts/personas.js',
} as const;

/** Preload modules once so later synchronous reads have them. */
export const loaded: { openai?: Any; worldInfo?: Any; extensions?: Any; regexEngine?: Any; personas?: Any; /** 只有 TauriTavern 有 */ listThumbs?: Any } = {};

/**
 * 列表、卡片里用的角色缩略图。TauriTavern 有个「用原图」选项，打开后普通缩略图地址给的是几 MB 的原图，
 * 它自己的列表用另一个地址、一直给缩略图，这里跟着用；别的酒馆就是普通缩略图。
 */
export const listThumb = (file: string): string => (loaded.listThumbs?.getListThumbnailUrl ?? ctx().getThumbnailUrl)('avatar', file);

export async function preloadModules(): Promise<void> {
  const [openai, worldInfo, extensions, regexEngine, personas, listThumbs] = await Promise.all([
    stModule(ST_MODULES.openai),
    stModule(ST_MODULES.worldInfo),
    stModule(ST_MODULES.extensions),
    stModule(ST_MODULES.regexEngine),
    stModule(ST_MODULES.personas),
    (window as Any).__TAURI_RUNNING__ ? stModule('/scripts/tauri/list-thumbnails.js') : null,
  ]);
  Object.assign(loaded, { openai, worldInfo, extensions, regexEngine, personas, listThumbs });
}

export function currentCharacter(): Any | null {
  const c = ctx();
  if (c.groupId) return null;
  const id = c.characterId;
  if (id === undefined || id === null || id === '') return null;
  return c.characters?.[Number(id)] ?? null;
}

/** ST uses the avatar file name without extension as a key for per-character lore (charLore). */
export function charaFileName(avatar: string | undefined): string {
  return (avatar ?? '').replace(/\.[^/.]+$/, '');
}

/** 正在生成回复，或有消息正在编辑（编辑框还没保存）。 */
/**
 * 正在生成回复时，酒馆不让换卡、换群（什么也不做，也不提示）。工具箱换聊天前先问一句，没法换就告诉玩家。
 */
export function canSwitchChat(): boolean {
  const stop = document.getElementById('mes_stop');
  // 刚点发送、「停止」还没出现的一小会儿，也算在生成
  if (!ctx().isGenerating?.() && (!stop || getComputedStyle(stop).display === 'none')) return true;
  toast('info', t('回复还在生成，写完才能换聊天。想马上换，先点停止。'));
  return false;
}

/**
 * TauriTavern 开了「聊天 DOM 虚拟化」：聊天里只留屏幕附近的几楼，滚动时由 TT 换上换下、保持位置。
 * 这时 #chat 里直接放的只能是 TT 管的东西，插件往里放别的，虚拟化就会停（TT 的 docs/API/ChatSurface.md）。
 * 凡是往 #chat 里直接放东西、加载旧楼层、替玩家补滚动位置的功能，都要先看这个。
 */
export const hostManagesChat = (): boolean => (window as Any).__TAURITAVERN__?.api?.chatSurface?.isManagedOwnershipRequired?.() === true;

export function chatBusy(): boolean {
  if (ctx().isGenerating?.()) return true;
  if (document.querySelector('#chat :is(.edit_textarea, .reasoning_edit_textarea)')) return true;
  const stop = document.getElementById('mes_stop');
  return !!stop && getComputedStyle(stop).display !== 'none';
}

let reloadWaiting = false;

/**
 * 显示方式变了（正则、思考过程）：按内存里的聊天，把页面上每条消息的内容就地换一遍。
 * 不把消息拆掉再画：楼数没变，拆掉会丢掉看到的位置和点「显示更多」加载的楼层，TauriTavern 的长聊天优化也不许插件拆。
 * 不从磁盘重新读：酒馆重新读聊天时如果网络断一下，会把存档覆盖成只剩开场白（见 chatGuard.ts），也会取消还没到点的自动保存。
 */
async function redrawChat(): Promise<void> {
  const c = ctx();
  const box = document.getElementById('chat');
  if (!box || typeof c.updateMessageBlock !== 'function') { await c.reloadCurrentChat?.(); return; }
  const rows = [...box.querySelectorAll<HTMLElement>(':scope > .mes[mesid]')];
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 5;
  const top = box.getBoundingClientRect().top;
  const seen = rows.find((el) => el.getBoundingClientRect().bottom > top);
  const from = seen?.getBoundingClientRect().top ?? 0;
  const keepPlace = (late = false): void => {
    if (atEnd) box.scrollTop = box.scrollHeight;
    // TT 虚拟化：楼层变高变矮时它自己会补，马上再补一次就跳走了；等它补完再看差多少
    else if (seen && (late || !hostManagesChat())) box.scrollTop += seen.getBoundingClientRect().top - from;
  };
  let media = false;
  for (const el of rows) {
    const id = Number(el.getAttribute('mesid'));
    const m = c.chat?.[id];
    // 酒馆自己的系统消息（临时聊天的提示、/help 的列表）不走正则和折叠，里面的按钮和搜索框换掉就坏了
    if (!m || (m.is_system && m.name === 'SillyTavern System')) continue;
    if (m.extra?.media?.length || m.extra?.files?.length) media = true;
    c.updateMessageBlock(id, m);
  }
  keepPlace();
  // 有图片时，酒馆最多等 0.2 秒把图片放好，再按旧位置滚一次：等它滚完再对回来
  if (media) setTimeout(() => { if (box.contains(seen ?? null)) keepPlace(true); }, 300);
  // 换内容时，酒馆助手画在消息里的前端（状态栏、小手机这类）也没了。发酒馆自己打开聊天时的「聊天已载入」，它收到后会全部再画一遍。
  // 不发「显示更多消息」：那时它只补没画过的楼层，以为画过的还在，状态栏就空了。
  // 也不逐条发「消息改了」「画好了」：自动翻译、自动总结、自动朗读会当成新内容再做一遍
  if (c.eventTypes?.CHAT_LOADED) await c.eventSource?.emit(c.eventTypes.CHAT_LOADED, { detail: { id: c.characterId, character: c.characters?.[c.characterId] } });
}

/**
 * 重画当前聊天的消息。正在生成或编辑时先不画：重画会把还没存下的回复、没保存的编辑冲掉。
 * 等结束后再画，并告诉玩家一声。
 */
export async function reloadChatSafe(): Promise<void> {
  const c = ctx();
  // 临时聊天没有聊天名，也要能重画
  if (!document.querySelector('#chat > .mes')) return;
  const id = c.getCurrentChatId?.();
  if (!chatBusy()) { await redrawChat(); return; }
  if (reloadWaiting) return;
  reloadWaiting = true;
  toast('info', t('刚才的改动要刷新聊天才能看到。等这条回复生成完或编辑保存后，会自动刷新。'));
  try {
    while (chatBusy()) await new Promise((r) => setTimeout(r, 1000));
    if (ctx().getCurrentChatId?.() === id) await redrawChat();
  } finally {
    reloadWaiting = false;
  }
}

/** 带 {{setvar}}、{{random}} 这类宏的文字不替换（见 core/macros.ts）。 */
export function substitute(text: string): string {
  if (SIDE_EFFECT_MACRO.test(text)) return text;
  try {
    const c = ctx();
    // 酒馆默认会先把整张角色卡和人设都算一遍，卡里有 {{incvar}} 就会多加一次。这段文字用不到卡的内容时，叫它别算。
    // 名字要写上：新版酒馆看到第二个参数是文字，才按这种老写法来
    return CARD_MACRO.test(text) ? c.substituteParams(text) : c.substituteParams(text, String(c.name1 ?? ''), undefined, undefined, undefined, false);
  } catch {
    return text;
  }
}

export async function runSlash(command: string): Promise<void> {
  const c = ctx();
  if (typeof c.executeSlashCommandsWithOptions === 'function') {
    await c.executeSlashCommandsWithOptions(command, { handleParserErrors: true, handleExecutionErrors: true });
  } else {
    await c.executeSlashCommands(command);
  }
}

/** Quote a value for STscript unnamed/named arguments. */
export function slashQuote(v: string): string {
  return `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * 开 / 关一本全局世界书。所有地方都用它，不用酒馆的 /world 命令：那条命令把名字按逗号拆开，名字里有逗号的书会没反应、或者开成别的书。
 * 改的是酒馆自己的多选框，和手动在里面选一样。
 */
export async function setWorldOn(name: string, on: boolean): Promise<void> {
  const sel = document.getElementById('world_info') as HTMLSelectElement | null;
  const i = (loaded.worldInfo?.world_names ?? []).indexOf(name);
  const opt = sel && i >= 0 ? [...sel.options].find((o) => o.value !== '' && Number(o.value) === i) : null;
  if (!sel || !opt || opt.selected === on) return;
  opt.selected = on;
  const $ = window.jQuery;
  if ($) $(sel).trigger('change');
  else sel.dispatchEvent(new Event('change', { bubbles: true }));
}

export { APP_NAME };

export function toast(kind: 'info' | 'success' | 'warning' | 'error', msg: string, title = APP_NAME, opts: Any = {}): void {
  window.toastr?.[kind]?.(msg, t(title), { closeButton: true, ...opts });
}

/** Escape text for HTML. ST's Popup renders its content as HTML, and names come from imported files. */
export function escHtml(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));
}

/** ST's confirm popup with plain-text title and body (escaped). Resolves to whether the user confirmed. */
/** 确认框：标题、一句说明、一行灰色小字；按钮是酒馆自己的「取消」（跟着酒馆的语言）和 ok（比如「确认更新」），确认在右边。 */
export async function confirmBox(title: string, text: string, note: string | null, ok: string): Promise<boolean> {
  const html = `<div class="rbt-confirm"><p>${escHtml(text)}</p>${note ? `<small>${escHtml(note)}</small>` : ''}</div>`;
  return !!(await ctx().Popup?.show?.confirm?.(escHtml(title), html, { okButton: ok, cancelButton: true, leftAlign: true }));
}

/** 按钮写会发生什么（「删除」「更新」），不用酒馆默认的「是 / 否」。 */
export async function confirmText(title: string, text: string, ok: string, cancel = t('取消')): Promise<boolean> {
  return !!(await ctx().Popup?.show?.confirm?.(escHtml(title), escHtml(text), { okButton: ok, cancelButton: cancel }));
}

/** 让玩家填一行字（用酒馆自己的输入框弹窗）。取消返回 null，填的字去掉首尾空格。 */
export async function askText(title: string, value: string, ok: string): Promise<string | null> {
  const r = await ctx().Popup?.show?.input?.(escHtml(title), '', value, { okButton: ok, cancelButton: t('取消') });
  return typeof r === 'string' ? r.trim() : null;
}

/**
 * Whether Tavern Helper (酒馆助手) runs this character's own scripts. TH ≤4.3 keyed the list by
 * character name; TH 4.12 keys it by avatar file name (e.g. "回响之城.png"). Accept both.
 */
export function thCharacterScriptsEnabled(es: Any, char: Any): boolean {
  const list: unknown[] = es?.tavern_helper?.script?.enabled?.characters ?? [];
  return !!char && (list.includes(char.avatar) || list.includes(char.name));
}

const SETTINGS_KEY = 'redbird_tools';

export interface RbtSettings {
  toastOnCardSwitch: boolean;
  /** 三栏外壳（左栏 + 导航条）是否开启。只在宽于 1000px 的屏幕上生效。 */
  shellEnabled: boolean;
  /** 刚装好，还没问过要不要打开三栏界面（见 shell/welcome.ts）。以前装的没有这一项，不问 */
  firstRun?: boolean;
  /** 手机上重排消息（头像到名字旁边、按钮到正文下面）。没设过 = 开。 */
  phoneMesLayout?: boolean;
  /** 已经提醒过「这个美化改了消息排版」的主题名（每个主题只提醒一次） */
  mesLayoutTipThemes?: string[];
  /** 电脑上已经提醒过「推荐用红鸟适配美化」的主题名 */
  lookTipThemes?: string[];
  profiles: Record<string, EnvProfile>;
  /** 进卡前的原值（见 Baseline）。 */
  baseline?: Baseline;
  /** 0.6.52 工具箱另记的全局模型。现在全局模型就是 API 面板里的，升级时换上一次后删掉（migrateGlobalModel）。 */
  globalModel?: ModelChoice;
  /** 角色档案: hand-filled info per card avatar. */
  cards: Record<string, CardRecord>;
  /** 角色档案: which extension / card / preset a global regex script belongs to, by script id. */
  regexOwners: Record<string, RegexOwner>;
  /** 全局正则的分组。预设和角色卡的存在它们自己的文件里（st/regexStore.ts） */
  regexGroups?: RxGroup[];
  /** Import a card's embedded lorebook automatically when its bound world file is missing. */
  autoImportWorld: boolean;
  /** Author + links per preset name. */
  presetInfo: Record<string, SourceRecord>;
  /** 换到绑定了 API 的预设以前用的 API；换到没绑定的预设时换回它。own = 那个预设绑定的 */
  beforePresetApi?: { was: ModelChoice; own: ModelChoice } | null;
  /** 附加请求头，按服务器记：{ 'https://a.com': '…' }。旧版酒馆的连接配置不存它 */
  apiHeaders?: Record<string, string>;
  /** 能走代理的来源，附加请求头各配哪台服务器 */
  apiHeaderAt?: Record<string, string>;
  /** 「不用密钥」那一把的编号 */
  noKeyId?: string;
  /** Author + links per plugin folder name (on top of what its manifest says). */
  pluginInfo: Record<string, SourceRecord>;
  /** Author + links + series per worldbook name. */
  worldSources: Record<string, SourceRecord>;
  /** Author + links + series per ST UI theme (美化) name. */
  themeInfo: Record<string, SourceRecord>;
  /** 人设放在哪个文件夹（series），按头像文件名记 */
  personaInfo: Record<string, SourceRecord>;
  /** When records were deleted, so a merge with an older copy does not bring them back (see core/store). */
  deleted: Partial<Record<string, Record<string, string>>>;
  /** RedBird 美化 (look.css) on/off, and its accent colour id. */
  look: boolean;
  accent?: string;
  /** Which built-in look: dark / light / warm. */
  lookId?: string;
  /** 开红鸟美化时把酒馆的「自定义 CSS」开关关掉了：关红鸟美化、换成别的美化时要打开 */
  cssPaused?: boolean;
  /** 红鸟自带美化里对白（引号里的话）的颜色 id（core/quote.ts）。没有 = 默认的柔橙，none = 不上色。 */
  quoteColor?: string;
  /** 对白发光（红鸟适配美化，深色时才有）。没有 = 关闭 */
  quoteGlow?: 'soft' | 'strong';
  /** 玩家加的聊天字体，和现在用的那款的 id。没有 = 系统默认 */
  fonts?: import('../core/fonts').ChatFont[];
  chatFont?: string;
  /** 电脑上正文多宽（红鸟适配美化）：适中（默认，一行约 44 字）/ 宽（约 60 字）/ 铺满 */
  readWidth?: 'normal' | 'wide' | 'full' | 'custom';
  /** 「自己调」时一行约多少字 */
  readChars?: number;
  /** 有背景图时聊天区盖多暗（红鸟适配美化）：浅一点 / 自动（默认，按图的亮度算）/ 暗一点 / 最暗 */
  /** 0.6.92 以前的「背景图调暗」：没选过 bgMask 的人照它的效果来 */
  bgShade?: 'lighter' | 'auto' | 'darker' | 'darkest';
  /** 背景图遮罩 */
  bgMask?: import('../core/bgMask').BgMask;
  /** Don't warn again before switching to someone else's look. */
  themeWarnOff?: boolean;
  /** 手机上「先显示 20 楼」提醒过了（只提醒一次） */
  fewFloorsTip?: boolean;
  /** 「可能是同一系列」的提示里点了「不是」的：按种类（preset / world / theme）记下那个词，以后不再提。 */
  seriesNoSuggest?: Record<string, string[]>;
  /** 魔法棒、☰、消息「⋯」三个菜单排好的顺序、分组、放进「更多」的和隐藏的（core/wand.ts）。没有 = 没改过，用默认的 */
  wandMenu?: WandLayout;
  chatMenu?: WandLayout;
  mesMenu?: WandLayout;
  /** 上面三个菜单里，哪几个用酒馆原来的。没有 = 都用红鸟的 */
  stMenus?: ('wandMenu' | 'chatMenu' | 'mesMenu')[];
  /** 收起回复开头的思考过程：只改显示和发给 AI 的那份，消息原文和酒馆设置都不动（见 tools/thinkFold.ts）。 */
  thinkFold: boolean;
  /** 输入框空着时点发送、生成时点停止，要点两次（tools/tapTwice.ts）。没设过 = 关 */
  tapTwice?: boolean;
  /** 聊天里显示每条回复的花费（信息流 › 在聊天里显示）。没设过 = 开；没有花费数据时开着也什么都不显示。 */
  showCost?: boolean;
  /** 最新一楼底下的小红鸟那一行（生成进度和写完的结果）。没设过 = 开。 */
  showBird?: boolean;
  /** 打开扩展面板时自动检查扩展有没有新版本。没设过 = 开。 */
  autoCheckPlugins?: boolean;
  /** 置顶的扩展。没设过 = 只有红鸟自己 */
  pinnedPlugins?: string[];
  /** 悬浮球管理（src/orbs）。off：在设置里关掉了；hidden：藏起来的球，每个是从外到里的选择器；inQr：快速回复那排也放一个按钮，没设过 = 放。 */
  orbs?: { off?: boolean; hidden?: string[][]; inQr?: boolean };
  /** 当作思考的标签名；没有就用默认名单（core/think.ts）。 */
  thinkTags?: string[];
  /** Lorebook backups written to data/<user>/user/files before overwriting. */
  /** card = 卡里那份的头像文件名，n = 条目数：备份时记下，列表不用下载整个文件（旧的备份第一次打开时补上） */
  worldBackups: { file: string; world: string; at: string; card?: string; n?: number }[];
  /** 更新角色卡前存的原卡（PNG）。avatar：哪张卡；name：当时的卡名；to：更新成了什么，恢复前存的那份是空的 */
  /** parts：大卡分成几个文件存（`file` 后面加 `.1.bin`、`.2.bin`……），没有就是一个文件 */
  cardBackups: { file: string; avatar: string; name: string; to: string; at: string; parts?: number; size?: number }[];
  /** 每张卡里自带的几样东西，看到完整的卡时记下（见 cards.ts cardFacts）。不进 redbird-tools.json：丢了下次打开卡再记。 */
  cardFacts?: Record<string, CardFacts>;
}

/**
 * 酒馆开了「懒加载角色」（config.yaml 的 lazyLoadCharacters）时，没打开过的卡只有名字等几项，
 * 读不到卡里的正则、脚本和世界书。key = 酒馆算的卡数据大小（data_size，不含正则、脚本、世界书）+ 卡的版本号，
 * 对不上 = 卡换过了。
 */
export interface CardFacts {
  key: string;
  regex: number;
  regexOn: number;
  scripts: number;
  /** 卡里世界书的条目数；卡里没有世界书 = null */
  book: number | null;
  bookName: string;
}

/**
 * 一张卡的「本卡专用」：只存和全局不一样的那几项，没有这一项 = 用全局（酒馆当前的设置）。
 * 在角色档案里改了就存进来（见 tools/env/setup.ts）。
 */
export interface EnvProfile {
  cardName: string;
  updatedAt?: string;
  preset?: { api: string; name: string };
  model?: ModelChoice;
  /** 卡的美化：和这张卡聊天时整个界面换成这套酒馆主题（见 look/cardLook.ts）。 */
  theme?: string;
  /** 全局世界书在这张卡和默认不一样时：停用（false）/ 启用（true），按书名。只给这张卡用的书挂成附加世界书，不记在这里。 */
  worlds?: Record<string, boolean>;
  /** 全局正则在这张卡和默认不一样时：停用 / 启用（按正则 id）。 */
  regex?: Record<string, boolean>;
  /** 格式版本：2 = 0.6.19 起（worlds 只记和默认不一样的）。没有 = 更早的，读到时迁移。 */
  v?: number;
  /** 旧版「记住的配套」（整份清单），读到就转成上面两项（见 setup.ts migrate）。 */
  globalWorlds?: string[];
  globalRegexEnabled?: string[];
  savedAt?: string;
}

/**
 * 进卡前被换掉的那几项原来是什么（before）、换成了什么（after）。离卡时：还是 after 的换回 before；
 * 玩家在酒馆面板里改过的是新的全局，不动。存在设置里，刷新页面后还在。
 * 键：preset / model / w:书名 / r:正则 id。
 */
export interface Baseline {
  avatar: string;
  items: Record<string, { before: unknown; after: unknown }>;
}

export function settings(): RbtSettings {
  const es = ctx().extensionSettings;
  if (!es[SETTINGS_KEY]) es[SETTINGS_KEY] = { firstRun: true };
  const s = es[SETTINGS_KEY];
  s.toastOnCardSwitch ??= true;
  // 新装的人先用酒馆原来的界面 + 工具箱；三栏界面在设置里或 /rbt shell 打开
  s.shellEnabled ??= false;
  s.profiles ??= {};
  s.cards ??= {};
  s.regexOwners ??= {};
  s.autoImportWorld ??= true;
  s.thinkFold ??= true;
  s.worldBackups ??= [];
  s.cardBackups ??= [];
  s.presetInfo ??= {};
  s.pluginInfo ??= {};
  s.worldSources ??= {};
  s.themeInfo ??= {};
  s.personaInfo ??= {};
  s.deleted ??= {};
  // 美化默认开着；已经在用别人的美化（酒馆主题带自定义 CSS）的，默认不开，免得两套打架
  if (s.look === undefined) {
    const pu = ctx().powerUserSettings;
    // 酒馆 1.20 起可以关掉自定义 CSS：关着就不算在用
    const css = pu?.custom_css_enabled === false ? '' : String(pu?.custom_css ?? '');
    s.look = !css.trim() || css.includes('RedBird Dark');
  }
  return s as RbtSettings;
}

let afterSave: (() => void) | null = null;
/** store.ts hooks in here to mirror the toolbox data into its own file. */
export function onSaveSettings(fn: () => void): void {
  afterSave = fn;
}

export function saveSettings(): void {
  ctx().saveSettingsDebounced();
  afterSave?.();
}
