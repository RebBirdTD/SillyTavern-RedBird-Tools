/**
 * 全局工具箱各标签共用的零件：一行开关、全局正则列表、加全局世界书、切预设、插件开关。
 */
import { SideRow } from '../SidePanel';
import { isPhone } from '../Menu';
import { useState } from 'preact/hooks';
import { APP_NAME, toast } from '../../st/st';
import { archiveVersion, currentPresetName, presetNames, worldNames } from '../../tools/cards/cards';
import { setGlobalPreset } from '../../preset/leave';
import { bookOwners, globalValue, heldByCard, keepForOwner, setGlobal, trueGlobalWorlds } from '../../tools/env/setup';
import { currentBookScopes } from '../../tools/flow/capture';
import { openDrawer } from '../../shell/drawers';
import { refreshEnv, type EnvItem, type EnvSubItem } from '../../tools/env/env';
import { CheckMark, Empty, Tag, Toggle } from '../common';
import { ListRow } from '../ListRow';
import { Popup, Select, type Opt } from './setupParts';
import { extensionItems } from '../../ext/blocks';
import { findScript, ownerOf, type RxScope } from '../../ext/regex';
import { extMode, ownPanel, rxSheet, showExtension, showRegexPanel } from '../../ext/state';
import type { ComponentChildren } from 'preact';
import { t } from '../../i18n/i18n';
import { SearchBox } from '../Field';
import { Btn, IconBtn } from '../Btn';

const KIND_LABEL: Record<EnvItem['kind'], string> = {
  worldbook: t('世界书'), regex: t('正则'), script: t('脚本@@类型'), extension: t('插件@@类型'), preset: t('预设'),
};

/** Where to edit what a row shows: one regex → its editor; a group of regex → that list; scripts → 酒馆助手. */
function editFor(item: EnvItem) {
  if (item.kind === 'regex' && item.id.startsWith('rx:g:')) return <EditButton title={t('编辑这条正则')} onClick={() => editRegex('global', item.id.slice(5))} />;
  if (item.kind === 'regex' && item.id === 'rx:p') return <EditButton title={t('在正则面板里编辑预设的正则')} onClick={() => openRegexManager('preset')} />;
  if (item.kind === 'regex' && item.id === 'rx:c') return <EditButton title={t('在正则面板里编辑这张卡的正则')} onClick={() => openRegexManager('scoped')} />;
  if (item.kind === 'script') return <EditButton title={t('在酒馆助手里编辑脚本')} onClick={openScriptManager} />;
  return null;
}

/**
 * 一行：种类、名字、灰字、编辑、开关。`more` 给了的话（全局正则那种只有一个种类的列表），
 * 不写种类、不放编辑，编辑和别的操作都在行尾的 ⋯ 里。
 */
export function ItemRow({ item, action, more }: { item: EnvItem; action?: ComponentChildren; more?: ComponentChildren }) {
  const [busy, setBusy] = useState(false);
  const onToggle = async (on: boolean) => {
    if (!item.toggle) return;
    setBusy(true);
    try { await item.toggle(on); } finally { setBusy(false); refreshEnv(); }
  };
  const body = (
    // 带「⋯」的一行（全局正则）：开关放在名字左边，和插件那一行一样，一眼看出开关的是哪一条
    <div class={`rbt-env-item ${item.enabled ? '' : 'off'} ${more ? 'rbt-toggle-first' : ''}`}>
      {!more && <Tag>{KIND_LABEL[item.kind]}</Tag>}
      {more ? (
        <span class="rbt-env-main"><span class="rbt-env-name">{item.name}</span>{item.detail && <small class="rbt-muted">{item.detail}</small>}</span>
      ) : (
        <>
          <span class="rbt-env-name">{item.name}</span>
          {item.detail && <small class="rbt-muted">{item.detail}</small>}
        </>
      )}
      {action}
      {!more && editFor(item)}
      {item.toggle && (
        <span class="rbt-env-toggle">
          {busy && <small class="rbt-muted">…</small>}
          <Toggle checked={item.enabled} onChange={onToggle} title={t('点击开 / 关')} />
        </span>
      )}
      {more}
    </div>
  );
  if (item.subItems?.length) {
    return (
      <details class="rbt-env-details">
        <summary>{body}</summary>
        <SubItemList items={item.subItems} groupOff={!item.enabled} scope={item.scope === 'preset' ? 'preset' : item.scope === 'character' ? 'card' : 'global'} />
      </details>
    );
  }
  if (!item.children?.length) return body;
  return (
    <details class="rbt-env-details">
      <summary>{body}</summary>
      <div class="rbt-env-children">{item.children.map((c, i) => <div key={i}>{c}</div>)}</div>
    </details>
  );
}

function SubItemRow({ sub, scope }: { sub: EnvSubItem; scope: RxScope }) {
  const [busy, setBusy] = useState(false);
  const onToggle = async (on: boolean) => {
    if (busy) return; // 不把开关变灰：变灰会让键盘焦点跑掉
    setBusy(true);
    try { await sub.toggle(on); } finally { setBusy(false); refreshEnv(); }
  };
  return (
    <ListRow name={sub.name} sub={sub.detail} off={!sub.enabled}>
      <Toggle checked={sub.enabled} onChange={onToggle} label={sub.name} title={t('点击开 / 关这一条')} />
      <IconBtn fill small icon="fa-pen" label={t('编辑这条正则')} onClick={() => editRegex(scope, sub.id)} />
    </ListRow>
  );
}

export function SubItemList({ items, groupOff, scope }: { items: EnvSubItem[]; groupOff: boolean; /** 这些正则是谁的 */ scope: RxScope }) {
  const [filter, setFilter] = useState('');
  const [onlyOn, setOnlyOn] = useState(false);
  const shown = items.filter((s) => (!filter || s.name.includes(filter)) && (!onlyOn || s.enabled));
  return (
    <div class="rbt-sub-list">
      {groupOff && <div class="rbt-hint">{t('上面的总开关关着，所以下面这些都不会运行。')}</div>}
      {items.length > 10 && (
        <div class="rbt-sub-tools">
          <SearchBox placeholder={t('搜索正则')} value={filter} onInput={setFilter} />
          <label class="rbt-check-row rbt-check-inline"><CheckMark checked={onlyOn} onChange={setOnlyOn} /><span class="rbt-check-text"><span>{t('只看开着的')}</span></span></label>
        </div>
      )}
      {shown.map((s) => <SubItemRow key={s.id} sub={s} scope={scope} />)}
      {!shown.length && <Empty>{t('没有符合的正则')}</Empty>}
    </div>
  );
}

/** Open ST's own regex manager (create / edit / import) inside the 扩展·正则 panel. */
/** Open an extension's section in 扩展 (expand it and scroll to it). */
function openExtensionSection(selector: string | HTMLElement, then?: (box: HTMLElement) => void): void {
  openDrawer('extensions');
  setTimeout(() => {
    const box = typeof selector === 'string' ? document.querySelector<HTMLElement>(selector) : selector;
    if (!box) return;
    const content = box.querySelector<HTMLElement>('.inline-drawer-content');
    if (content && getComputedStyle(content).display === 'none') box.querySelector<HTMLElement>('.inline-drawer-toggle')?.click();
    // 面板的标题栏钉在顶上：滚到它下面，不然这块的标题被挡住
    const head = document.querySelector<HTMLElement>('#rm_extensions_block > .rbt-sheet-head');
    box.style.scrollMarginTop = `${(head?.offsetHeight ?? 0) + 8}px`;
    box.scrollIntoView({ block: 'start' });
    then?.(box);
  }, 350);
}

/** 正则面板；`list` 指定看全局 / 这张卡 / 预设哪一组。换成原版界面的，打开酒馆自己的。 */
export function openRegexManager(list?: 'global' | 'scoped' | 'preset'): void {
  if (ownPanel()) { showRegexPanel(list === 'scoped' ? 'card' : list); return; }
  const id = list === 'scoped' ? '#saved_scoped_scripts' : list === 'preset' ? '#saved_preset_scripts' : list === 'global' ? '#saved_regex_scripts' : '';
  openExtensionSection('.regex_settings', () => { if (id) document.querySelector<HTMLElement>(id)?.scrollIntoView({ block: 'start' }); });
}

/** 编辑一条正则：盖在现在的页面上，关掉回到原处。换成原版界面的，用酒馆自己的编辑窗口。 */
export function editRegex(scope: RxScope, id: string): void {
  if (extMode.value === 'red' && findScript(scope, id)) { rxSheet.value = { scope, id, owner: ownerOf(scope) }; return; }
  const list = { global: '#saved_regex_scripts', card: '#saved_scoped_scripts', preset: '#saved_preset_scripts' }[scope];
  const btn = document.querySelector<HTMLElement>(`${list} [id="${CSS.escape(id)}"] .edit_existing_regex`);
  if (btn) { btn.click(); return; }
  openRegexManager();
}

/** 打开某个扩展的设置，selector 是它在酒馆扩展面板里的那一块 */
export function openExtensionBox(selector: string): void {
  const el = document.querySelector<HTMLElement>(selector);
  const own = el && ownPanel() && extensionItems().find((x) => x.blocks.includes(el));
  if (own) showExtension(own.key);
  else openExtensionSection(selector);
}

/** 酒馆助手的面板（脚本库在里面）。 */
export function openScriptManager(): void {
  openExtensionBox('#tavern_helper');
}

/** A small ✎ button for a row: opens the right editor. */
export function EditButton({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <IconBtn class="rbt-row-edit" icon="fa-pen" label={title} onClick={(e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); onClick(); }} />
  );
}

/**
 * 全局世界书：真正的全局（正在聊的卡单独停用的也算开着）。别的卡的书被开成了全局，
 * 给一个「只给「X」用」：从全局拿掉，书留在那张卡上。
 */
export function GlobalWorldList({ onOpen }: { /** 点书名：打开这本书 */ onOpen: (name: string) => void }) {
  void archiveVersion.value;
  const books = trueGlobalWorlds().sort((x, y) => x.localeCompare(y, 'zh-Hans-CN'));
  const owners = bookOwners('');
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); } finally { setBusy(false); refreshEnv(); } };
  // 拿掉：这一行直接没了，所以给一条能撤销的提示。别的卡的书拿掉后只在那张卡里启用（各卡关于它的记录一起清掉）
  const remove = (w: string, owner?: string) => run(async () => {
    const undo = owner ? await keepForOwner(w) : (await setGlobal(`w:${w}`, false), () => setGlobal(`w:${w}`, true));
    const text = owner ? t('「{w}」不再是全局的，只在「{owner}」里启用。点这里撤销。', { w, owner }) : t('「{w}」不再是全局世界书，书还在。点这里撤销。', { w });
    toast('success', text, APP_NAME, { onclick: () => { void run(undo); }, timeOut: 8000 });
  });
  return (
    <div class={`rbt-side-tools rbt-side-rows rbt-grows ${isPhone() ? 'rbt-phone' : ''}`}>
      {!books.length && <Empty>{t('暂无全局世界书。')}</Empty>}
      {books.map((w) => {
        const owner = owners.get(w);
        return (
          <SideRow key={w} id={w} name={w} sub={owner && t('角色卡「{owner}」的书', { owner })} onClick={() => onOpen(w)}
            end={<>
              <EditButton title={t('编辑')} onClick={() => onOpen(w)} />
              <IconBtn class="rbt-row-edit" icon="fa-xmark" disabled={busy} label={t('从全局里拿掉（书不会删）')} onClick={() => { void remove(w, owner); }} />
            </>} />
        );
      })}
      <AddGlobalWorld empty={!books.length} />
    </div>
  );
}

/**
 * 全局世界书列表最下面的一行「添加全局世界书」：点开是能搜的列表，列着所有的书，已经是全局的打着勾。
 * 点一本就加上或拿掉，列表不关，可以接着点。
 * empty：一本都没有时是一个按钮，居中放在小鸟和「暂无」下面，合成一组。
 */
function AddGlobalWorld({ empty }: { empty: boolean }) {
  void archiveVersion.value;
  const global = new Set(trueGlobalWorlds());
  const scopes = currentBookScopes();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // 先复制再排：worldNames() 给的就是酒馆自己的名单，在原地排会让书和它的序号对不上
  const names = [...worldNames()].sort((x, y) => x.localeCompare(y, 'zh-Hans-CN'));
  if (!names.length) return null;
  const flip = async (name: string) => {
    if (busy) return;
    setBusy(true);
    try { await setGlobal(`w:${name}`, !global.has(name)); } finally { setBusy(false); refreshEnv(); }
  };
  const options: Opt[] = open ? names.map((w) => ({ key: w, title: w, selected: global.has(w), sub: scopes.character.has(w) ? t('已绑定当前角色卡') : undefined, onPick: () => { void flip(w); } })) : [];
  return (
    <Popup title={t('全局世界书')} placeholder={t('搜世界书')} open={open} onClose={() => setOpen(false)} options={options} folders="world" cls={`rbt-gadd${empty ? ' empty' : ''}`}>
      {empty
        ? <Btn aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('添加全局世界书')}</Btn>
        : <button type="button" class="rbt-gadd-row" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('添加全局世界书')}</button>}
    </Popup>
  );
}

/** 全局预设：始终显示、修改全局的那个。正在聊的卡用自己的预设时，改了等离开这张卡再换上。 */
/** button：只是一个「切换」按钮（选中的预设已经写在旁边）。「这张卡用自己的预设」那句提醒由 PresetHeldNote 另外显示 */
export function PresetPicker({ button }: { button?: boolean } = {}) {
  void archiveVersion.value;
  const names = presetNames();
  const cur = currentPresetName();
  const global = String(globalValue('preset') ?? cur);
  const held = heldByCard('preset');
  const [busy, setBusy] = useState(false);
  const pick = (
      <Select folders="preset" title={t('全局预设')} value={global} disabled={busy} button={button ? t('切换') : undefined} end={button}
        options={[...(names.includes(global) ? [] : [global]), ...names].map((n) => ({ value: n, label: n }))}
        onChange={async (name) => {
          if (!name) return;
          setBusy(true);
          try { await setGlobalPreset(name); } finally { setBusy(false); refreshEnv(); }
        }} />
  );
  if (button) return pick;
  return (
    <>
    <div class="rbt-form-row">{pick}</div>
    {held && cur !== global && <small class="rbt-muted">{t('「{held}」用自己的「{cur}」。在这里换的全局预设，离开这张卡后生效。', { held, cur })}</small>}
    </>
  );
}

/** 正在聊的卡用自己的预设时的提醒：在这里换的全局预设，离开这张卡后才生效 */
export function PresetHeldNote() {
  void archiveVersion.value;
  const cur = currentPresetName();
  const global = String(globalValue('preset') ?? cur);
  const held = heldByCard('preset');
  return held && cur !== global ? <small class="rbt-muted">{t('「{held}」用自己的「{cur}」。在这里换的全局预设，离开这张卡后生效。', { held, cur })}</small> : null;
}
