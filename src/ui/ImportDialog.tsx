/**
 * 导入窗口。按用户看到它时依次想知道的事情排层级：
 * 1. 这是什么（真实名字 + 类型，角色卡带头像）——最醒目；
 * 2. 会不会导入（跳过的：提醒和「仍然导入」放在同一个提醒块里）；
 * 3. 和别的文件的关系（一起发布的世界书、预设、重复的 JSON 挂在那张卡下面）；
 * 4. 导入后做什么（勾选项）；
 * 5. 来源：作者、链接、备注——一次发布通常同一个作者和帖子，所以整批只填一次，默认收起；
 * 6. 文件名——最弱的一行小灰字。
 * 都不勾、不填，就是普通导入。
 */
import { LOOK_COPY } from './copy';
import { t } from '../i18n/i18n';
import { signal } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { normalizeUrl } from '../core/cards';
import { toast } from '../st/st';
import { archiveVersion, thumbnailUrl } from '../tools/cards/cards';
import { backupCards, pruneCardBackups } from '../tools/cards/cardBackups';
import { cardBaseName } from '../core/cardFile';
import { importHooks } from '../tools/importHooks';
import { Select } from './pages/setupParts';
import { KIND_LABEL, KIND_TAB, markSameName, prepareImport, runImport, type CardTarget, type ImportItem } from '../tools/importer';
import { refreshStatus } from '../shell/EnvStatus';
import { importCharacterUrl, lastChatText, listCharacters, type CharItem } from '../shell/characters';
import { CheckMark, CheckRow, useBatch } from './common';
import { TitleBar } from './TitleBar';
import { loadThemes } from '../look/look';
import { setGlobalTab, sheetOpen } from './views';
import { LongField } from './LongField';

const draft = signal<ImportItem[] | null>(null);
/** The window is open on its first step: nothing picked yet. */
const picking = signal(false);
/** Files are being dragged over the first step's drop area. */
const over = signal(false);
/** 从首页卡片菜单进来的「更新角色卡」：正在更新的那张。空的就是普通导入 */
const updating = signal<CardTarget | null>(null);
/** 「更新哪张卡」开着：给哪个文件选。空的是没开 */
const choosing = signal<File | null>(null);

/** 酒馆里已有的卡，最近聊过的在前。同名的几张用「11/18 添加 · 3 天前聊过」分清。 */
const asTarget = (c: CharItem): CardTarget => ({ avatar: c.ref, name: c.name, thumb: c.thumb, label: [c.addedLabel, lastChatText(c.lastChat)].filter(Boolean).join(' · ') });
const existingCards = (): CardTarget[] => listCharacters().filter((c) => c.kind === 'character').sort((a, b) => b.lastChat - a.lastChat).map(asTarget);

const prepare = async (files: File[]) => markSameName(await prepareImport(files), existingCards());

/** Open the import window. With no files it starts on the drop area / file picker. */
export async function openImport(files: File[] = []): Promise<void> {
  if (!files.length) { picking.value = true; return; }
  const mine = ++session;
  reading.value = false;
  const list = await prepare(files);
  if (mine !== session || importing.value) return;
  updating.value = null;
  draft.value = oneEach(list);
  picking.value = false;
}

/** 首页卡片菜单的「更新角色卡」：选一个文件，核对以后更新这一张，不看名字。要在点击时直接调用，不然浏览器不给选文件。 */
export function openCardUpdate(card: CharItem): void {
  const target = asTarget(card);
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = CARD_ACCEPT;
  input.style.display = 'none';
  // 放进页面里再点：有的手机浏览器会回收没放进页面的输入框，选完没反应
  document.getElementById('rbt-card-file')?.remove();
  input.id = 'rbt-card-file';
  input.onchange = () => { const file = input.files?.[0]; input.remove(); if (file) void readUpdate(file, target); };
  document.body.append(input);
  input.click();
}

/** 正在读「更新角色卡」选的文件：读完前不能点「更新」，不然更新的是上一个文件 */
const reading = signal(false);
let session = 0;
async function readUpdate(file: File, target: CardTarget): Promise<void> {
  const mine = ++session;
  reading.value = true;
  let it: ImportItem;
  try { [it] = await prepareImport([file]); } finally { if (mine === session) reading.value = false; }
  // 读的时候关了窗口，或者又选了别的
  if (mine !== session || importing.value) return;
  if (it.kind !== 'character') { toast('error', t('「{file}」不是角色卡。请选 PNG 或 JSON 角色卡。', { file: file.name }), t('更新角色卡')); return; }
  draft.value = [{ ...it, replace: target.avatar, target }];
  updating.value = target;
  picking.value = false;
}

/**
 * 确认这一步再加文件：和已有的合成一批重新认一遍（一起发布的关系要整批看），已经选好的不丢。
 * 同一个文件选两次只算一次。关系变了的文件（比如新加了一张卡）用新的建议。
 */
let adding: Promise<void> = Promise.resolve();
const addFiles = (files: File[]): Promise<void> => { const mine = session; return (adding = adding.then(() => mergeFiles(files, mine)).catch((e) => console.warn('[RedBird] add files', e))); };
async function mergeFiles(files: File[], mine: number): Promise<void> {
  const old = draft.value;
  // 排队的时候关了窗口又开了新的：不加进新的那批
  if (mine !== session || !old || updating.value) return;
  const same = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
  const fresh = files.filter((f) => !old.some((it) => same(it.file, f)));
  if (!fresh.length) return;
  const all = await prepare([...old.map((it) => it.file), ...fresh]);
  // 认文件的时候可能又改了勾选，或者关了窗口、已经开始导入：按现在的来
  if (mine !== session || !draft.value || importing.value) return;
  const prev = new Map(draft.value.map((it) => [it.file, it]));
  draft.value = all.map((it) => {
    const p = prev.get(it.file);
    if (!p) return it;
    return {
      ...it,
      ...(p.forTheme === it.forTheme ? { activate: p.activate } : {}),
      ...(p.dupOf === it.dupOf ? { skip: p.skip } : {}),
      ...(p.toCard !== undefined && it.toCard !== undefined ? { toCard: p.toCard } : {}),
      // 自己选过更新哪张的，照旧；按名字认出来的，那张还在才照旧
      ...(p.target ? { sameName: undefined, replace: p.replace, target: p.target }
        : p.sameName && (!p.replace || it.sameName?.some((c) => c.avatar === p.replace)) ? { replace: p.replace } : {}),
    };
  });
  draft.value = oneEach(draft.value);
}

/** 一张旧卡只能由一个文件更新：`keep`（刚改的那个）优先，其次是排在前面的。让出来的另存一张。 */
function oneEach(list: ImportItem[], keep?: File): ImportItem[] {
  const used = new Set(list.filter((i) => i.file === keep && !i.skip && i.replace).map((i) => i.replace!));
  return list.map((i) => {
    if (!i.replace || i.skip || i.file === keep) return i;
    if (used.has(i.replace)) return { ...i, replace: '', target: undefined };
    used.add(i.replace);
    return i;
  });
}

/** 正在导入：这时不能再改勾选、加文件 */
const importing = signal(false);

/** True while the import window is open (either step). */
export const importOpen = (): boolean => picking.value || !!draft.value;

function closeImport(): void {
  session++;
  reading.value = false;
  draft.value = null;
  updating.value = null;
  choosing.value = null;
  picking.value = false;
  over.value = false;
}

const CARD_ACCEPT = '.json,.png,.charx,.byaf,.yaml,.yml';
export const IMPORT_ACCEPT = '.json,.settings,.lorebook,.png,.charx,.byaf,.yaml,.yml';
const canDrag = (): boolean => !window.matchMedia?.('(pointer: coarse)').matches;
const hasFiles = (e: DragEvent): boolean => [...(e.dataTransfer?.types ?? [])].includes('Files');

/**
 * Drops on the import window (and its backdrop) never reach ST's page-wide handler,
 * which would import everything as a character. First step: take the files. Second step: add them to the batch.
 */
const dropHandlers = {
  onDragOver: (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    if (picking.value) over.value = true;
  },
  onDragLeave: (e: DragEvent) => { if (!e.relatedTarget || !(e.currentTarget as Node).contains(e.relatedTarget as Node)) over.value = false; },
  onDrop: (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    over.value = false;
    const files = [...(e.dataTransfer?.files ?? [])];
    // 「更新角色卡」和「更新哪张卡」里不收拖进来的文件
    if (importing.value || updating.value || choosing.value) return;
    void (picking.value ? openImport(files) : addFiles(files));
  },
};

const KINDS: { label: string; icon: string }[] = [
  { label: t('角色卡'), icon: 'fa-user' }, { label: t('预设'), icon: 'fa-sliders' }, { label: t('世界书'), icon: 'fa-book' },
  { label: t('正则'), icon: 'fa-code' }, { label: t('美化'), icon: 'fa-palette' }, { label: t('酒馆助手脚本'), icon: 'fa-scroll' },
];

/** First step: one big drop area that is also the file picker. */
function PickStep() {
  const ref = useRef<HTMLInputElement>(null);
  const drag = canDrag();
  const pick = () => ref.current?.click();
  return (
    <>
      <div class="rbt-sheet-backdrop rbt-imp-backdrop" onMouseDown={closeImport} {...dropHandlers} />
      <section class="rbt-sheet rbt-scope rbt-imp rbt-imp-pick" role="dialog" aria-label={t('导入文件')} {...dropHandlers}>
        <TitleBar class="rbt-sheet-bar" icon="fa-file-import" title={t('导入文件')} onClose={closeImport} />
        <div class="rbt-sheet-body">
          <div class={`rbt-imp-drop ${over.value ? 'over' : ''}`} onClick={pick}>
            <i class="fa-solid fa-arrow-up-from-bracket rbt-imp-drop-ico" />
            {drag && <b>{over.value ? t('松开鼠标，开始导入') : t('把文件拖到这里')}</b>}
            <button type="button" class="rbt-btn rbt-btn-primary" onClick={(e) => { e.stopPropagation(); pick(); }}>{t('选择文件')}</button>
            <small>{t('可以多选。工具箱会识别每个文件的类型。')}</small>
          </div>
          <div class="rbt-imp-kinds">
            <span>{t('支持')}</span>
            {KINDS.map((k) => <span key={k.label} class="rbt-imp-kind"><i class={`fa-solid ${k.icon} fa-fw`} />{k.label}</span>)}
          </div>
          <input ref={ref} type="file" multiple accept={IMPORT_ACCEPT} style={{ display: 'none' }} onChange={(e) => {
            const input = e.currentTarget as HTMLInputElement;
            const files = [...(input.files ?? [])];
            input.value = '';
            void openImport(files);
          }} />
        </div>
        <footer class="rbt-imp-foot">
          <button type="button" class="rbt-linkbtn" onClick={() => { closeImport(); importCharacterUrl(); }}>
            <i class="fa-solid fa-link fa-fw" /> {t('从链接导入角色卡')}
          </button>
        </footer>
      </section>
    </>
  );
}

/** 确认这一步的「添加文件」：选完的文件并进这一批。电脑上也可以直接拖到窗口上。 */
function AddFiles({ disabled }: { disabled: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" class="rbt-imp-add" disabled={disabled} onClick={() => ref.current?.click()}>
        <i class="fa-solid fa-plus fa-fw" /> {t('添加文件')}
      </button>
      <input ref={ref} type="file" multiple accept={IMPORT_ACCEPT} style={{ display: 'none' }} onChange={(e) => {
        const input = e.currentTarget as HTMLInputElement;
        const files = [...(input.files ?? [])];
        input.value = '';
        void addFiles(files);
      }} />
    </>
  );
}

const KIND_ICON: Record<ImportItem['kind'], string> = {
  character: 'fa-user', preset: 'fa-sliders', world: 'fa-book', regex: 'fa-code', theme: 'fa-palette', script: 'fa-scroll', unknown: 'fa-file-circle-question',
};

/** 「导入后」的选项。名字自己就说清楚，不靠上面的小标题。 */
const ACTIVATE: Partial<Record<ImportItem['kind'], { label: string; detail?: string }>> = {
  preset: { label: t('导入后换成这个预设') },
  world: { label: t('导入后作为全局世界书打开'), detail: t('对所有卡生效') },
  character: { label: t('导入后打开') },
  theme: { label: t('设为全局美化'), detail: LOOK_COPY.importTurnsOff },
  script: { label: t('导入后马上运行'), detail: t('所有聊天都会运行。不勾就先关着，以后在「全局工具箱 › 脚本」里打开') },
};

/** 第二层：类型 + 关键事实，一行。 */
function facts(it: ImportItem): string {
  const k = KIND_LABEL[it.kind];
  if (it.kind === 'character' && it.card) return [it.card.bookEntries ? t('世界书 {n} 条', { n: it.card.bookEntries }) : '', it.card.regexCount ? t('正则 {n} 条', { n: it.card.regexCount }) : ''].filter(Boolean).join(' · ') || k;
  if (it.kind === 'world' && it.entries !== undefined) return t('{kind} · {n} 条', { kind: k, n: it.entries });
  if (it.kind === 'regex') return it.entries ? t('{kind} · {n} 条 · 导入时酒馆会问放到哪里', { kind: k, n: it.entries }) : t('{kind} · 导入时酒馆会问放到哪里', { kind: k });
  if (it.kind === 'theme') return t('{kind} · 以后也能在「用户设置 › 界面主题」里换', { kind: k });
  if (it.kind === 'script') return it.entries ? t('{kind} · {n} 个 · 放进全局脚本', { kind: k, n: it.entries }) : t('{kind} · 放进全局脚本', { kind: k });
  return k;
}

/** 一次只缩一张：几十张立绘同时解开，手机内存不够。 */
let shrinking: Promise<unknown> = Promise.resolve();
async function smallPicture(file: File): Promise<string | null> {
  let bmp: ImageBitmap | undefined;
  try {
    // 有的浏览器不认缩小的参数：先整张解开，画完马上放掉
    bmp = await createImageBitmap(file, { resizeWidth: 160, resizeQuality: 'medium' }).catch(() => createImageBitmap(file));
    const cv = document.createElement('canvas');
    cv.width = 160; cv.height = Math.max(1, Math.round(160 * bmp.height / bmp.width));
    cv.getContext('2d')!.drawImage(bmp, 0, 0, cv.width, cv.height);
    const blob = await new Promise<Blob | null>((ok) => cv.toBlob(ok));
    if (blob) return URL.createObjectURL(blob);
  } catch { /* 缩不了就只显示图标：几十张原图会占满手机内存 */ } finally { bmp?.close(); }
  return null;
}

/** 角色卡 PNG 的头像，缩小过的。 */
function useThumb(it: ImportItem): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (it.kind !== 'character' || !/\.png$/i.test(it.file.name)) { setUrl(null); return; }
    let gone = false;
    let made: string | null = null;
    shrinking = shrinking.then(async () => {
      if (gone) return;
      made = await smallPicture(it.file);
      if (!gone) setUrl(made); else if (made) URL.revokeObjectURL(made);
    });
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [it.file, it.kind]);
  return url;
}

function Picture({ it }: { it: ImportItem }) {
  const thumb = useThumb(it);
  return thumb ? <img class="rbt-imp-thumb" src={thumb} alt="" /> : <span class="rbt-imp-ico"><i class={`fa-solid ${KIND_ICON[it.kind]}`} /></span>;
}

function Item({ it, onChange, cardName, nested, children }: {
  it: ImportItem;
  onChange: (patch: Partial<ImportItem>) => void;
  cardName?: string;
  nested?: boolean;
  children?: preact.ComponentChildren;
}) {
  const unknown = it.kind === 'unknown';
  // 重复的卡照样导入时，这一批至少有两张卡，没有「导入后打开」
  const act = !it.skip && !unknown && !(it.kind === 'character' && it.dupOf)
    ? (it.forTheme ? { label: t('导入后马上运行'), detail: t('「{name}」要靠它才完整。用别的美化时它不起作用', { name: it.forTheme }) } : ACTIVATE[it.kind])
    : undefined;
  const bindWorld = !it.skip && it.kind === 'world' && it.toCard !== undefined && !!cardName;
  const bindPreset = !it.skip && it.kind === 'preset' && it.toCard !== undefined && !!cardName;
  const bindTheme = !it.skip && it.kind === 'theme' && it.toCard !== undefined && !!cardName;
  // 酒馆里已经有同名的卡：默认更新它，聊天记录都保留
  const update = !it.skip && !!it.sameName;
  const pick = !it.skip && it.kind === 'character' && !it.sameName;
  const off = it.skip || unknown;
  // 被认成重复、默认不导入的：最不需要操作，收成一行提醒
  if (it.dupOf && it.skip) {
    return (
      <div class={`rbt-imp-item compact ${nested ? 'nested' : ''}`}>
        <div class="rbt-imp-alert">
          <i class="fa-solid fa-circle-exclamation" />
          <div>
            <p>{t('不导入 {name}', { name: it.file.name })}</p>
            <small>{it.note}</small>
            <CheckRow label={t('仍然导入')} checked={false} onChange={(v) => onChange({ skip: !v, replace: '', target: undefined })} />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div class={`rbt-imp-item ${nested ? 'nested' : ''} ${off ? 'off' : ''}`}>
      <div class="rbt-imp-top">
        <Picture it={it} />
        <div class="rbt-imp-id">
          <div class="rbt-imp-title">{unknown ? it.file.name : it.title}</div>
          <div class="rbt-imp-facts">{facts(it)}</div>
          {!unknown && !it.card && it.file.name !== it.title && <div class="rbt-imp-file">{it.file.name}</div>}
        </div>
      </div>

      {/* 不导入的：原因和「仍然导入」是一件事，放在同一个提醒块里 */}
      {unknown && <div class="rbt-imp-alert"><i class="fa-solid fa-circle-exclamation" /><div><p>{it.note || t('认不出是什么文件，会跳过。')}</p>{!it.note && <small>{t('支持预设、世界书、正则、角色卡、美化和酒馆助手脚本。')}</small>}</div></div>}
      {it.dupOf && (
        <div class={`rbt-imp-alert ${it.skip ? '' : 'resolved'}`}>
          <i class="fa-solid fa-circle-exclamation" />
          <div>
            <p>{it.skip ? t('不会导入') : t('会照样导入')}</p>
            <small>{it.note}</small>
            <CheckRow label={t('仍然导入')} checked={!it.skip} onChange={(v) => onChange({ skip: !v })} />
          </div>
        </div>
      )}

      {(update || pick || bindWorld || bindPreset || bindTheme || act) && (
        <div class="rbt-imp-actions">
          {update && <CheckRow label={t('更新原来的卡')} detail={t('聊天记录会保留，你在酒馆里改过的卡内容会被覆盖。更新前自动备份原卡。不勾选就另存一张。')} checked={!!it.replace} onChange={(v) => onChange({ replace: v ? it.sameName![0].avatar : '' })} />}
          {update && <WhichCard it={it} onChange={onChange} />}
          {pick && <PickCard it={it} onChange={onChange} />}
          {bindWorld && <CheckRow label={t('绑到「{name}」上', { name: cardName })} detail={it.note || undefined} checked={!!it.toCard} onChange={(v) => onChange({ toCard: v })} />}
          {bindPreset && <CheckRow label={t('把预设绑定到「{name}」', { name: cardName })} detail={t('进这张卡时换成它')} checked={!!it.toCard} onChange={(v) => onChange({ toCard: v })} />}
          {bindTheme && <CheckRow label={t('设为「{name}」的美化', { name: cardName })} detail={t('和这张卡聊天时，整个界面换成它')} checked={!!it.toCard} onChange={(v) => onChange({ toCard: v })} />}
          {act && <CheckRow label={act.label} detail={act.detail} checked={it.activate} onChange={(v) => onChange({ activate: v })} />}
        </div>
      )}
      {children}
    </div>
  );
}

/** 有好几张同名的卡：选更新哪一张。 */
function WhichCard({ it, onChange }: { it: ImportItem; onChange: (patch: Partial<ImportItem>) => void }) {
  const list = it.sameName ?? [];
  if (!it.replace || list.length < 2) return null;
  return (
    <div class="rbt-imp-which">
      <Select title={t('更新哪一张')} value={it.replace} onChange={(v) => onChange({ replace: v })}
        options={list.map((c) => ({ value: c.avatar, label: c.label || c.avatar, lead: thumbnailUrl(c.avatar) }))} />
    </div>
  );
}

/** 没有同名的卡：自己选一张更新。没选时是一行「更新已有的卡 ›」，选了以后写着哪一张。 */
function PickCard({ it, onChange }: { it: ImportItem; onChange: (patch: Partial<ImportItem>) => void }) {
  const at = it.target;
  if (!at) {
    return (
      <button type="button" class="rbt-imp-pickrow" onClick={() => { choosing.value = it.file; }}>
        <span>{t('更新已有的卡')}{it.similar && <small>{t('「{name}」名字很像', { name: it.similar })}</small>}</span>
        <i class="fa-solid fa-chevron-right" aria-hidden="true" />
      </button>
    );
  }
  return (
    <div class="rbt-imp-target">
      <img class="rbt-imp-thumb" src={at.thumb} alt="" />
      <span>{t('更新「{name}」', { name: at.name })}<small>{t('聊天记录会保留，你改过的卡内容会被覆盖。更新前自动备份原卡。')}</small></span>
      <button type="button" class="rbt-btn rbt-btn-small" onClick={() => { choosing.value = it.file; }}>{t('切换')}</button>
      <ClearTarget onChange={onChange} />
    </div>
  );
}

const ClearTarget = ({ onChange }: { onChange: (patch: Partial<ImportItem>) => void }) => (
  <button type="button" class="rbt-imp-clear" title={t('不更新，另存一张')} aria-label={t('不更新，另存一张')} onClick={() => onChange({ replace: '', target: undefined })}><i class="fa-solid fa-xmark" aria-hidden="true" /></button>
);

/** 「更新哪张卡」：盖在导入窗口上面的一页，能搜索。名字很像的排最前，其余按最近聊过排。 */
function CardPicker({ it, taken, onPick }: { it: ImportItem; taken: Set<string>; onPick: (c: CardTarget) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState('');
  // 开着时只读一遍：1000 多张卡，每打一个字都重读会卡
  const { near, rest } = useMemo(() => {
    const base = cardBaseName(it.card?.name ?? '');
    const all = existingCards().filter((c) => !taken.has(c.avatar));
    // 只排前 30 张，其余照常在下面
    const near = base ? all.filter((c) => cardBaseName(c.name) === base).slice(0, 30) : [];
    return { near, rest: all.filter((c) => !near.includes(c)) };
  }, [it.file]);
  const key = q.trim().toLowerCase();
  const hit = (l: CardTarget[]) => (key ? l.filter((c) => c.name.toLowerCase().includes(key)) : l);
  const a = hit(near);
  const b = hit(rest);
  const [n, setN, end] = useBatch(scroller, b.length, 60);
  const back = () => { choosing.value = null; };
  useEffect(() => {
    // 先于导入窗口自己的 Esc：只退回上一步
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); back(); } };
    document.addEventListener('keydown', esc, true);
    return () => document.removeEventListener('keydown', esc, true);
  }, []);
  const row = (c: CardTarget) => (
    <button key={c.avatar} type="button" class="rbt-imp-choice" onClick={() => { onPick(c); back(); }}>
      <img class="rbt-imp-thumb" src={c.thumb} alt="" loading="lazy" />
      <span><b>{c.name}</b><small>{c.label}</small></span>
    </button>
  );
  return (
    <>
      <div class="rbt-sheet-backdrop rbt-imp-backdrop" onMouseDown={back} {...dropHandlers} />
      <section class="rbt-sheet rbt-scope rbt-imp rbt-imp-choose" role="dialog" aria-label={t('更新哪张卡')} {...dropHandlers}>
        <TitleBar class="rbt-sheet-bar" title={t('更新哪张卡')} onBack={back} />
        <div class="rbt-imp-find"><input class="text_pole rbt-input" type="search" placeholder={t('搜索角色')} aria-label={t('搜索角色')} value={q} onInput={(e) => { setQ(e.currentTarget.value); setN(60); }} /></div>
        <div class="rbt-sheet-body" ref={scroller}>
          {a.length > 0 && <div><h3 class="rbt-imp-sub">{t('名字很像')}</h3>{a.map(row)}</div>}
          {b.length > 0 && <div><h3 class="rbt-imp-sub">{key ? t('其他角色') : t('最近聊过')}</h3>{b.slice(0, n).map(row)}{end}</div>}
          {!a.length && !b.length && <p class="rbt-imp-none">{t('没有找到')}</p>}
        </div>
      </section>
    </>
  );
}

/** 从首页来的「更新角色卡」：上面现在的卡，下面换成的文件。 */
function UpdateBody({ it, at }: { it: ImportItem; at: CardTarget }) {
  return (
    <>
      <h3 class="rbt-imp-sub">{t('现在的卡')}</h3>
      <div class="rbt-imp-item"><div class="rbt-imp-top">
        <img class="rbt-imp-thumb" src={at.thumb} alt="" />
        <div class="rbt-imp-id"><div class="rbt-imp-title">{at.name}</div><div class="rbt-imp-facts">{at.label}</div></div>
      </div></div>
      <h3 class="rbt-imp-sub">{t('换成')}</h3>
      <div class="rbt-imp-item"><div class="rbt-imp-top">
        <Picture it={it} />
        <div class="rbt-imp-id"><div class="rbt-imp-title">{it.title}</div><div class="rbt-imp-facts">{facts(it)}</div></div>
        <ChangeFile at={at} />
      </div></div>
      <p class="rbt-imp-say">
        {t('聊天记录、标签、置顶和绑定的世界书都保留。你在酒馆里改过的卡内容会被覆盖。更新前自动备份原卡，可以在「全局工具箱 › 备份」恢复。')}
      </p>
      {!!it.card?.bookEntries && <p class="rbt-imp-say">{t('要用新卡自带的世界书，更新后先到「角色档案」里换。酒馆下次保存这张卡时，会用绑定的世界书覆盖它。')}</p>}
    </>
  );
}

function ChangeFile({ at }: { at: CardTarget }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" class="rbt-btn rbt-btn-small" onClick={() => ref.current?.click()}>{t('换个文件')}</button>
      <input ref={ref} type="file" accept={CARD_ACCEPT} style={{ display: 'none' }} onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (f) void readUpdate(f, at); }} />
    </>
  );
}

/** 一次导入好几张卡：一张一行，说明只在上面写一次。酒馆里已经有的排前面，要玩家决定更新还是另存。 */
function CardList({ cards, set }: { cards: ImportItem[]; set: (it: ImportItem, patch: Partial<ImportItem>) => void }) {
  const had = cards.filter((i) => i.sameName);
  const fresh = cards.filter((i) => !i.sameName);
  return (
    <>
      {had.length > 0 && (
        <section class="rbt-imp-cards">
          <header><b>{t('已有的卡')}</b> <span>{t('{n} 张', { n: had.length })}</span><p>{t('勾选「更新」：替换原来的卡，聊天记录会保留，你在酒馆里改过的卡内容会被覆盖。更新前自动备份原卡。不勾选：另存一张。')}</p></header>
          {had.map((it) => <CardLine key={it.file.name} it={it} onChange={(p) => set(it, p)} />)}
        </section>
      )}
      {fresh.length > 0 && (
        <section class="rbt-imp-cards">
          <header><b>{t('新卡')}</b> <span>{t('{n} 张', { n: fresh.length })}</span></header>
          {fresh.map((it) => <CardLine key={it.file.name} it={it} onChange={(p) => set(it, p)} />)}
        </section>
      )}
    </>
  );
}

function CardLine({ it, onChange }: { it: ImportItem; onChange: (patch: Partial<ImportItem>) => void }) {
  const Row = it.sameName ? 'label' : 'div';
  return (
    <div class="rbt-imp-card">
      <Row class="rbt-imp-top">
        <Picture it={it} />
        <div class="rbt-imp-id">
          <div class="rbt-imp-title">{it.title}</div>
          <div class="rbt-imp-facts">{it.target ? t('更新「{name}」，改过的内容会被覆盖', { name: it.target.name }) : it.similar && !it.sameName ? t('「{name}」名字很像', { name: it.similar }) : facts(it)}</div>
        </div>
        {!it.sameName && <button type="button" class="rbt-imp-pickbtn" onClick={() => { choosing.value = it.file; }}>{it.target ? t('切换') : t('更新')} {!it.target && <i class="fa-solid fa-chevron-right" aria-hidden="true" />}</button>}
        {!it.sameName && it.target && <ClearTarget onChange={onChange} />}
        {it.sameName && <span class="rbt-imp-update"><CheckMark checked={!!it.replace} onChange={(v) => onChange({ replace: v ? it.sameName![0].avatar : '' })} />{t('更新')}</span>}
      </Row>
      <WhichCard it={it} onChange={onChange} />
    </div>
  );
}

interface Source { author: string; linkLabel: string; url: string; notes: string }
const NO_SOURCE: Source = { author: '', linkLabel: '', url: '', notes: '' };

function SourceFields({ src, set, count }: { src: Source; set: (s: Source) => void; count: number }) {
  const [open, setOpen] = useState(false);
  const bad = src.url.trim() && !normalizeUrl(src.url);
  if (!open) return <button type="button" class="rbt-linkbtn rbt-imp-more" onClick={() => setOpen(true)}>{t('＋ 记下作者、链接和备注（选填）')}</button>;
  return (
    <div class="rbt-imp-source">
      <div class="rbt-imp-source-head">
        <b>{t('来源')}</b>
        <small>{count > 1 ? t('会记在这次导入的 {n} 个东西上，以后在全局工具箱和角色档案里能看到', { n: count }) : t('以后在全局工具箱和角色档案里能看到')}</small>
      </div>
      <div class="rbt-form-row"><small class="rbt-muted rbt-source-k">{t('作者')}</small><input class="text_pole rbt-input" placeholder={t('作者名字')} value={src.author} onInput={(e) => set({ ...src, author: (e.currentTarget as HTMLInputElement).value })} /></div>
      <div class="rbt-form-row">
        <input class="text_pole rbt-input rbt-w-label" placeholder={t('名称，如：发布帖')} value={src.linkLabel} onInput={(e) => set({ ...src, linkLabel: (e.currentTarget as HTMLInputElement).value })} />
        <input class="text_pole rbt-input" placeholder={t('链接，比如 discord.com/channels/…')} value={src.url} onInput={(e) => set({ ...src, url: (e.currentTarget as HTMLInputElement).value })} />
      </div>
      {bad && <small class="rbt-warn-text">{t('这不像一个网址。')}</small>}
      <LongField title={t('备注')} head={<small class="rbt-muted">{t('备注')}</small>} cls="rbt-textarea" rows={2} placeholder={t('推荐设置、这一版改了什么、怎么用')} value={src.notes} onInput={(notes) => set({ ...src, notes })} />
    </div>
  );
}

export function ImportDialog() {
  const items = draft.value;
  const busy = importing.value;
  const [progress, setProgress] = useState<{ n: number; total: number } | null>(null);
  const [src, setSrc] = useState<Source>(NO_SOURCE);
  useEffect(() => { if (!items) setSrc(NO_SOURCE); }, [items]);
  const open = !!items || picking.value;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy && !document.querySelector('dialog[open]')) closeImport(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, busy]);
  if (picking.value) return <PickStep />;
  if (!items) return null;
  const up = updating.value;
  const forFile = items.find((i) => i.file === choosing.value);
  const usable = items.filter((i) => i.kind !== 'unknown' && !i.skip);
  const theCard = items.filter((i) => i.kind === 'character' && !i.skip);
  const cardName = theCard.length === 1 ? theCard[0].card?.name : undefined;
  const set = (it: ImportItem, patch: Partial<ImportItem>) => { draft.value = oneEach(items.map((x) => (x === it ? { ...x, ...patch } : x)), it.file); };
  // 一起发布的：一张卡 + 和它有关的文件（绑上去的世界书 / 预设、重复的 JSON、卡里自带的那本世界书）
  const main = theCard.length === 1 && theCard[0].card ? theCard[0] : null;
  const related = (it: ImportItem) => it !== main && (it.toCard !== undefined || (!!it.dupOf && (it.kind === 'character' ? it.card?.name === main?.card?.name : true)));
  const companions = main ? items.filter(related).sort((a, b) => Number(!!a.skip) - Number(!!b.skip)) : [];
  // 好几张卡：排成一行一张的列表。重复的卡选了「仍然导入」，还是单独一块，随时能取消
  const many = theCard.length > 1 ? theCard.filter((i) => !i.dupOf) : [];
  const others = items.filter((it) => it !== main && !companions.includes(it) && !many.includes(it));
  const withSource = usable.filter((i) => i.kind === 'preset' || i.kind === 'world' || i.kind === 'character' || i.kind === 'theme').length;

  const go = async () => {
    if (importing.peek()) return;
    importing.value = true;
    try {
      // 更新旧卡前先备份。没备份成的不更新
      const ups = usable.filter((i) => i.replace);
      const total = usable.filter((i) => i.kind === 'character').length;
      if (total > 1) setProgress({ n: 0, total });
      const { worlds, failed } = await backupCards(ups.map((i) => ({ avatar: i.replace!, to: i.title })));
      const unsafe = ups.filter((i) => failed.has(i.replace!));
      if (unsafe.length) toast('error', unsafe.length > 1
        ? t('没有更新「{name}」等 {n} 张卡，因为原来的卡没能备份。请刷新页面再试一次。', { name: unsafe[0].target?.name ?? unsafe[0].title, n: unsafe.length })
        : t('没有更新「{name}」，因为原来的卡没能备份。请刷新页面再试一次。', { name: unsafe[0].target?.name ?? unsafe[0].title }), t('更新角色卡'));
      const todo = usable.filter((i) => !unsafe.includes(i));
      if (!todo.length) return;
      const hooks = await importHooks(todo.filter((i) => i.replace).map((i) => i.replace!), worlds, (n, total) => setProgress(total > 1 ? { n, total } : null));
      const done = await runImport(todo.map((it) => ({ ...it, ...src, // 好几张卡时没有这些选项，之前勾的也不算
        ...(theCard.length > 1 ? { ...(it.kind === 'character' ? { activate: false } : {}), ...(it.toCard ? { toCard: false } : {}) } : {}) })), hooks);
      void pruneCardBackups(done.filter((d) => d.name && d.item.replace).map((d) => d.item.replace!));
      const missed = done.filter((d) => !d.name && !d.failed && d.item.kind !== 'regex');
      // 等不到卡多半是列表刷新慢或正在回复
      const names = (kind: (k: string) => boolean) => {
        const list = missed.filter((d) => kind(d.item.kind)).map((d) => t('「{name}」', { name: d.item.title }));
        return list.length > 5 ? t('{names}等 {n} 个', { names: list.slice(0, 5).join(t('、')), n: list.length }) : list.join(t('、'));
      };
      const cards = names((k) => k === 'character');
      const others = names((k) => k !== 'character');
      if (cards) toast('warning', t('角色列表里还没有{names}。请刷新页面再找。还是没有的话，等 AI 回复完，再导入一次。', { names: cards }), t('卡可能没导进来'));
      if (others) toast('warning', t('列表里还没有{names}。请刷新页面再找。还是没有的话，再导入一次。', { names: others }), t('可能没导进来'));
      const tabs = [...new Set(usable.map((i) => KIND_TAB[i.kind]).filter(Boolean))];
      if (tabs.length === 1 && sheetOpen.value) setGlobalTab(tabs[0]!);
      archiveVersion.value++;
      if (usable.some((i) => i.kind === 'theme')) void loadThemes();
      refreshStatus();
      closeImport();
    } finally {
      importing.value = false;
      setProgress(null);
    }
  };

  return (
    <>
      <div class="rbt-sheet-backdrop rbt-imp-backdrop" onMouseDown={() => { if (!busy) closeImport(); }} {...dropHandlers} />
      <section class="rbt-sheet rbt-scope rbt-imp" role="dialog" aria-label={up ? t('更新角色卡') : t('导入')} inert={!!forFile} {...dropHandlers}>
        <TitleBar class="rbt-sheet-bar" icon={up ? 'fa-arrows-rotate' : 'fa-file-import'} title={up ? t('更新角色卡') : t('导入 {n} 个文件', { n: items.length })} closeLabel={t('取消')} disabled={busy} onClose={closeImport} />
        <div class="rbt-sheet-body"><fieldset class="rbt-imp-all" disabled={busy}>
          {up ? <UpdateBody it={items[0]} at={up} /> : <>
          {main && (
            <Item it={main} onChange={(p) => set(main, p)}>
              {companions.length > 0 && (
                <div class="rbt-imp-group">
                  <div class="rbt-imp-group-title">{t('一起发布的 {n} 个文件', { n: companions.length })}</div>
                  {companions.map((it) => <Item key={it.file.name} it={it} nested cardName={cardName} onChange={(p) => set(it, p)} />)}
                </div>
              )}
            </Item>
          )}
          {many.length > 0 && <CardList cards={many} set={set} />}
          {others.map((it) => <Item key={it.file.name} it={it} cardName={cardName} onChange={(p) => set(it, p)} />)}
          <AddFiles disabled={busy} />
          {withSource > 0 && <SourceFields src={src} set={setSrc} count={withSource} />}
          </>}
        </fieldset></div>
        <footer class="rbt-imp-foot">
          {/* 手机切到后台或锁屏，系统会暂停甚至关掉酒馆，导入就断了 */}
          {progress && matchMedia('(pointer: coarse)').matches && <p class="rbt-imp-stay" role="status">{t('导入完成前，请不要切到后台或锁屏。')}</p>}
          <small class="rbt-muted">{!up && t('用的是酒馆自己的导入。预设、世界书重名时，酒馆会问要不要覆盖。')}</small>
          <button type="button" class="rbt-btn" disabled={busy} onClick={closeImport}>{t('取消')}</button>
          <button type="button" class="rbt-btn rbt-btn-primary" disabled={busy || reading.value || !usable.length} onClick={go}>{up ? (busy ? t('正在更新') : t('更新')) : busy ? (progress ? t('正在导入 {n}/{total}', progress) : t('正在导入…')) : t('导入 {n} 个', { n: usable.length })}</button>
        </footer>
      </section>
      {forFile && <CardPicker it={forFile} taken={new Set(items.filter((i) => i !== forFile && i.replace).map((i) => i.replace!))} onPick={(c) => set(forFile, { replace: c.avatar, target: c })} />}
    </>
  );
}
