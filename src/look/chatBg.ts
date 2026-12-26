/**
 * 这个聊天的背景：读出现在用的是哪张、有没有「锁定到这个聊天」。
 * 不另存任何东西：锁用的是酒馆自己的（存在聊天的 chat_metadata.custom_background 里，和背景面板上的锁是同一个），
 * 锁 / 解锁走酒馆的 /lockbg、/unlockbg 命令。
 */
import { t } from '../i18n/i18n';
import { signal } from '@preact/signals';
import { chatId, ctx, currentCharacter, runSlash } from '../st/st';

/** 背景换了、锁了、解锁了：酒馆都会改 #bg1 的行内样式，看着它就知道要重画。 */
export const bgTick = signal(0);
let watching = false;
function watch(): void {
  if (watching) return;
  const el = document.getElementById('bg1');
  if (!el) return;
  watching = true;
  new MutationObserver(() => { bgTick.value++; }).observe(el, { attributes: true, attributeFilter: ['style'] });
}

export interface ChatBg {
  /** 酒馆写在 #bg1 上的 url(...)，没有背景时是 '' */
  url: string;
  /** 给人看的名字（文件名去掉扩展名） */
  name: string;
  /** 缩略图地址 */
  thumb: string;
  /** 锁定在这个聊天上 */
  locked: boolean;
}

export function currentChatBg(): ChatBg {
  watch();
  void bgTick.value;
  const c = ctx();
  const lockedUrl: string = c.chatMetadata?.custom_background ?? '';
  const url = lockedUrl || document.getElementById('bg1')?.style.backgroundImage || '';
  const path = url.match(/url\(\s*["']?([^"')]+)["']?\s*\)/)?.[1] ?? '';
  const file = decodeURIComponent(path.split('/').pop() ?? '');
  const sys = path.match(/^\/?backgrounds\/(.+)$/);
  const thumb = sys ? (c.getThumbnailUrl?.('bg', decodeURIComponent(sys[1])) ?? path) : path;
  return { url, name: file.replace(/\.[^.]+$/, ''), thumb, locked: !!lockedUrl };
}

/** 酒馆的全局背景存在它的 backgrounds.js 里（和背景面板同一份），没给扩展的接口。读不到时是 null */
const stBg = signal<{ background_settings?: { url?: string } } | null>(null);
export async function loadGlobalBg(): Promise<void> {
  if (stBg.value) return;
  const path = '/scripts/backgrounds.js';
  try { stBg.value = await import(/* @vite-ignore */ path); } catch { /* 读不到就按屏幕上的图算 */ }
}

/** 全局背景图的 url(...)。聊天单独设了背景图时，屏幕上的不是它；这时又读不到酒馆的设置，就是 null（不知道） */
export function globalBg(): string | null {
  void bgTick.value;
  return stBg.value?.background_settings?.url ?? (ctx().chatMetadata?.custom_background ? null : document.getElementById('bg1')?.style.backgroundImage ?? '');
}

/** 酒馆里的背景图（文件名）。只读一次，换背景面板里上传了新的，下次打开角色档案时会重读。 */
export const bgFiles = signal<string[]>([]);
let loading = false;
export async function loadBgFiles(): Promise<void> {
  if (loading) return;
  loading = true;
  try {
    const res = await fetch('/api/backgrounds/all', { method: 'POST', headers: ctx().getRequestHeaders(), body: '{}' });
    if (!res.ok) return;
    const j = await res.json();
    const list: unknown[] = Array.isArray(j?.images) ? j.images : Array.isArray(j) ? j : [];
    bgFiles.value = list.map((x) => (typeof x === 'string' ? x : String((x as { filename?: string })?.filename ?? ''))).filter(Boolean);
  } catch { /* 读不到就只显示现在这张 */ } finally {
    loading = false;
  }
}

/** 锁定的是这个存档自己上传的背景（不在背景库里），下拉框里单独一项。 */
export const CUSTOM_BG = '__rbt_custom__';
/** 用这张卡的头像（卡的原图）当背景：直接指向酒馆里的卡图，不复制、不进背景库。 */
export const AVATAR_BG = '__rbt_avatar__';

/** 这个存档上传过的背景（酒馆背景面板「本聊天」标签里的，和工具箱「上传图片…」传的）：user/images/… 路径。 */
export function chatUploads(): string[] {
  void bgTick.value;
  const list = ctx().chatMetadata?.chat_backgrounds;
  // 酒馆存的路径有的带开头的 /（/user/images/…），统一去掉
  return Array.isArray(list) ? list.map((p) => String(p).replace(/^\/+/, '')).filter((p) => p.startsWith('user/images/')) : [];
}

/**
 * 现在锁定的是哪个：没锁是 ''；卡图是 AVATAR_BG；这个存档上传的图是它的 user/images/… 路径；
 * 背景库里的是文件名；别的（认不出的地址）是 CUSTOM_BG。
 */
export function lockedFile(): string {
  void bgTick.value;
  const u: string = ctx().chatMetadata?.custom_background ?? '';
  if (!u) return '';
  if (/url\(\s*["']?\/?characters\//.test(u)) return AVATAR_BG;
  const up = u.match(/url\(\s*["']?\/?(user\/images\/[^"')]+)["']?\s*\)/)?.[1];
  if (up) { try { return decodeURIComponent(up); } catch { return up; } }
  const p = u.match(/url\(\s*["']?\/?backgrounds\/([^"')]+)["']?\s*\)/)?.[1];
  return p ? decodeURIComponent(p) : CUSTOM_BG;
}

/**
 * 这个存档用哪张背景（null = 跟着全局背景）。
 * 和酒馆背景面板里「先锁定、再点图」一样：只改这个聊天，不改全局背景，所以别的存档、别的卡不受影响。
 */
export async function setChatBg(file: string | null): Promise<void> {
  const c = ctx();
  if (!file) { await runSlash('/unlockbg'); bgTick.value++; return; }
  if (file === CUSTOM_BG) return;
  const avatar: string | undefined = currentCharacter()?.avatar;
  if (file === AVATAR_BG && !avatar) return;
  const url = file === AVATAR_BG ? `url("characters/${encodeURIComponent(avatar!)}")`
    : file.startsWith('user/images/') ? `url("${file}")`
      : `url("backgrounds/${encodeURIComponent(file)}")`;
  if (!c.chatMetadata) return;
  c.chatMetadata.custom_background = url;
  c.saveMetadataDebounced?.();
  const bg = document.getElementById('bg1');
  if (bg) bg.style.backgroundImage = url;
  bgTick.value++;
}

/**
 * 给这个存档上传一张背景并马上换上。和酒馆背景面板「本聊天」标签里上传一样：
 * 存到 user/images/卡名/，记进这个聊天的背景列表，不进全局背景库，别的存档不受影响。
 */
export async function uploadChatBg(file: File): Promise<void> {
  const c = ctx();
  const at = chatId();
  if (!at || !c.chatMetadata) return;
  const ext = (file.name.split('.').pop() || file.type.split('/')[1] || 'png').toLowerCase();
  const data = await new Promise<string>((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => fail(r.error); r.readAsDataURL(file); });
  const owner = c.groupId ? String(c.groupId) : String(currentCharacter()?.name ?? 'chat');
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}@${p(d.getHours())}h${p(d.getMinutes())}m${p(d.getSeconds())}s`;
  const res = await fetch('/api/images/upload', { method: 'POST', headers: c.getRequestHeaders(), body: JSON.stringify({ image: data, format: ext, ch_name: owner, filename: `${owner}_${stamp}` }) });
  if (!res.ok) throw new Error(t('错误 {status}', { status: res.status }));
  const path = String((await res.json())?.path ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!path) throw new Error(t('没有返回路径'));
  // 等上传的时候 c 里的存档信息可能已经旧了：换了聊天就不换背景，没换也要重新读
  if (chatId() !== at) throw new Error(t('上传时换了聊天'));
  const meta = ctx().chatMetadata;
  const list: string[] = Array.isArray(meta.chat_backgrounds) ? meta.chat_backgrounds : [];
  meta.chat_backgrounds = [...list, path];
  await setChatBg(path);
}
