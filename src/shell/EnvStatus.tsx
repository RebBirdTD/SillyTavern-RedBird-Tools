/**
 * 这张卡配套环境的"需要注意"检查：世界书 / 预设 / 正则 / 脚本 / 插件里哪些没到位，以及一键修复。
 * 导航条上的「环境」按钮显示问题数；完整内容在「这张卡」页面里。
 */
import { computed, signal } from '@preact/signals';
import { t } from '../i18n/i18n';
import { currentCharacter, loaded, reloadChatSafe, saveSettings, type Any } from '../st/st';
import { archiveVersion, cardInfo, currentPresetName, importCardWorld } from '../tools/cards/cards';
import { enablePluginsAndReload, planFor } from '../tools/env/autoapply';
import { currentBookScopes } from '../tools/flow/capture';
import { buildEnvReport } from '../tools/env/env';
import { panelOpen } from '../ui/Panel';
import { chatTick } from './Shell';
import { openDrawers } from './drawers';
import { sourcesTick } from '../tools/sources';
import { cardGroup, setGroupAllowed, thTick } from '../tools/scripts/th';

/** Bumped after actions so the panel re-reads ST state. */
export const statusTick = signal(0);

export type Level = 'ok' | 'warn' | 'info';
export interface Line { level: Level; text: string; detail?: string; action?: { label: string; run: () => void | Promise<void> }; edit?: () => void }
interface Section { title: string; lines: Line[] }

/**
 * 这张卡带的 MVU 脚本在不在跑：卡的脚本允许运行、所在文件夹开着、脚本自己开着，三样都要。
 * 卡里没有 MVU 脚本时是 null。
 */
function mvuState(avatar: string): { running: boolean; why: string } | null {
  const g = cardGroup(avatar);
  if (!g) return null;
  const found = g.nodes.flatMap((n) => (n.type === 'folder' ? n.scripts.map((s) => ({ s, folderOn: n.enabled })) : [{ s: n, folderOn: true }]))
    .filter(({ s }) => /MagVarUpdate/i.test(s.content));
  if (!found.length) return null;
  if (!g.allowed) return { running: false, why: t('因为角色脚本未启用') };
  if (found.some(({ s, folderOn }) => folderOn && s.enabled)) return { running: true, why: t('随角色脚本一起运行') };
  const { s, folderOn } = found[0];
  return { running: false, why: folderOn ? t('因为脚本「{name}」已关闭', { name: s.name }) : t('因为脚本「{name}」所在的文件夹已关闭', { name: s.name }) };
}

/**
 * 状态变了就加一（换聊天、刷新状态、改了来源信息、酒馆面板开关）。工具箱按钮、状态栏、世界书按钮、
 * 角色档案都要用「这张卡的检查结果」，同一次变化里只算一遍，按这个数和卡来缓存。
 */
let genN = 0;
// 档案、绑定改了（archiveVersion）也要重算：不然在角色表里解绑后，「需要注意」还显示旧的
// 在工具箱里开关脚本（thTick）也算：MVU 那一行看的是脚本开没开
const envGen = computed(() => { void chatTick.value; void statusTick.value; void sourcesTick.value; void openDrawers.value; void archiveVersion.value; void thTick.value; return ++genN; });

function cached<T>(fn: (char: Any) => T): (char: Any) => T {
  let last: { gen: number; avatar: string; val: T } | null = null;
  return (char: Any) => {
    const gen = envGen.value;
    const avatar = String(char?.avatar ?? '');
    if (last && last.gen === gen && last.avatar === avatar) return last.val;
    const val = fn(char);
    last = { gen, avatar, val };
    return val;
  };
}

/** 给界面看的「这张卡现在和记住的比」：同一次变化里只算一遍（角色档案一次显示要用三次）。真要恢复、记住时照样现算。 */
export const envReportForView = cached(() => buildEnvReport());

/** planFor for display (status bar, world button); the real switch still calls planFor fresh. */
export const planForView = cached((char: Any) => planFor(char));

const buildSections = cached(buildSectionsNow);

function buildSectionsNow(char: Any): { sections: Section[]; issues: number } {
  const info = cardInfo(char);
  const scopes = currentBookScopes();
  const report = envReportForView(char);
  const plan = planForView(char);
  const sections: Section[] = [];
  const bump = () => { statusTick.value++; };

  // ---- 世界书
  const wb: Line[] = [];
  const w = info.world;
  if (w.state === 'ok') wb.push({ level: 'ok', text: t('「{name}」已加载', { name: w.name }), detail: t('绑在角色卡上，这张卡的所有存档都会自动用它') });
  else if (w.state === 'missing') {
    wb.push({ level: 'warn', text: t('找不到世界书「{name}」', { name: w.name }), detail: t('卡绑定了它，但它已经不在了'),
      action: info.world.embedded ? { label: t('从卡里导入'), run: async () => { await importCardWorld(info.avatar); bump(); } } : undefined });
  } else if (w.state === 'unbound') {
    wb.push({ level: 'warn', text: t('卡里自带的世界书还没导入'), detail: t('{n} 条@@条目', { n: String(w.embedded) }), action: { label: t('导入并绑定'), run: async () => { await importCardWorld(info.avatar); bump(); } } });
  } else wb.push({ level: 'info', text: t('这张卡没有绑定世界书') });
  for (const b of w.extra) wb.push({ level: 'ok', text: t('「{name}」已加载', { name: b }), detail: t('附加世界书，也绑在这张卡上') });
  for (const b of scopes.chat) wb.push({ level: 'ok', text: t('「{name}」已加载', { name: b }), detail: t('绑在当前这个聊天上') });
  for (const b of scopes.persona) wb.push({ level: 'info', text: `「${b}」`, detail: t('绑在你的用户人设上，所有卡都会用') });
  // 全局世界书开不开是设置，不是问题（本卡专用的进卡时已经换好），只列出来
  for (const b of scopes.global) wb.push({ level: 'info', text: t('全局世界书「{name}」开着', { name: b }) });
  sections.push({ title: t('世界书'), lines: wb });

  // ---- 预设
  const pr: Line[] = [];
  const cur = currentPresetName();
  pr.push({ level: 'info', text: `「${cur}」` });
  const presetRx = report.items.find((i) => i.id === 'rx:p');
  if (presetRx) pr.push({ level: 'info', text: presetRx.name, detail: t('预设自带的正则，跟着预设走') });
  sections.push({ title: t('预设'), lines: pr });

  // ---- 正则
  const rx: Line[] = [];
  if (info.regex.total) {
    rx.push(info.regex.allowed
      ? { level: 'ok', text: t('卡里的 {n} 条正则已允许运行', { n: info.regex.total }) }
      : { level: 'warn', text: t('卡里的 {n} 条正则还没允许运行', { n: info.regex.total }), detail: t('状态栏、界面美化这类效果不会出现'),
        action: { label: t('允许运行'), run: async () => {
          loaded.regexEngine?.allowScopedScripts?.(char);
          saveSettings();
          await reloadChatSafe();
        } } });
  } else rx.push({ level: 'info', text: t('这张卡没有自带正则') });
  for (const g of report.items.filter((i) => i.scope === 'global' && i.kind === 'regex' && i.enabled)) rx.push({ level: 'info', text: t('全局正则「{name}」开着', { name: g.name }), detail: g.detail });
  sections.push({ title: t('正则'), lines: rx });

  // ---- 脚本
  const sc: Line[] = [];
  if (info.scripts.total) {
    sc.push(info.scripts.enabled
      ? { level: 'ok', text: t('酒馆助手角色脚本 {n} 个已启用', { n: info.scripts.total }), detail: info.scripts.names.slice(0, 4).join(t('、')) }
      : { level: 'warn', text: t('这张卡的脚本还没允许运行'), detail: t('{n} 个@@脚本', { n: info.scripts.total }),
        action: { label: t('允许运行'), run: async () => { const g = cardGroup(info.avatar); if (g) await setGroupAllowed(g, true); bump(); } } });
    const mvu = mvuState(info.avatar);
    if (mvu) sc.push({ level: mvu.running ? 'ok' : 'warn', text: mvu.running ? t('MVU 变量正常更新') : t('MVU 变量不会更新'), detail: mvu.why });
  } else sc.push({ level: 'info', text: t('这张卡没有酒馆助手脚本') });
  sections.push({ title: t('脚本'), lines: sc });

  // ---- 插件
  const pl: Line[] = [];
  const disabled = plan.plugins.filter((p) => p.status === 'disabled');
  for (const p of plan.plugins) {
    pl.push({ level: 'warn', text: p.status === 'missing' ? t('扩展「{name}」未安装', { name: p.name }) : t('扩展「{name}」未启用', { name: p.name }) });
  }
  if (disabled.length) {
    pl.push({ level: 'info', text: t('启用 {n} 个扩展后要刷新页面', { n: disabled.length }), action: { label: t('启用并刷新'), run: () => enablePluginsAndReload(disabled.map((p) => p.id)) } });
  }
  if (!plan.plugins.length) pl.push({ level: 'ok', text: t('需要的扩展都已启用') });
  sections.push({ title: t('扩展'), lines: pl });

  const issues = sections.reduce((n, s) => n + s.lines.filter((l) => l.level === 'warn').length, 0);
  return { sections, issues };
}

export const LEVEL_ICON: Record<Level, string> = { ok: 'fa-circle-check', warn: 'fa-circle-exclamation', info: 'fa-circle-info' };

/** Only the lines that need attention, each with its fix when there is one. */
export function cardIssues(char: Any): { section: string; line: Line }[] {
  return buildSections(char).sections.flatMap((s) => s.lines.filter((l) => l.level === 'warn').map((line) => ({ section: s.title, line })));
}

/** The nav-bar chip; only for single characters (not groups / home). */
/** The nav-bar 工具箱 button; a dot tells when the current card's 角色档案 has something to look at. */
export function ToolboxButton() {
  void statusTick.value;
  void chatTick.value;
  const char = currentCharacter();
  const issues = char ? buildSections(char).issues : 0;
  // 只有图标：读屏用的名字和悬停提示是同一句，项数写在里面
  const label = issues ? t('聊天工具箱：角色档案里有 {n} 项需要注意', { n: issues }) : t('聊天工具箱：角色档案、花费明细、变量');
  return (
    <button
      type="button"
      class={`rbt-gbtn compact rbt-toolbox-btn ${panelOpen.value ? 'active' : ''}`}
      title={label}
      aria-label={label}
      onClick={() => { panelOpen.value = !panelOpen.value; }}
    >
      <i class="fa-solid fa-toolbox fa-fw" />
      {/* 打开后面板自己有标题，不重复写；窄了、手机上只留图标（见 CSS） */}
      {!panelOpen.value && <span class="rbt-tb-label">{t('工具箱')}</span>}
      {/* 写出几项，不只是一个点：手机上没有状态栏，这里是唯一能看到的地方 */}
      {issues > 0 && <span class="rbt-tb-count" aria-hidden="true">{issues}</span>}
    </button>
  );
}

export function refreshStatus(): void {
  statusTick.value++;
}
