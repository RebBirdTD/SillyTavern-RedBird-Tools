/**
 * 首页搜索能搜到的东西（角色卡以外）。只用页面里已经有的数据，不为搜索多读一次服务器：
 * 所以别的角色卡自带的正则和脚本、世界书条目的正文不在里面（酒馆要一个个去读文件）。
 */
import { t } from '../i18n/i18n';
import type { Findable } from '../core/homeSearch';
import { currentStTheme } from '../look/look';
import { ctx, type Any } from '../st/st';
import { currentPersona, personaIds, personaName, personaThumb, personaTitle } from '../st/personas';
import { currentApi, storedPreset } from '../st/regexStore';
import { currentPresetName, presetNames, thumbnailUrl, worldNames } from '../tools/cards/cards';
import { bookOwners, trueGlobalWorlds } from '../tools/env/setup';
import { currentGroups, presetGroup, presetsWithScripts, thInstalled, type ThGroup } from '../tools/scripts/th';
import { extensionItems } from '../ext/blocks';
import { ownPanel, showExtension } from '../ext/state';
import { isOn, scriptsOf } from '../ext/regex';
import { editRegex, openExtensionBox } from '../ui/pages/GlobalPage';
import { GLOBAL_TAB_LABELS, openDetail, openGlobal, type Detail, type GlobalTab } from '../ui/views';
import { openDrawer } from './drawers';
import { openRecentChat, recentChats, shortSaveName, shortTime } from './recent';

export type FindKind = 'chats' | 'worlds' | 'presets' | 'regex' | 'scripts' | 'personas' | 'looks' | 'plugins';
export const FIND_KINDS: FindKind[] = ['chats', 'worlds', 'presets', 'regex', 'scripts', 'personas', 'looks', 'plugins'];
export const FIND_LABELS: Record<FindKind, string> = { chats: t('存档@@标签'), ...GLOBAL_TAB_LABELS };

export interface Found extends Findable {
  key: string;
  /** 名字后面的灰字：存档名 */
  save?: string;
  /** 第二行 */
  sub?: string;
  /** 第二行说的是某张卡：前面放它的头像 */
  subImg?: string;
  img?: string;
  global?: boolean;
  /** 行尾的小字（存档的时间） */
  end?: string;
  open: () => void;
}

/** 在全局工具箱里打开一样东西，「‹」回到那一类的列表 */
const detail = (tab: GlobalTab, d: Detail, focus?: string) => () => { openGlobal(tab); openDetail(d, GLOBAL_TAB_LABELS[tab], focus); };
const join = (...xs: (string | false | undefined)[]): string => xs.filter(Boolean).join(' · ');
/** 读某一类时出错（别的扩展改过酒馆的数据），只少这一类，不影响搜别的 */
const safe = <T>(f: () => T[]): T[] => { try { return f(); } catch (e) { console.warn('[RedBird] home search', e); return []; } };

function chats(): Found[] {
  return recentChats.value.map((r) => {
    const save = shortSaveName(r.chatId, r.name);
    return { key: r.key, name: r.name, save, also: [r.chatId, save, r.preview], img: r.thumb, sub: join(r.messages > 0 && t('{n} 楼', { n: r.messages }), r.preview), end: shortTime(r.time), open: () => { void openRecentChat(r); } };
  });
}

function worlds(): Found[] {
  const on = new Set(trueGlobalWorlds());
  const owners = bookOwners('');
  const faces = new Map<string, string>((ctx().characters ?? []).map((c: Any) => [String(c.name), String(c.avatar)]));
  return worldNames().map((name) => {
    const who = owners.get(name);
    const face = who && faces.get(who);
    return { key: name, name, global: on.has(name), sub: who && t('绑定：{name}', { name: who }), subImg: face ? thumbnailUrl(face) : undefined, open: detail('worlds', { kind: 'world', name }) };
  });
}

function presets(): Found[] {
  const now = currentPresetName();
  return presetNames().map((name) => ({ key: name, name, now: name === now, open: detail('presets', { kind: 'preset', name }) }));
}

const inPreset = (name: string): string => t('在预设「{name}」里', { name });
const inCard = (name: string): string => t('当前角色卡「{name}」', { name });
const card = (): { name: string; avatar: string } => { const c = ctx(); const ch = c.groupId ? null : c.characters?.[c.characterId]; return { name: String(ch?.name ?? ''), avatar: String(ch?.avatar ?? '') }; };

function regexes(): Found[] {
  const now = currentPresetName();
  const who = card();
  const row = (s: Any, key: string, sub: string, on: boolean, open: () => void, subImg?: string): Found => ({ key: `${key}:${s.id}`, name: String(s.scriptName || t('（没有名字）')), sub: join(sub, !on && t('已停用')), subImg, open });
  const mine = (['global', 'preset', 'card'] as const).flatMap((scope) => scriptsOf(scope).map((s) => row(s, scope, scope === 'global' ? t('全局') : scope === 'preset' ? inPreset(now) : inCard(who.name), isOn(scope, s), () => editRegex(scope, String(s.id)), scope === 'card' ? thumbnailUrl(who.avatar) : undefined)));
  const api = currentApi();
  const others = presetNames().filter((n) => n !== now).flatMap((name) => {
    const list = storedPreset(api, name)?.extensions?.regex_scripts;
    return (Array.isArray(list) ? list.filter((s) => s && typeof s === 'object') : []).map((s: Any, i: number) => ({ ...row(s, `p:${name}`, inPreset(name), !s.disabled, detail('presets', { kind: 'preset', name }, 'tab:regex')), key: `p:${name}:${i}` }));
  });
  return [...mine, ...others];
}

function scripts(): Found[] {
  if (!thInstalled()) return [];
  const now = currentGroups();
  const nowPreset = now.find((g) => g.kind === 'preset')?.key;
  const groups: ThGroup[] = [...now, ...presetsWithScripts().filter((p) => p.name !== nowPreset).map((p) => presetGroup(p.name))];
  return groups.flatMap((g) => g.nodes.flatMap((n) => (n.type === 'folder' ? n.scripts.map((s) => ({ s, on: n.enabled && s.enabled })) : [{ s: n, on: n.enabled }])).map(({ s, on }, i): Found => ({
    key: `${g.kind}:${g.key}:${i}`, name: s.name,
    sub: join(g.kind === 'global' ? t('全局') : g.kind === 'preset' ? inPreset(g.label) : inCard(g.label), !on && t('已停用')),
    subImg: g.kind === 'character' ? thumbnailUrl(g.key) : undefined,
    open: g.kind === 'global' ? () => openGlobal('scripts') : g.kind === 'preset' ? detail('presets', { kind: 'preset', name: g.key }, 'tab:scripts') : detail('cards', { kind: 'card', avatar: g.key }, t('脚本')),
  })));
}

function personas(): Found[] {
  const now = currentPersona();
  return personaIds().map((id) => ({ key: id, name: personaName(id), sub: personaTitle(id), also: [personaTitle(id)], now: id === now, img: personaThumb(id), open: detail('personas', { kind: 'persona', id }) }));
}

/** 名字从酒馆的下拉框里读：完整的美化内容（画封面用）等搜到了再去读 */
function looks(): Found[] {
  const now = currentStTheme();
  return [...document.querySelectorAll<HTMLOptionElement>('#themes option')].map((o) => o.value).filter(Boolean).map((name) => ({ key: name, name, now: name === now, open: detail('looks', { kind: 'theme', name }) }));
}

function plugins(): Found[] {
  return extensionItems().map((x) => ({
    key: x.key, name: x.name, also: [x.id, x.key.startsWith('block:') ? '' : x.key], sub: join(!x.own && x.id === '' && !x.key.startsWith('block:') && t('酒馆自带'), !x.enabled && t('已停用')),
    open: () => { const id = x.blocks[0]?.id; if (ownPanel()) showExtension(x.key); else if (id) openExtensionBox(`#${CSS.escape(id)}`); else openDrawer('extensions'); },
  }));
}

export const findIndex = (): Record<FindKind, Found[]> => ({
  chats: safe(chats), worlds: safe(worlds), presets: safe(presets), regex: safe(regexes), scripts: safe(scripts), personas: safe(personas), looks: safe(looks), plugins: safe(plugins),
});
