/**
 * 新版本提醒：每天最多一次，拿 GitHub 上 manifest.json 的版本号和装着的比，
 * 有新版本就弹一条提示，点一下直接更新（用酒馆自己的更新接口，和在「管理扩展程序」里点更新一样），
 * 更新完问一句要不要刷新页面。
 * 不依赖酒馆自己的「在扩展程序更新时通知」开关。只读一个公开文件，不发送任何东西。
 */
import { t, uiLang } from '../i18n/i18n';
import { signal } from '@preact/signals';
import { mergeBranches, type Branch } from '../core/branches';
import { updateResult } from '../core/updateResult';
import { compareVersion } from '../core/version';
import { APP_NAME, confirmText, ctx, escHtml, loaded, stModule, toast } from '../st/st';

const REMOTE = 'https://raw.githubusercontent.com/RebBirdTD/SillyTavern-RedBird-Tools/main/manifest.json';
const REPO = 'https://github.com/RebBirdTD/SillyTavern-RedBird-Tools';
const DAY_KEY = 'rbt-update-checked';
const SKIP_KEY = 'rbt-update-skip';

/** This extension's id as ST loaded it, e.g. 'third-party/SillyTavern-RedBird-Tools' (folder names differ between installs). */
export function installedId(): string | null {
  const names: string[] = loaded.extensions?.extensionNames ?? [];
  // 先看这份代码是从哪个文件夹跑起来的，最准
  const here = new URL(import.meta.url).pathname;
  const mine = names.find((n) => n.startsWith('third-party/') && here.startsWith(`/scripts/extensions/third-party/${encodeURIComponent(n.slice(12))}/`));
  if (mine) return mine;
  for (const n of names) {
    if (!n.startsWith('third-party/')) continue;
    try {
      const m = loaded.extensions?.getExtensionManifest?.(n);
      if (m && (m.display_name === '红鸟工具箱 RedBird Toolbox' || String(m.homePage ?? '').includes('SillyTavern-RedBird-Tools'))) return n;
    } catch { /* ignore */ }
  }
  return null;
}

/** This extension's manifest as ST loaded it. */
export function installedManifest(): { version: string } | null {
  const id = installedId();
  try { return id ? loaded.extensions?.getExtensionManifest?.(id) ?? null : null; } catch { return null; }
}

/** 页面上正在跑的版本。只在第一次读时记下：装别的插件、换分支后酒馆会重读清单，那时读到的是硬盘上的新版本，跑的还是旧的。 */
let running = '';
export function installedVersion(): string {
  return (running ||= installedManifest()?.version ?? '');
}

export interface UpdateInfo { current: string; latest: string; whatsNew: string }

interface Latest { version: string; whatsNew: string }
/** GitHub 上比装着的新的版本（没有就是 null）。每次打开页面查一次；左栏版本号和扩展设置里的「更新」行都看它。 */
export const newVersion = signal<Latest | null>(null);

/** 查版本最多等 8 秒：连不上时不能让更新一直停在那里（老浏览器没有这个功能，就不限时） */
const soon = (): AbortSignal | undefined => AbortSignal.timeout?.(8000);

async function fetchLatest(): Promise<Latest | null> {
  try {
    const res = await fetch(`${REMOTE}?t=${Date.now()}`, { cache: 'no-store', signal: soon() });
    if (!res.ok) return null;
    const m = await res.json();
    return m?.version ? { version: String(m.version), whatsNew: String((uiLang() === 'en' ? m.rbt_whats_new_en : undefined) ?? m.rbt_whats_new ?? '') } : null;
  } catch {
    return null;
  }
}

export function openManager(): void {
  document.getElementById('extensions_details')?.click();
}

/** 插件是给所有用户装的（global）还是只给自己装的；更新、查版本时酒馆要知道。 */
export const isGlobal = (id: string): boolean => loaded.extensions?.extensionTypes?.[`third-party/${id}`] === 'global';

/** 扩展可以在清单里写一个「更新后要运行的函数」：酒馆自己更新时会调用，这里也一样（最多等 5 秒，出错不影响更新） */
async function runUpdateHook(id: string): Promise<void> {
  try {
    const m = loaded.extensions?.getExtensionManifest?.(`third-party/${id}`);
    const name = m?.hooks?.update;
    if (typeof name !== 'string' || !name || !m.js) return;
    const mod = await import(/* @vite-ignore */ `/scripts/extensions/third-party/${id}/${m.js}`);
    await Promise.race([Promise.resolve(mod[name]?.()), new Promise((r) => setTimeout(r, 5000))]);
  } catch (e) { console.error('[RedBird] update hook failed', id, e); }
}

/**
 * 更新一个插件：调用酒馆自己的更新接口（git pull），和在「管理扩展程序」里点更新一样。
 * `id` 是插件的文件夹名（不带 third-party/）。
 */
export async function updateExtension(id: string): Promise<{ ok: true; upToDate: boolean } | { ok: false; why: string; /** 不允许更新（没权限、地址被拦）：重装也没用 */ denied?: boolean }> {
  try {
    const res = await fetch('/api/extensions/update', {
      method: 'POST',
      headers: ctx().getRequestHeaders(),
      body: JSON.stringify({ extensionName: id, global: isGlobal(id) }),
    });
    if (!res.ok) {
      const body = (await res.text().catch(() => '')).trim();
      // 1.20 起，仓库地址不允许访问时也回 403，正文写着原因：只有真的是没权限才说管理员的事
      if (res.status === 403 && (!body || /^Forbidden: No permission/i.test(body))) return { ok: false, denied: true, why: t('仅管理员可更新为所有用户安装的扩展。') };
      return { ok: false, denied: res.status === 403, why: body.slice(0, 160) || t('错误 {status}', { status: res.status }) };
    }
    const data = await res.json().catch(() => ({}));
    if (!data?.isUpToDate) await runUpdateHook(id);
    return { ok: true, upToDate: !!data?.isUpToDate };
  } catch (e) {
    return { ok: false, why: (e as Error).message };
  }
}

/** 刷新前要做的事：扩展面板在这里登记，把拨过、还没保存的开关存了，不然刷新后就没了 */
export const beforeReload: { run?: () => Promise<void> } = {};

/** 刷新页面后新版本才生效：问一句要不要现在刷新。 */
export async function askReload(): Promise<void> {
  if (await confirmText(t('更新已安装'), t('刷新页面后启用新版本。现在刷新吗？'), t('刷新页面'), t('稍后'))) { try { await beforeReload.run?.(); } catch (e) { console.warn('[RedBird] before reload', e); } location.reload(); }
  else toast('info', t('下次刷新页面时会换成新版本。'), APP_NAME);
}

/** 硬盘上装着的版本（页面上跑的可能还是刷新前的）。读不到是 ''。 */
async function diskVersion(id: string): Promise<string> {
  try {
    const res = await fetch(`/scripts/extensions/third-party/${id}/manifest.json`, { cache: 'no-store', signal: soon() });
    return res.ok ? String((await res.json())?.version ?? '') : '';
  } catch { return ''; }
}

/** 工具箱自己更新完以后：按硬盘上的版本决定提醒刷新、说已经是最新，还是说没更新到。返回有没有问过刷新。 */
async function afterSelfUpdate(id: string, pulled: boolean): Promise<boolean> {
  const now = installedVersion();
  const disk = await diskVersion(id);
  // 硬盘上已经换了版本就不用再上网查
  const latest = disk && disk !== now ? '' : newVersion.value?.version ?? (await fetchLatest())?.version ?? '';
  switch (updateResult({ loaded: now, disk, latest, pulled })) {
    case 'reload': await askReload(); return true;
    case 'latest': toast('success', t('已经是最新版本。'), APP_NAME); break;
    case 'unknown': toast('warning', t('没能确认更新结果。请刷新页面，再查看版本号。'), APP_NAME, { timeOut: 12000 }); break;
    case 'behind': toast('warning', t('没有更新到 {v}，现在还是 {disk}。点这里打开「管理扩展程序」，删除红鸟工具箱后重新安装，分支留空，设置会保留。安装地址：{repo}', { v: latest, disk, repo: REPO }), APP_NAME, { onclick: openManager, timeOut: 20000 }); break;
  }
  return false;
}

let updating = false;

/** 一键更新工具箱自己。更新完问要不要刷新页面；失败时说清原因，并给出手动更新的入口。 */
export async function updateNow(): Promise<void> {
  if (updating) return;
  if (extBusy()) { toast('info', t('正在更新或更改扩展，完成后再试'), APP_NAME); return; }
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
/** 每个插件是从哪个 Git 仓库装的（和版本一起查到的；不是 Git 装的没有） */
export const pluginRemotes = signal<Record<string, string>>({});
let pluginsChecked = false;

export function checkPluginUpdates(ids: string[]): void {
  if (pluginsChecked) return;
  pluginsChecked = true;
  for (const id of ids) {
    void (async () => {
      try {
        const res = await fetch('/api/extensions/version', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ extensionName: id, global: isGlobal(id) }) });
        const data = res.ok ? await res.json() : null;
        const url = String(data?.remoteUrl ?? '');
        // 有人用带密码的地址装私人仓库：显示时去掉
        if (/^https?:\/\//.test(url)) pluginRemotes.value = { ...pluginRemotes.value, [id]: url.replace(/\/\/[^/@]*@/, '//') };
        // 不是 Git 装的插件，酒馆会说「已是最新」，这里就什么都不显示
        if (data && data.isUpToDate === false && !needReload.value[id]) pluginStates.value = { ...pluginStates.value, [id]: 'new' };
      } catch { /* 查不到就当没有新版本 */ }
    })();
  }
}

/** 更新这些插件（一个接一个），全部做完后问一次要不要刷新。 */
export async function updatePlugins(list: { id: string; name: string }[]): Promise<void> {
  if (extBusy()) { toast('info', t('正在更新或更改扩展，完成后再试'), APP_NAME); return; }
  const set = (id: string, st: PluginState | undefined) => {
    const next = { ...pluginStates.value };
    if (st) next[id] = st; else delete next[id];
    pluginStates.value = next;
  };
  const self = installedId()?.replace(/^third-party\//, '');
  let own = false; // 正在由这里更新工具箱自己
  for (const { id } of list) set(id, 'updating'); // 排着队的也先标上，免得又点一遍
  try {
    let done = 0;
    let selfPulled: boolean | null = null;
    for (const { id, name } of list) {
      if (id === self) {
        // 首页的「更新」正在更新工具箱自己：这里就不再更新一遍。轮到它才占住，前面的插件卡住时首页还能点
        if (updating) { set(id, undefined); continue; }
        updating = own = true;
      }
      const r = await updateExtension(id);
      if (r.ok) { set(id, 'updated'); if (id === self) selfPulled = !r.upToDate; else done++; } else { set(id, 'new'); toast('error', r.denied ? t('没能更新「{name}」。{why}', { name, why: r.why }) : t('没能更新「{name}」。再试还是不行的话，请删除它，再从原链接重新安装。改过它的文件要先备份。（{why}）', { name, why: r.why }), APP_NAME, { timeOut: 12000 }); }
    }
    // 更新了工具箱自己：按装好的版本说话，和首页的「更新」一样
    const asked = !!self && selfPulled !== null && await afterSelfUpdate(self, selfPulled);
    // 其实没换成新的：那一行不能写「刷新后生效」
    if (self && selfPulled !== null && !asked) set(self, undefined);
    if (done && !asked) await askReload();
  } finally { if (own) updating = false; }
}

// ---------------------------------------------------------- 换分支、移动位置 ---
// 和「管理扩展程序」里的两个按钮用同样的接口。不去点酒馆的按钮：它做完会再弹出整个「管理扩展程序」。

const post = async (path: string, body: object): Promise<Response> => {
  const res = await fetch(`/api/extensions/${path}`, { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify(body) });
  if (!res.ok) {
    const why = (await res.text().catch(() => '')).trim();
    // 老版本酒馆没有这个接口时回一整页网页，不原样显示
    throw new Error((why.startsWith('<') ? '' : why.slice(0, 160)) || t('错误 {status}', { status: res.status }));
  }
  return res;
};
const isAdmin = async (): Promise<boolean> => (await stModule('/scripts/user.js'))?.isAdmin?.() !== false;
/** 换了分支或位置、还没刷新页面的扩展。和「有更新」是两回事，可以同时有 */
export const needReload = signal<Record<string, true>>({});
/** 正在换分支或移动 */
const changing = signal(false);
/** 更新、换分支、移动、删除都要动同一个文件夹，一次只做一件 */
export const extBusy = (): boolean => changing.value || deletingPlugins.value || updating || Object.values(pluginStates.value).includes('updating');
async function alone<T>(run: () => Promise<T>): Promise<T> {
  if (extBusy()) throw new Error(t('正在更新或更改扩展，完成后再试'));
  changing.value = true;
  try { return await run(); } finally { changing.value = false; }
}

/** 让酒馆重读一遍清单和安装位置（换分支、移动后酒馆自己也这么做） */
async function changedOnDisk(id: string): Promise<void> {
  needReload.value = { ...needReload.value, [id]: true };
  // 有扩展加载失败过时，酒馆这一步可能一直不结束：最多等 8 秒
  try { await Promise.race([loaded.extensions?.loadExtensionSettings?.({}, false, false), new Promise((r) => { setTimeout(r, 8000); })]); } catch (e) { console.warn('[RedBird] reread extensions', e); }
}

const versionOf = async (id: string): Promise<{ currentCommitHash?: string; isUpToDate?: boolean }> => (await post('version', { extensionName: id, global: isGlobal(id) })).json();

/**
 * 这个扩展有哪些分支。酒馆要先去 Git 仓库拉一次，会等几秒；读不到就抛出原因。
 * 一定先查它自己是不是 Git 仓库：不是的话（手动解压装的），酒馆的分支接口会往上找到酒馆本体的仓库，列出来、换掉的都是酒馆的分支。
 */
export async function listBranches(id: string): Promise<Branch[]> {
  if (isGlobal(id) && !(await isAdmin())) throw new Error(t('仅管理员可更改为所有用户安装的扩展'));
  if (!(await versionOf(id)).currentCommitHash) throw new Error(t('这个扩展不是用 Git 安装的，没有分支'));
  return mergeBranches(await (await post('branches', { extensionName: id, global: isGlobal(id) })).json());
}

/** 硬盘上还是不是一个扩展。连不上时不下结论，当作是 */
async function hasManifest(id: string): Promise<boolean> {
  try {
    const res = await fetch(`/scripts/extensions/third-party/${id}/manifest.json`, { cache: 'no-store', signal: soon() });
    if (!res.ok) return res.status !== 404;
    try { const m = await res.json(); return !!m && typeof m === 'object'; } catch { return false; }
  } catch { return true; }
}

/**
 * 换到这个分支。from：现在的分支。换过去发现不是能用的扩展（比如只放说明文档的分支）就换回来，不然它会从列表里消失、没法再换。
 * 还有更新时只亮出「更新」，不自动接着拉：拉取失败会留下装坏的扩展。
 */
export async function switchBranch(id: string, to: Branch, from: Branch | undefined, enabled: boolean): Promise<void> {
  await alone(async () => {
    const go = (name: string) => post('switch', { extensionName: id, branch: name, global: isGlobal(id) });
    await go(to.name);
    if (from && !(await hasManifest(id))) {
      await go(from.name);
      throw new Error(t('分支 {branch} 里没有扩展的清单文件 manifest.json，已换回 {from}', { branch: to.title, from: from.title }));
    }
    await changedOnDisk(id);
    const fresh = await versionOf(id).then((v) => v.isUpToDate !== false, () => !to.behind);
    const next = { ...pluginStates.value };
    if (fresh) delete next[id]; else next[id] = 'new';
    pluginStates.value = next;
    if (fresh || !enabled) toast('success', t('已换到分支 {branch}。刷新页面后生效。', { branch: to.title }), APP_NAME);
    else toast('info', t('已换到分支 {branch}，刷新页面后生效。这个分支还有更新，可以点「更新」。', { branch: to.title }), APP_NAME, { timeOut: 10000 });
  });
}

/** 在「只给自己用」和「给所有用户用」之间移动。 */
export async function moveExtension(id: string, name: string): Promise<void> {
  const all = isGlobal(id);
  if (!(await isAdmin())) { toast('error', t('没能移动「{name}」。仅管理员可移动扩展。', { name }), APP_NAME, { timeOut: 10000 }); return; }
  if (!(await confirmText(all ? t('把「{name}」改为仅自己可用？', { name }) : t('把「{name}」改为所有用户可用？', { name }), all ? t('这个酒馆的其他用户将不能再用它。') : t('这个酒馆的所有用户都能用它。'), t('移动')))) return;
  try {
    await alone(async () => {
      await post('move', { extensionName: id, source: all ? 'global' : 'local', destination: all ? 'local' : 'global' });
      await changedOnDisk(id);
    });
    toast('success', all ? t('「{name}」现在仅自己可用。', { name }) : t('「{name}」现在所有用户可用。', { name }), APP_NAME);
  } catch (e) { toast('error', t('没能移动「{name}」。（{error}）', { name, error: (e as Error).message }), APP_NAME, { timeOut: 12000 }); }
}

/** 正在删：这时刷新页面会把它打断，所以面板里的更新、删除、保存并刷新都先不能点 */
export const deletingPlugins = signal(false);

/**
 * 删除一个插件：先问一句，再用酒馆自己的删除（和「管理扩展程序」里点删除一样，会先跑插件自己的 delete 钩子），
 * 删完酒馆自己刷新页面。给所有用户装的插件只有管理员能删，酒馆的删除不报错，所以先拦下。
 */
export async function deletePlugin(id: string, name: string, before?: () => Promise<void>): Promise<void> {
  const ext = loaded.extensions;
  if (!ext?.deleteExtension) { openManager(); return; }
  if (isGlobal(id) && (await stModule('/scripts/user.js'))?.isAdmin?.() === false) {
    toast('error', t('没能删除「{name}」。仅管理员可删除为所有用户安装的扩展。', { name }), APP_NAME, { timeOut: 10000 });
    return;
  }
  if (!(await confirmText(t('删除扩展「{name}」？', { name }), t('将删除扩展文件，无法撤销。删除后页面会刷新。'), t('删除')))) return;
  if (extBusy()) { if (!deletingPlugins.value) toast('info', t('正在更新或更改扩展，完成后再试'), APP_NAME); return; }
  deletingPlugins.value = true;
  try { await before?.(); await ext.deleteExtension(`/${id}`); } finally { setTimeout(() => { deletingPlugins.value = false; }, 1500); } // 酒馆删完 1 秒后刷新页面
}

/**
 * 一次删除几个。酒馆的 deleteExtension 删完一个，1 秒后就刷新页面，不能一个接一个地调；
 * 所以照它的步骤自己来：先跑扩展自己的 delete 钩子（最多等 5 秒），再请求删除接口，全部做完存一次设置、刷新。
 * after：删完、刷新前要做的事（存还没生效的开关，刷新后不会丢），传给它删掉了哪些。
 */
export async function deletePlugins(list: { id: string; name: string }[], after?: (gone: string[]) => Promise<void>): Promise<void> {
  const ext = loaded.extensions;
  if (!ext?.deleteExtension) { openManager(); return; }
  const admin = (await stModule('/scripts/user.js'))?.isAdmin?.() !== false;
  const can = list.filter((x) => admin || !isGlobal(x.id));
  const kept = list.length - can.length;
  if (!can.length) { toast('error', t('没能删除。仅管理员可删除为所有用户安装的扩展。'), APP_NAME, { timeOut: 10000 }); return; }
  const names = can.map((x) => `「${x.name}」`).join('');
  const shared = can.filter((x) => isGlobal(x.id)).length;
  const note = shared ? t('其中 {n} 个是为所有用户安装的，删除后其他用户也不能用。', { n: shared }) : kept ? t('另外 {n} 个是为所有用户安装的，仅管理员可删除。', { n: kept }) : '';
  if (!(await confirmText(t('删除 {n} 个扩展？', { n: can.length }), `${names}　${t('将删除扩展文件，无法撤销。删除后页面会刷新。')}${note}`, t('删除')))) return;
  if (extBusy()) { if (!deletingPlugins.value) toast('info', t('正在更新或更改扩展，完成后再试'), APP_NAME); return; }
  deletingPlugins.value = true;
  const hook = async (id: string): Promise<void> => {
    try {
      const dir = `/scripts/extensions/third-party/${id}`;
      const m = await (await fetch(`${dir}/manifest.json`)).json();
      const fn = m?.hooks?.delete;
      if (fn && m.js) await Promise.race([(await import(/* @vite-ignore */ `${dir}/${m.js}`))[fn]?.(), new Promise((r) => { setTimeout(r, 5000); })]);
    } catch (e) { console.warn('[RedBird] delete hook', id, e); }
  };
  const failed: string[] = [];
  const gone: string[] = [];
  for (const x of can) {
    await hook(x.id);
    try {
      const res = await fetch('/api/extensions/delete', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ extensionName: x.id, global: isGlobal(x.id) }) });
      if (!res.ok) throw new Error(String(res.status));
      gone.push(x.id);
    } catch { failed.push(x.name); }
  }
  // 没删掉的先说清楚：刷新后提示就看不到了
  if (failed.length) await ctx().Popup?.show?.text?.(escHtml(t('没能删除：{names}', { names: failed.join(t('、')) })), escHtml(t('请再试一次，或在酒馆的「管理扩展程序」里删除。')));
  if (!gone.length) deletingPlugins.value = false;
  else { try { await after?.(gone); } catch (e) { console.warn('[RedBird] save switches', e); } await (await stModule('/script.js'))?.saveSettings?.(); location.reload(); }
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
