/**
 * 新版本提醒：每天最多一次，拿 GitHub 上 manifest.json 的版本号和装着的比，
 * 有新版本就弹一条提示，点一下直接更新（用酒馆自己的更新接口，和在「管理扩展程序」里点更新一样），
 * 更新完问一句要不要刷新页面。
 * 不依赖酒馆自己的「在扩展程序更新时通知」开关。只读一个公开文件，不发送任何东西。
 */
import { t, uiLang } from '../i18n/i18n';
import { signal } from '@preact/signals';
import { isOfficialRepo, updateResult } from '../core/updateResult';
import { compareVersion } from '../core/version';
import { APP_NAME, confirmText, ctx, loaded, stModule, toast } from '../st/st';

const REMOTE = 'https://raw.githubusercontent.com/RebBirdTD/SillyTavern-RedBird-Tools/main/manifest.json';
const REPO = 'https://github.com/RebBirdTD/SillyTavern-RedBird-Tools';
const DAY_KEY = 'rbt-update-checked';
const SKIP_KEY = 'rbt-update-skip';

/** This extension's id as ST loaded it, e.g. 'third-party/SillyTavern-RedBird-Tools' (folder names differ between installs). */
function installedId(): string | null {
  const names: string[] = loaded.extensions?.extensionNames ?? [];
  for (const n of names) {
    if (!n.startsWith('third-party/')) continue;
    try {
      const m = loaded.extensions?.getExtensionManifest?.(n);
      if (m && (m.display_name === APP_NAME || String(m.homePage ?? '').includes('SillyTavern-RedBird-Tools'))) return n;
    } catch { /* ignore */ }
  }
  return null;
}

/** This extension's manifest as ST loaded it. */
export function installedManifest(): { version: string } | null {
  const id = installedId();
  try { return id ? loaded.extensions?.getExtensionManifest?.(id) ?? null : null; } catch { return null; }
}

export function installedVersion(): string {
  return installedManifest()?.version ?? '';
}

export interface UpdateInfo { current: string; latest: string; whatsNew: string }

interface Latest { version: string; whatsNew: string }
/** GitHub 上比装着的新的版本（没有就是 null）。每次打开页面查一次；左栏版本号和扩展设置里的「更新」行都看它。 */
export const newVersion = signal<Latest | null>(null);

async function fetchLatest(): Promise<Latest | null> {
  try {
    const res = await fetch(`${REMOTE}?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const m = await res.json();
    return m?.version ? { version: String(m.version), whatsNew: String((uiLang() === 'en' ? m.rbt_whats_new_en : undefined) ?? m.rbt_whats_new ?? '') } : null;
  } catch {
    return null;
  }
}

function openManager(): void {
  document.getElementById('extensions_details')?.click();
}

/** 插件是给所有用户装的（global）还是只给自己装的；更新、查版本时酒馆要知道。 */
const isGlobal = (id: string): boolean => loaded.extensions?.extensionTypes?.[`third-party/${id}`] === 'global';

/**
 * 更新一个插件：调用酒馆自己的更新接口（git pull），和在「管理扩展程序」里点更新一样。
 * `id` 是插件的文件夹名（不带 third-party/）。
 */
export async function updateExtension(id: string): Promise<{ ok: true; upToDate: boolean } | { ok: false; why: string }> {
  try {
    const res = await fetch('/api/extensions/update', {
      method: 'POST',
      headers: ctx().getRequestHeaders(),
      body: JSON.stringify({ extensionName: id, global: isGlobal(id) }),
    });
    if (!res.ok) return { ok: false, why: res.status === 403 ? t('仅管理员可更新为所有用户安装的插件。') : (await res.text()).slice(0, 160) || t('错误 {status}', { status: res.status }) };
    const data = await res.json().catch(() => ({}));
    return { ok: true, upToDate: !!data?.isUpToDate };
  } catch (e) {
    return { ok: false, why: (e as Error).message };
  }
}

/** 刷新页面后新版本才生效：问一句要不要现在刷新。 */
export async function askReload(): Promise<void> {
  if (await confirmText(t('更新已安装'), t('刷新页面后启用新版本。现在刷新吗？'), t('刷新页面'), t('稍后'))) location.reload();
  else toast('info', t('下次刷新页面时会换成新版本。'), APP_NAME);
}

const post = (what: string, body: Record<string, unknown>): Promise<Response> =>
  fetch(`/api/extensions/${what}`, { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify(body) });

/** 硬盘上装着的版本（页面上跑的可能还是刷新前的）。读不到是 ''。 */
async function diskVersion(id: string): Promise<string> {
  try {
    const res = await fetch(`/scripts/extensions/third-party/${id}/manifest.json`, { cache: 'no-store' });
    return res.ok ? String((await res.json())?.version ?? '') : '';
  } catch { return ''; }
}

/**
 * 工具箱自己更新完以后：按硬盘上的版本决定提醒刷新、说已经是最新，还是说没更新到。
 * `tried` = 已经切换过正式版了，不再问第二遍。返回有没有问过刷新。
 */
async function afterSelfUpdate(id: string, pulled: boolean, tried = false): Promise<boolean> {
  const latest = newVersion.value?.version ?? (await fetchLatest())?.version ?? '';
  const disk = await diskVersion(id);
  const what = updateResult({ loaded: installedVersion(), disk, latest, pulled });
  if (what === 'reload') { await askReload(); return true; }
  if (what === 'latest') { toast('success', t('已经是最新版本。'), APP_NAME); return false; }
  // 更新完还是旧的：看装的是哪个来源、哪个分支
  const src = await post('version', { extensionName: id, global: isGlobal(id) }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  const branch = String(src?.currentBranchName ?? '');
  const url = String(src?.remoteUrl ?? '');
  if (!tried && isOfficialRepo(url) && branch && branch !== 'main') {
    if (await confirmText(t('没有更新到 {v}', { v: latest }), t('现在安装的是「{branch}」分支，版本 {disk}，不是正式版。切换到正式版后可以更新到 {v}。', { branch, disk, v: latest }), t('切换到正式版'), t('稍后'))) return switchToMain(id);
    return false;
  }
  toast('warning', url
    ? t('没有更新到 {v}，现在还是 {disk}。安装来源：{url}。点这里打开「管理扩展程序」，删除工具箱后用 {repo} 重新安装。', { v: latest, disk, url, repo: REPO })
    : t('没有更新到 {v}，现在还是 {disk}。点这里打开「管理扩展程序」，删除工具箱后用 {repo} 重新安装。', { v: latest, disk, repo: REPO }),
  APP_NAME, { onclick: openManager, timeOut: 20000 });
  return false;
}

/** 换到正式版的分支再更新。和在「管理扩展程序」里换分支一样：先读分支列表（酒馆这时才会把别的分支拉下来），再切换。 */
async function switchToMain(id: string): Promise<boolean> {
  const body = { extensionName: id, global: isGlobal(id) };
  const list = await post('branches', body).catch(() => null);
  const sw = list?.ok ? await post('switch', { ...body, branch: 'origin/main' }).catch(() => null) : null;
  if (!sw?.ok) { toast('error', t('没能切换到正式版。点这里打开「管理扩展程序」，在工具箱那一行换成 origin/main。'), APP_NAME, { onclick: openManager, timeOut: 12000 }); return false; }
  const r = await updateExtension(id);
  // 已经换了分支，就算这次没拉到，也按硬盘上的版本说
  return afterSelfUpdate(id, r.ok, true);
}

let updating = false;

/** 一键更新工具箱自己。更新完问要不要刷新页面；失败时说清原因，并给出手动更新的入口。 */
export async function updateNow(): Promise<void> {
  if (updating) return;
  const id = installedId();
  if (!id) { openManager(); return; }
  updating = true;
  toast('info', t('正在更新…'), APP_NAME, { timeOut: 4000 });
  try {
    const folder = id.replace(/^third-party\//, '');
    const r = await updateExtension(folder);
    if (!r.ok) { toast('error', t('没能更新工具箱。点这里打开「管理扩展程序」手动更新。（{why}）', { why: r.why }), APP_NAME, { onclick: openManager, timeOut: 12000 }); return; }
    await afterSelfUpdate(folder, !r.upToDate);
  } finally {
    updating = false;
  }
}

// ---------------------------------------------------------- 别的插件 ---

/** 每个插件的更新状态。插件页打开时查一遍（每次打开页面最多查一次，酒馆每查一个都要去 Git 仓库拉一次）。 */
export type PluginState = 'new' | 'updating' | 'updated';
export const pluginStates = signal<Record<string, PluginState>>({});
let pluginsChecked = false;

export function checkPluginUpdates(ids: string[]): void {
  if (pluginsChecked) return;
  pluginsChecked = true;
  for (const id of ids) {
    void (async () => {
      try {
        const res = await fetch('/api/extensions/version', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ extensionName: id, global: isGlobal(id) }) });
        const data = res.ok ? await res.json() : null;
        // 不是 Git 装的插件，酒馆会说「已是最新」，这里就什么都不显示
        if (data && data.isUpToDate === false) pluginStates.value = { ...pluginStates.value, [id]: 'new' };
      } catch { /* 查不到就当没有新版本 */ }
    })();
  }
}

/** 更新这些插件（一个接一个），全部做完后问一次要不要刷新。 */
export async function updatePlugins(list: { id: string; name: string }[]): Promise<void> {
  const set = (id: string, st: PluginState | undefined) => {
    const next = { ...pluginStates.value };
    if (st) next[id] = st; else delete next[id];
    pluginStates.value = next;
  };
  const self = installedId()?.replace(/^third-party\//, '');
  let done = 0;
  let selfDone = false;
  for (const { id, name } of list) {
    set(id, 'updating');
    const r = await updateExtension(id);
    if (r.ok) { set(id, 'updated'); if (id === self) selfDone = true; else done++; } else { set(id, 'new'); toast('error', t('没能更新「{name}」。请在「管理扩展程序」里手动更新。（{why}）', { name, why: r.why }), APP_NAME, { timeOut: 12000 }); }
  }
  // 更新了工具箱自己：按装好的版本说话，和首页的「更新」一样
  const asked = !!self && selfDone && await afterSelfUpdate(self, true);
  if (done && !asked) await askReload();
}

/**
 * 删除一个插件：先问一句，再用酒馆自己的删除（和「管理扩展程序」里点删除一样，会先跑插件自己的 delete 钩子），
 * 删完酒馆自己刷新页面。给所有用户装的插件只有管理员能删，酒馆的删除不报错，所以先拦下。
 */
export async function deletePlugin(id: string, name: string): Promise<void> {
  const ext = loaded.extensions;
  if (!ext?.deleteExtension) { openManager(); return; }
  if (isGlobal(id) && (await stModule('/scripts/user.js'))?.isAdmin?.() === false) {
    toast('error', t('没能删除「{name}」。仅管理员可删除为所有用户安装的插件。', { name }), APP_NAME, { timeOut: 10000 });
    return;
  }
  if (!(await confirmText(t('删除插件「{name}」？', { name }), t('将删除插件文件，无法撤销。删除后页面会刷新。'), t('删除')))) return;
  await ext.deleteExtension(`/${id}`);
}

/** 问一句要不要更新到这个版本，点「更新」就更新。 */
export async function askUpdate(latest: Latest): Promise<void> {
  if (await confirmText(t('可更新至 {v}', { v: latest.version }), latest.whatsNew ? t('当前版本 {current}。{news}　现在更新吗？', { current: installedVersion(), news: latest.whatsNew }) : t('当前版本 {current}。现在更新吗？', { current: installedVersion() }), t('更新@@按钮'), t('稍后'))) await updateNow();
}

/** `force`: the 「检查更新」 button — always says something. Otherwise the startup check: the toast shows at most once a day. */
export async function checkForUpdate(force = false): Promise<UpdateInfo | null> {
  const current = installedVersion();
  if (!current) return null;
  const latest = await fetchLatest();
  if (!latest) {
    if (force) toast('warning', t('无法连接 GitHub，没能检查更新。'), APP_NAME);
    return null;
  }
  const newer = compareVersion(latest.version, current) > 0;
  newVersion.value = newer ? latest : null;
  if (!newer) {
    if (force) toast('success', t('已经是最新版本（{v}）。', { v: current }), APP_NAME);
    return null;
  }
  const info = { current, latest: latest.version, whatsNew: latest.whatsNew };
  // 手动点「检查更新」时，有新版本就直接问要不要现在更新
  if (force) { await askUpdate(latest); return info; }
  try {
    const today = new Date().toDateString();
    if (localStorage.getItem(DAY_KEY) === today || localStorage.getItem(SKIP_KEY) === latest.version) return info;
    localStorage.setItem(DAY_KEY, today);
  } catch { /* private mode: just show it */ }
  toast('info', t('新版 {latest}，当前 {current}。{news}点这里更新。', { latest: latest.version, current, news: latest.whatsNew }), t('{app}有更新', { app: t(APP_NAME) }), {
    onclick: () => { void updateNow(); },
    timeOut: 15000,
    extendedTimeOut: 8000,
  });
  return info;
}

/** On startup, a few seconds after load so it doesn't compete with ST's own work. */
export function installUpdateCheck(): void {
  // 等酒馆加载完再过一会儿才查，别和启动时的请求抢网速（手机流量下启动要几十秒）
  let done = false;
  const run = () => { if (done) return; done = true; void checkForUpdate(false); };
  const c = ctx();
  if (c.eventTypes?.APP_READY) c.eventSource.on(c.eventTypes.APP_READY, () => setTimeout(run, 15000));
  setTimeout(run, 90000);
}
