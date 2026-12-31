/**
 * 人设：建、改、复制、删、换头像。数据全在酒馆自己的地方，建出来的人设和在酒馆人设面板里建的一样：
 * - 名字：power_user.personas[头像文件名]
 * - 描述等：power_user.persona_descriptions[头像文件名]（正在用的那个人设，酒馆另外把描述抄在 power_user.persona_description）
 * - 头像：User Avatars/ 下的图片，文件名就是人设的 id
 */
import { t, uiLang } from '../i18n/i18n';
import { APP_NAME, chatId, confirmText, ctx, currentCharacter, loaded, stModule, toast, type Any } from './st';
import type { SourceRecord } from '../core/cards';
import { restoreSource, setSeries, sourceFor, takeSource } from '../tools/sources';

const pu = (): Any => ctx().powerUserSettings ?? {};
export const currentPersona = (): string => String(loaded.personas?.user_avatar ?? '');
export const personaName = (id: string): string => String(pu().personas?.[id] || id);
/** 用户设定名称（酒馆人设的 title，选填，只用来区分同名人设）。 */
export const personaTitle = (id: string): string => String(pu().persona_descriptions?.[id]?.title ?? '').trim();
/** 只能写一行的地方：「名字 · 用户设定名称」 */
export const personaLabel = (id: string): string => [personaName(id), personaTitle(id)].filter(Boolean).join(' · ');
export const personaIds = (): string[] => Object.keys(pu().personas ?? {}).sort((a, b) => personaName(a).localeCompare(personaName(b), 'zh'));
export function personaDesc(id: string): string {
  const d = pu().persona_descriptions?.[id];
  if (d) return String(d.description ?? '');
  return id === currentPersona() ? String(pu().persona_description ?? '') : '';
}

/** 换过头像的人设：图片地址后面加上时间，不然浏览器还显示缓存里的旧图。 */
const stamp: Record<string, number> = {};
const stamped = (id: string, url: string): string => (stamp[id] ? `${url}${url.includes('?') ? '&' : '?'}t=${stamp[id]}` : url);
/** 图又换了一次：工具箱加过时间的地址也要跟着变。返回新的时间，没加过是 0。 */
export function restampPersona(id: string): number {
  if (stamp[id]) stamp[id] = Math.max(Date.now(), stamp[id] + 1);
  return stamp[id] ?? 0;
}
export const personaThumb = (id: string): string => stamped(id, ctx().getThumbnailUrl?.('persona', id) ?? `User Avatars/${id}`);
/** 原图：详情页的大图用，缩略图放大了会糊。 */
/**
 * 打开这个存档时会用的人设，顺序和酒馆进聊天时一样：存档锁定的 > 角色卡或群组绑定的（绑了几个用第一个）> 默认人设 > 当前选着的。
 * key = 角色卡头像文件名或群组 id；locked = 存档里记的锁定人设。人设已被删掉的那一档跳过。
 */
export function personaForChat(key: string, locked: string): string {
  const all = pu().personas ?? {};
  if (locked && locked in all) return locked;
  const linked = Object.entries(pu().persona_descriptions ?? {}).find(([id, d]: [string, Any]) => id in all && d?.connections?.some((x: Any) => String(x?.id) === key));
  if (linked) return linked[0];
  const def = String(pu().default_persona ?? '');
  if (def && def in all) return def;
  return currentPersona();
}
export const personaImage = (id: string): string => stamped(id, `User Avatars/${id}`);

/** 专用这个人设的卡（酒馆的「连接」里绑了的角色卡）。 */
export function personaCards(id: string): { avatar: string; name: string }[] {
  const conns = (pu().persona_descriptions?.[id]?.connections ?? []) as { type: string; id: string }[];
  const chars = (ctx().characters ?? []) as Any[];
  return conns.filter((x) => x.type === 'character').map((x) => chars.find((c) => c.avatar === x.id)).filter(Boolean).map((c) => ({ avatar: c.avatar, name: c.name }));
}

/** 专用这个人设的群组（酒馆的「连接」里绑了的群组）。 */
export function personaGroups(id: string): { id: string; name: string }[] {
  const conns = (pu().persona_descriptions?.[id]?.connections ?? []) as { type: string; id: string }[];
  const groups = (ctx().groups ?? []) as Any[];
  return conns.filter((x) => x.type === 'group').map((x) => groups.find((g) => String(g.id) === String(x.id))).filter(Boolean).map((g) => ({ id: String(g.id), name: String(g.name ?? '') }));
}

/** 人设还没有 persona_descriptions 这一条（只填过名字和头像）时建一条：正在用的抄酒馆现在的描述，别的留空。 */
export function ensureDescriptor(id: string): Any | null {
  const p = pu();
  if (id === currentPersona()) loaded.personas?.getOrCreatePersonaDescriptor?.();
  const all = p.persona_descriptions ?? (p.persona_descriptions = {});
  if (!all[id] && p.personas?.[id] !== undefined) {
    // 不是正在用的：放在哪用酒馆的默认值，别抄正在用的那个人设的
    const o = id === currentPersona() ? p : {};
    all[id] = { description: '', position: o.persona_description_position ?? 0, depth: o.persona_description_depth ?? 2, role: o.persona_description_role ?? 0, lorebook: '', connections: [], title: '' };
  }
  return all[id] ?? null;
}

const emit = (key: string, data: unknown) => { const ev = ctx().eventTypes?.[key]; if (ev) void ctx().eventSource?.emit(ev, data); };
/** 酒馆人设面板里的列表重新画一遍（面板开着时能马上看到）。只是重画：没画成（断网）不算前面的操作失败。 */
const refreshPanel = async (id?: string): Promise<void> => {
  try { await loaded.personas?.getUserAvatars?.(true, id ?? ''); } catch (e) { console.warn('[RedBird] persona list refresh failed', e); }
};

// ------------------------------------------------------------ 头像 ---

export interface PickedAvatar { file: File; crop?: unknown; url: string }

/** 选一张图，和酒馆一样让人框一下要显示的部分（酒馆设了「不缩放头像」就不框）。取消返回 null。 */
export async function pickAvatar(): Promise<PickedAvatar | null> {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
  const file = await new Promise<File | null>((resolve) => {
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
  if (!file) return null;
  const utils = await stModule('/scripts/utils.js');
  const ok: File = (await utils?.ensureImageFormatSupported?.(file)) ?? file;
  const url = URL.createObjectURL(ok);
  if (pu().never_resize_avatars) return { file: ok, url };
  const popup = await stModule('/scripts/popup.js');
  const Popup = ctx().Popup;
  const type = popup?.POPUP_TYPE?.CROP;
  if (!Popup || type === undefined) return { file: ok, url };
  const dataUrl = await new Promise<string>((resolve) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.readAsDataURL(ok); });
  const dlg = new Popup(t('框出头像要显示的部分'), type, '', { cropImage: dataUrl });
  if (!(await dlg.show())) { URL.revokeObjectURL(url); return null; }
  return { file: ok, crop: dlg.cropData, url };
}

async function upload(id: string, file: Blob, crop?: unknown): Promise<void> {
  const form = new FormData();
  form.append('avatar', file instanceof File ? file : new File([file], 'avatar.png', { type: file.type || 'image/png' }));
  form.append('overwrite_name', id);
  const url = `/api/avatars/upload${crop ? `?crop=${encodeURIComponent(JSON.stringify(crop))}` : ''}`;
  const r = await fetch(url, { method: 'POST', headers: ctx().getRequestHeaders({ omitContentType: true }), cache: 'no-cache', body: form });
  if (!r.ok) throw new Error(t('错误 {status}', { status: r.status }));
  stamp[id] = Date.now();
  // 和酒馆一样把浏览器缓存里的旧图换掉：酒馆自己的地方（聊天、人设面板）用的是不带时间的地址
  await Promise.all([`User Avatars/${encodeURIComponent(id)}`, ctx().getThumbnailUrl?.('persona', id)].filter(Boolean).map((u) => fetch(u, { cache: 'reload' }).catch(() => null)));
}

const imageOf = async (url: string): Promise<Blob> => {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(t('错误 {status}', { status: r.status }));
  return r.blob();
};

/** 换头像。页面上（包括聊天里）用着它的地方，由 avatarRefresh.ts 一起换。 */
export async function setPersonaAvatar(id: string, picked: PickedAvatar): Promise<void> {
  await upload(id, picked.file, picked.crop);
  URL.revokeObjectURL(picked.url);
  emit('PERSONA_UPDATED', id);
  await refreshPanel(id);
}

// ------------------------------------------------------------ 建 / 改 ---

/** 建一个人设。`from`：从这个人设复制（头像、插入位置、世界书都抄过来，不抄绑定的卡）。返回新人设的 id。 */
export async function createPersona({ name, description, avatar, from }: { name: string; description: string; avatar?: PickedAvatar | null; from?: string }): Promise<string> {
  const id = `${Date.now()}-${name.replace(/[^a-zA-Z0-9]/g, '')}.png`;
  // 先传头像：传不上就什么都不建
  // 复制时原来的头像图片找不到（被删了），就用酒馆的默认头像
  const fallback = async () => imageOf((await stModule('/script.js'))?.default_user_avatar ?? 'img/user-default.png');
  if (avatar) await upload(id, avatar.file, avatar.crop);
  else await upload(id, from ? await imageOf(`User Avatars/${encodeURIComponent(from)}`).catch(fallback) : await fallback());
  if (avatar) URL.revokeObjectURL(avatar.url);
  const p = pu();
  const src = from ? ensureDescriptor(from) : null;
  if (loaded.personas?.initPersona) await loaded.personas.initPersona(id, name, description, src?.title ?? '');
  else p.personas[id] = name;
  const d = ensureDescriptor(id);
  if (d) {
    d.description = description;
    if (src) Object.assign(d, { position: src.position, depth: src.depth, role: src.role, lorebook: src.lorebook ?? '' });
  }
  ctx().saveSettingsDebounced();
  await refreshPanel(id);
  return id;
}

export async function renamePersona(id: string, name: string): Promise<void> {
  const p = pu();
  const oldName = p.personas?.[id];
  if (!name || oldName === undefined || oldName === name) return;
  p.personas[id] = name;
  if (id === currentPersona()) (await stModule('/script.js'))?.setUserName?.(name, { toastPersonaNameChange: false });
  ctx().saveSettingsDebounced();
  emit('PERSONA_RENAMED', { avatarId: id, oldName, newName: name });
  await refreshPanel(id);
}

/** 改用户设定名称。和酒馆一样：空的就删掉这一项。 */
export async function setPersonaTitle(id: string, title: string): Promise<void> {
  const d = ensureDescriptor(id);
  if (!d || String(d.title ?? '') === title) return;
  if (title) d.title = title; else delete d.title;
  ctx().saveSettingsDebounced();
  await refreshPanel(id);
}

/** 改描述。正在用的人设：酒馆发给 AI 的那份和人设面板里的输入框也一起改。 */
export function setPersonaDesc(id: string, description: string): void {
  const d = ensureDescriptor(id);
  if (!d) return;
  d.description = description;
  if (id === currentPersona()) {
    pu().persona_description = description;
    loaded.personas?.setPersonaDescription?.();
  }
  ctx().saveSettingsDebounced();
}

/**
 * 这段聊天锁定的人设（酒馆的「锁定到这个聊天」，记在存档里，比本卡专用、全局都优先）。
 * id = null 是解开，换回 follow（本卡的人设）。
 */
let lockTurn = 0;
export async function lockChatPersona(id: string | null, follow = ''): Promise<void> {
  const turn = ++lockTurn;
  const c = ctx();
  const at = chatId();
  const meta = c.chatMetadata;
  if (!meta) return;
  if (id) meta.persona = id; else delete meta.persona;
  const to = id ?? follow;
  // 先写进存档文件，再换人设：还没聊过的群聊，换人设时酒馆会从文件重新读一次聊天，没存的锁会被冲掉
  await c.saveMetadata?.();
  if (chatId() !== at || turn !== lockTurn) return;
  // 解开时不要酒馆的提示：开了「自动锁定」它会说「已自动锁定到当前聊天」，可下面马上就解开了
  if (to && to !== currentPersona()) await loaded.personas?.setUserAvatar?.(to, id ? undefined : { toastPersonaNameChange: false });
  // 酒馆开了「自动锁定」时，上面换人设会顺手再锁上：玩家选的是「跟着本卡」，去掉
  // 换到别的聊天了，或者等的这会儿又点了一次锁定：听后来的那次
  if (chatId() !== at || turn !== lockTurn) return;
  const cur = ctx().chatMetadata;
  if (!id && cur?.persona) { delete cur.persona; await ctx().saveMetadata?.(); }
  // 人设没换时酒馆不会发事件：让顶栏和酒馆人设面板里的锁也跟着变
  loaded.personas?.setPersonaDescription?.();
  emit('PERSONA_UPDATED', currentPersona());
}

/** 正在聊的群组 id 或角色卡（人设绑定用的 key），没有是 '' */
const chatKey = (): string => String(ctx().groupId || currentCharacter()?.avatar || '');
/** 专用这张卡或这个群组的人设 */
export function linkedPersonas(key: string): string[] {
  if (!key) return [];
  const all = pu().persona_descriptions ?? {};
  return Object.keys(all).filter((x) => pu().personas?.[x] !== undefined && ((all[x]?.connections ?? []) as { id: string }[]).some((c) => String(c.id) === key));
}
/** 这段聊天有自己的人设（存档锁定的，或者卡、群组专用的），不跟全局人设走。看的是记下的设置，不看现在临时换成了谁 */
export function chatHasPersona(): boolean {
  const locked = String(ctx().chatMetadata?.persona ?? '');
  return (!!locked && pu().personas?.[locked] !== undefined) || linkedPersonas(chatKey()).length > 0;
}

// ------------------------------------------------------------ 删 ---

/** 通知里列名字：最多写三个 */
const nameList = (names: string[]): string => names.slice(0, 3).join(uiLang() === 'en' ? ', ' : '、') + (names.length > 3 ? ` +${names.length - 3}` : '');

/** 问一下再删，一个或一批。删完可以在通知里一起撤销（头像图片先留在内存里）。返回真的删掉的那些。 */
export async function deletePersonas(ids: string[], onUndo: () => void, onStart?: () => void): Promise<string[]> {
  const p = pu();
  const many = ids.length > 1;
  const n = new Set(ids.flatMap((id) => personaCards(id).map((c) => c.avatar))).size;
  const def = String(p.default_persona ?? '');
  const note = [
    many && ids.includes(def) ? t('包括全局人设「{name}」。', { name: personaName(def) }) : '',
    n ? (ids.includes(def) ? t('有 {n} 张角色卡绑定了要删的人设。', { n }) : many ? t('有 {n} 张角色卡绑定了这些人设，删除后会解除绑定。', { n }) : t('有 {n} 张角色卡绑定了这个人设，删除后会解除绑定。', { n })) : '',
  ].filter(Boolean).join(uiLang() === 'en' ? ' ' : '');
  const title = many ? t('删除 {n} 个人设？', { n: ids.length }) : t('删除人设「{name}」？', { name: personaName(ids[0]) });
  if (!(await confirmText(title, t('头像、名字和描述都会删掉。{note}', { note }), t('删除')))) return [];
  onStart?.();
  const c = ctx();
  // 带上是哪张卡：两张卡可能有同名的存档
  const chatAt = chatId();
  const current = currentPersona();
  const locked = String(c.chatMetadata?.persona ?? '');
  const done: { id: string; name: string; desc: Any | null; image: Blob | null; folder?: SourceRecord }[] = [];
  const failed: string[] = [];
  let why = '';
  // 一个一个删：中间有删不掉的，前面删掉的照样能撤销
  for (const id of ids) {
    const name = personaName(id);
    try {
      // 图片本来就没有：照样能删。别的原因没读到：不删，不然撤销时找不回图片
      const pic = await fetch(`User Avatars/${encodeURIComponent(id)}`, { cache: 'no-cache' });
      if (!pic.ok && pic.status !== 404) throw new Error(String(pic.status));
      const image = pic.ok ? await pic.blob() : null;
      const r = await fetch('/api/avatars/delete', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ avatar: id }) });
      if (!r.ok) throw new Error(String(r.status));
      done.push({ id, name, image, desc: p.persona_descriptions?.[id] ? structuredClone(p.persona_descriptions[id]) : null, folder: takeSource('persona', id) });
      delete p.personas[id];
      delete p.persona_descriptions?.[id];
      if (p.default_persona === id) p.default_persona = null;
    } catch (e) { failed.push(name); why = (e as Error).message; }
  }
  if (failed.length) toast('error', t('没能删除人设「{name}」。请再试一次。（错误 {status}）', { name: nameList(failed), status: why }));
  if (!done.length) return [];
  const gone = new Set(done.map((x) => x.id));
  // 等的时候可能换了聊天、锁了别的人设：只去掉锁着它们的
  if (gone.has(String(ctx().chatMetadata?.persona ?? ''))) { delete ctx().chatMetadata.persona; await ctx().saveMetadata?.(); }
  c.saveSettingsDebounced();
  for (const x of done) emit('PERSONA_DELETED', { avatarId: x.id, name: x.name });
  // 删的有正在用的：和酒馆打开聊天时一样挑（存档锁定的 > 卡或群组专用的 > 全局人设），都没有就用剩下的第一个
  let next: string | undefined;
  // 删的时候可能已经换了别的人设：不动
  if (gone.has(currentPersona())) {
    next = [personaForChat(chatKey(), String(ctx().chatMetadata?.persona ?? '')), ...personaIds()].find((x) => p.personas[x] !== undefined);
    if (next) await loaded.personas?.setUserAvatar?.(next);
  }
  await refreshPanel();
  toast('success', done.length > 1 ? t('已删除 {n} 个人设。点这里撤销。', { n: done.length }) : t('已删除人设「{name}」。点这里撤销。', { name: done[0].name }), APP_NAME, {
    timeOut: 8000,
    onclick: async () => {
      const lost: string[] = [];
      let msg = '';
      const back = new Set<string>();
      for (const { id, name, desc, image, folder } of done) {
        try {
          if (image) await upload(id, image);
          p.personas[id] = name;
          if (desc) p.persona_descriptions[id] = desc;
          if (folder) restoreSource('persona', id, folder);
          // 删完又选了别的全局人设：听新的
          if (id === def && !p.default_persona) p.default_persona = id;
          back.add(id);
          emit('PERSONA_CREATED', { avatarId: id, name });
        } catch (e) { lost.push(name); msg = (e as Error).message; }
      }
      ctx().saveSettingsDebounced();
      try {
        // 还在原来那段聊天里：锁定和正在用的人设也换回来
        if (chatId() === chatAt) {
          if (back.has(locked) && !ctx().chatMetadata.persona) { ctx().chatMetadata.persona = locked; await ctx().saveMetadata?.(); }
          if (back.has(current) && currentPersona() === next) await loaded.personas?.setUserAvatar?.(current);
        }
        await refreshPanel(back.has(current) ? current : done[0].id);
      } finally { onUndo(); }
      if (lost.length) toast('error', t('没能恢复人设「{name}」。（{msg}）', { name: nameList(lost), msg }));
    },
  });
  return [...gone];
}

// ------------------------------------------------------------ 更多设置 ---

export interface PersonaPlace { position: number; depth: number; role: number; lorebook: string }
/** 这个人设的描述放在哪、人设世界书。没设过的：正在用的读酒馆现在的值，别的用酒馆的默认值。 */
export function personaPlace(id: string): PersonaPlace {
  const d = pu().persona_descriptions?.[id] ?? {};
  const o = id === currentPersona() ? pu() : {};
  return {
    position: Number(d.position ?? o.persona_description_position ?? 0),
    depth: Number(d.depth ?? o.persona_description_depth ?? 2),
    role: Number(d.role ?? o.persona_description_role ?? 0),
    lorebook: String(d.lorebook ?? ''),
  };
}
/** 改描述放在哪、人设世界书。正在用的人设：酒馆发给 AI 时读的那几个值、它自己面板里的控件也跟着改。 */
export function setPersonaPlace(id: string, patch: Partial<PersonaPlace>): void {
  const d = ensureDescriptor(id);
  if (!d) return;
  Object.assign(d, patch);
  if (id === currentPersona()) {
    const p = pu();
    if (patch.position !== undefined) p.persona_description_position = patch.position;
    if (patch.depth !== undefined) p.persona_description_depth = patch.depth;
    if (patch.role !== undefined) p.persona_description_role = patch.role;
    if (patch.lorebook !== undefined) p.persona_description_lorebook = patch.lorebook;
    loaded.personas?.setPersonaDescription?.();
  }
  ctx().saveSettingsDebounced();
  emit('PERSONA_UPDATED', id);
}

/** 在酒馆原版人设面板里复制、删除时，文件夹也跟着：副本放进同一个文件夹，删掉的不留记录 */
export function installPersonaFolders(): void {
  const c = ctx();
  const on = (k: string, f: (e: Any) => void) => { const ev = c.eventTypes?.[k]; if (ev) c.eventSource?.on(ev, f); };
  on('PERSONA_CREATED', (e) => {
    const folder = e?.duplicatedFromAvatarId && sourceFor('persona', e.duplicatedFromAvatarId).series;
    if (folder) setSeries('persona', [e.avatarId], folder);
  });
  on('PERSONA_DELETED', (e) => { if (e?.avatarId) takeSource('persona', e.avatarId); });
}
