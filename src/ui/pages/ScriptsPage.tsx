/**
 * 全局工具箱 › 脚本：酒馆助手的脚本在这里开关。
 *
 * 三个分段「全局 / 预设自带 / 角色卡自带」。全局：全局脚本。预设自带、角色卡自带：正在用的预设、正在聊的卡的脚本直接展开，
 * 最上面一个「允许运行」，下面是文件夹和脚本，各自一个开关；再下面列出其他带脚本的预设 / 卡，点进去是详情（详情里也有同一块）。
 * 编辑脚本内容、新建、导入还是去酒馆助手（「编辑脚本 ↗」）。
 */
import { signal } from '@preact/signals';
import { Fragment } from 'preact';
import { cardGroup, presetGroup, countRunning, countScripts, currentGroups, presetsWithScripts, cardsWithScripts, setGroupAllowed, setNodeEnabled, thInstalled, thTick, type ThGroup, type ThScript } from '../../tools/scripts/th';
import { thumbnailUrl } from '../../tools/cards/cards';
import { guessFrontend } from '../../tools/scripts/frontend';
import { Empty, NavRow, Tag, Toggle } from '../common';
import { ListRow, OwnerIcon, RowIcon, RowMore } from '../ListRow';
import { openScriptManager } from './GlobalPage';
import { Section } from './parts';
import { ScopePage } from './scope';
import { GLOBAL_TAB_LABELS, openDetail } from '../views';
import { t } from '../../i18n/i18n';

const KIND_TITLE = (g: ThGroup) => (g.kind === 'global' ? t('全局脚本') : g.kind === 'preset' ? t('当前预设：{name}', { name: g.label }) : t('正在聊的角色卡：{name}', { name: g.label }));
const KIND_HINT = (g: ThGroup) => (g.kind === 'global' ? t('酒馆助手（JS-Slash-Runner）的脚本，装了酒馆助手才会运行 · 所有聊天都运行') : g.kind === 'preset' ? t('使用此预设时运行') : t('与这个角色聊天时运行'));

/** 灰字：可能有前端 · 按钮「…」 · 脚本简介。前两样放最前面，简介再长也能看到。 */
function scriptSub(s: ThScript): string {
  const b = s.buttons;
  const [x, y, z] = b;
  const btn = !b.length ? '' : b.length === 1 ? t('按钮「{a}」', { a: x })
    : b.length === 2 ? t('按钮「{a}」「{b}」', { a: x, b: y })
      : b.length === 3 ? t('按钮「{a}」「{b}」「{c}」', { a: x, b: y, c: z })
        : t('按钮「{a}」「{b}」「{c}」 等 {n} 个', { a: x, b: y, c: z, n: b.length });
  return [guessFrontend(s.id, s.content) ? t('可能有前端') : '', btn, s.info].filter(Boolean).join(' · ');
}

/** 文件夹展开 / 收起，按「组 + 文件夹」记住。没点过的：里面超过 5 个脚本就先收起来。 */
const folderOpen = signal<Record<string, boolean>>({});
const FOLD_OVER = 5;

export function NodeRows({ g }: { g: ThGroup }) {
  const lead = <OwnerIcon kind={g.kind === 'character' ? 'card' : g.kind} avatar={g.key} />;
  // 不能改的（别的卡）开关是灰的
  const sw = (n: { id: string; name: string; enabled: boolean }) => <Toggle checked={n.enabled} disabled={!g.editable} onChange={(v) => { void setNodeEnabled(g, n.id, v); }} label={n.name} title={t('开 / 关「{name}」', { name: n.name })} />;
  const script = (s: ThScript, runs: boolean, nested?: boolean) => (
    <ListRow key={s.id} lead={lead} name={s.name} sub={scriptSub(s)} clamp nested={nested} off={!runs || !s.enabled}>{sw(s)}</ListRow>
  );
  return <div class="rbt-list">{g.nodes.map((n) => {
    if (n.type !== 'folder') return script(n, g.allowed);
    const k = `${g.kind}:${g.key}:${n.id}`;
    const open = folderOpen.value[k] ?? n.scripts.length <= FOLD_OVER;
    return <Fragment key={n.id}>
      <ListRow lead={<RowIcon icon={open ? 'fa-folder-open' : 'fa-folder'} />} name={n.name} sub={t('文件夹 · {n} 个脚本', { n: n.scripts.length })} off={!g.allowed || !n.enabled}>
        {n.scripts.length > 0 && <RowMore open={open} label={open ? t('收起「{name}」', { name: n.name }) : t('展开「{name}」', { name: n.name })} onClick={() => { folderOpen.value = { ...folderOpen.value, [k]: !open }; }} />}
        {sw(n)}
      </ListRow>
      {open && n.scripts.map((s) => script(s, g.allowed && n.enabled, true))}
    </Fragment>;
  })}</div>;
}

/** 「允许运行」是酒馆助手自己的安全开关：预设、角色卡里的脚本要玩家允许一次才跑。 */
const ALLOW: Record<ThGroup['kind'], [string, string]> = {
  global: [t('允许全局脚本运行'), t('关掉后，全局脚本都不运行。')],
  preset: [t('允许这个预设的脚本运行'), t('预设里的脚本是作者写的代码，酒馆助手要你允许后才会运行。')],
  character: [t('允许这张卡的脚本运行'), t('角色卡里的脚本是作者写的代码，酒馆助手要你允许后才会运行。')],
};

/** 一组脚本最上面的「允许运行」：一行字 + 开关，和下面每个脚本的开关同一个样子。 */
export function AllowRow({ g }: { g: ThGroup }) {
  return (
    <ListRow name={ALLOW[g.kind][0]} sub={ALLOW[g.kind][1]}>
      <Toggle checked={g.allowed} onChange={(v) => { void setGroupAllowed(g, v); }} label={ALLOW[g.kind][0]} title={ALLOW[g.kind][0]} />
    </ListRow>
  );
}

/** 一组脚本：最上面「允许运行」，下面是文件夹和脚本；右上角「编辑脚本 ↗」去酒馆助手。预设详情、角色档案里也用这一块。 */
export function ScriptGroupSection({ g, title, hint }: { g: ThGroup; title?: string; hint?: string }) {
  const total = countScripts(g.nodes);
  const running = countRunning(g.nodes, g.allowed);
  return (
    <Section title={title ?? KIND_TITLE(g)} hint={hint ?? `${KIND_HINT(g)}${total ? ` · ${t('{running} / {total} 个在运行', { running, total })}` : ''}`} actions={
      // 别的卡：酒馆助手只能编辑正在聊的卡，所以不放「编辑」
      g.editable ? <button type="button" class="rbt-btn rbt-btn-small" title={t('在酒馆助手里编辑、新建或导入脚本')} onClick={openScriptManager}>{t('编辑脚本')} <i class="fa-solid fa-arrow-up-right-from-square" /></button> : undefined
    }>
      {total === 0 ? <small class="rbt-muted">{t('没有脚本。')}</small> : <>
        <AllowRow g={g} />
        {!g.editable && <small class="rbt-muted">{t('打开这张角色卡后，可开关单个脚本。')}</small>}
        <NodeRows g={g} />
      </>}
    </Section>
  );
}

export function ScriptsPage() {
  void thTick.value;
  if (!thInstalled()) {
    return (
      <Empty>
        {t('未安装酒馆助手（JS-Slash-Runner）。')}
        <br />
        <a href="https://github.com/N0VI028/JS-Slash-Runner" target="_blank" rel="noopener noreferrer">{t('查看酒馆助手 ↗')}</a>
      </Empty>
    );
  }
  const groups = currentGroups();
  const presets = presetsWithScripts();
  const cards = cardsWithScripts();
  const back = GLOBAL_TAB_LABELS.scripts;
  const cur = (kind: ThGroup['kind']) => groups.find((g) => g.kind === kind && countScripts(g.nodes) > 0);
  const glob = groups.find((g) => g.kind === 'global')!;
  const curPreset = cur('preset'), curCard = cur('character');
  const runHint = (g: ThGroup, pre = '') => { const n = countScripts(g.nodes); return [pre, n ? t('{n} 个脚本里 {running} 个正在运行', { n, running: countRunning(g.nodes, g.allowed) }) : ''].filter(Boolean).join(' · '); };
  // 正在用的预设、正在聊的卡排第一；它们的脚本直接展开在上面，别的点进去看
  const otherPresets = presets.filter((p) => p.name !== curPreset?.key);
  const otherCards = cards.filter((c) => c.avatar !== curCard?.key);
  return (
    <ScopePage id="scripts" lead={t('这里管的是酒馆助手脚本。')} nowCount={countScripts(glob.nodes)} presetCount={presets.length} cardCount={cards.length}
      now={<ScriptGroupSection g={glob} hint={runHint(glob, t('所有聊天都会运行'))} />}
      presets={<>
        {curPreset && <ScriptGroupSection g={curPreset} hint={runHint(curPreset)} />}
        <Section title={curPreset ? t('其他含脚本的预设') : t('含脚本的预设')} hint={t('不用换预设，点进去就能开关')}>
          {otherPresets.map((p) => (
            <NavRow key={p.name} title={p.name} sub={t('{n} 个脚本', { n: p.count })} trailing={!p.allowed ? <Tag tone="bad">{t('未允许运行')}</Tag> : undefined}
              onClick={() => openDetail({ kind: 'preset', name: p.name }, back, 'tab:scripts')} />
          ))}
          {!otherPresets.length && <small class="rbt-muted">{curPreset ? t('没有其他含脚本的预设。') : t('暂无含脚本的预设。')}</small>}
        </Section>
      </>}
      cards={<>
        {curCard && <ScriptGroupSection g={curCard} hint={runHint(curCard)} />}
        <Section title={curCard ? t('其他含脚本的角色卡') : t('含脚本的角色卡')} hint={t('和对应的角色聊天时运行')}>
          {otherCards.map((c) => (
            <NavRow key={c.avatar} img={thumbnailUrl(c.avatar)} title={c.name} sub={t('{n} 个脚本', { n: c.count })} trailing={!c.allowed ? <Tag tone="bad">{t('未允许运行')}</Tag> : undefined}
              onClick={() => openDetail({ kind: 'card', avatar: c.avatar }, back, t('脚本'))} />
          ))}
          {!otherCards.length && <small class="rbt-muted">{curCard ? t('没有其他含脚本的角色卡。') : t('暂无含脚本的角色卡。')}</small>}
        </Section>
      </>}
    />
  );
}

/** 这个预设带几个脚本（没装酒馆助手是 0） */
export const presetScriptCount = (name: string): number => { void thTick.value; return thInstalled() ? countScripts(presetGroup(name).nodes) : 0; };
/** 预设详情里用：这个预设带的脚本（没有就不显示）。不用先换到这个预设也能开关。 */
export function PresetScriptsSection({ name }: { name: string }) {
  void thTick.value;
  if (!thInstalled()) return null;
  const g = presetGroup(name);
  if (!countScripts(g.nodes)) return null;
  return <ScriptGroupSection g={g} title={t('预设脚本')} />;
}

