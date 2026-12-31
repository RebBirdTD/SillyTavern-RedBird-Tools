/**
 * 首页的文件夹：就是酒馆的标签文件夹（core/tagFolders.ts），一张卡可以在好几个里。
 * 首页最上面固定一排，多少个文件夹都不会把卡推下去；其余的在「全部」那一页。
 */
import { useLayoutEffect, useState } from 'preact/hooks';
import type { RefObject } from 'preact';
import type { TagFolder } from '../core/tagFolders';
import { t } from '../i18n/i18n';
import { matchSearch } from '../core/text';
import { askText, toast } from '../st/st';
import { MoreMenu } from '../ui/Menu';
import { Btn } from '../ui/Btn';
import { TextInput } from '../ui/Field';
import { compact } from './Shell';
import { allTags, createFolder, rawTags, renameTag, setFolderType, type CharItem } from './characters';
import { isFolderTag } from '../core/tagFolders';

export type Folder = TagFolder<CharItem>;

function FolderCard({ f, onOpen }: { f: Folder; onOpen: (id: string) => void }) {
  return (
    <button type="button" class="rbt-hf" title={f.name} onClick={() => onOpen(f.id)}>
      <span class={`rbt-hf-cover n${Math.min(4, f.items.length)}`} aria-hidden="true">
        {f.items.length ? f.items.slice(0, f.items.length < 4 ? 1 : 4).map((it) => <img key={it.key} src={it.thumb} alt="" loading="lazy" decoding="async" />) : <i class="fa-solid fa-folder" />}
      </span>
      <span class="rbt-hf-text"><b>{f.name}</b><small>{t('{n} 张卡', { n: f.items.length })}</small></span>
    </button>
  );
}

/** 首页最上面的一排。电脑上放得下几个就画几个；手机上左右滑，先画 12 个 */
export function FolderStrip({ folders, box, onOpen, onAll }: { folders: Folder[]; /** 首页滚动的那一块，按它的宽度算放几个 */ box: RefObject<HTMLElement>; onOpen: (id: string) => void; onAll: () => void }) {
  const phone = compact.value;
  const [fit, setFit] = useState(4);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || phone) return;
    const measure = () => { const s = getComputedStyle(el); setFit(Math.max(2, Math.floor((el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) + 12) / 212))); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [phone]);
  const some = folders.slice(0, phone ? 12 : fit);
  return (
    <section class="rbt-hfs" aria-label={t('文件夹')}>
      <div class="rbt-hfs-head">
        <h2>{t('文件夹')} <small>{folders.length}</small></h2>
        <button type="button" class="rbt-hfs-all" onClick={onAll}>{t('全部')} <i class="fa-solid fa-chevron-right" aria-hidden="true" /></button>
      </div>
      <div class={`rbt-hfs-row${phone ? ' rbt-phone' : ''}`} style={phone ? undefined : { gridTemplateColumns: `repeat(${fit}, minmax(0, 1fr))` }}>
        {some.map((f) => <FolderCard key={f.id} f={f} onOpen={onOpen} />)}
      </div>
    </section>
  );
}

/** 「全部」那一页：所有文件夹 */
export function FolderGrid({ folders, onOpen }: { folders: Folder[]; onOpen: (id: string) => void }) {
  return <div class="rbt-hfs-grid">{folders.map((f) => <FolderCard key={f.id} f={f} onOpen={onOpen} />)}</div>;
}

/** 新建文件夹的面板内容：写名字，或点一个已有标签。边写边筛下面的标签；写的就是已有标签的名字时，把它变成文件夹 */
export function NewFolder({ all, onDone }: { all: CharItem[]; onDone: (id: string, empty: boolean) => void }) {
  const [name, setName] = useState('');
  const count = new Map(allTags(all).map((x) => [x.tag.id, x.count]));
  const tags = rawTags().filter((x) => !isFolderTag(x) && matchSearch(name, x.name)).sort((a, b) => (count.get(b.id) ?? 0) - (count.get(a.id) ?? 0) || a.name.localeCompare(b.name, 'zh-Hans-CN'));
  const make = async () => { const id = name.trim() ? await createFolder(name) : null; if (id) onDone(id, !count.get(id)); };
  const turn = async (id: string) => { await setFolderType(id, 'OPEN'); onDone(id, !count.get(id)); };
  return (
    <>
      <div class="rbt-tag-new">
        <TextInput placeholder={t('文件夹名称')} value={name} onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.isComposing) void make(); }} />
        <Btn small disabled={!name.trim()} onClick={() => { void make(); }}>{t('新建')}</Btn>
      </div>
      <p class="rbt-hf-note">{t('文件夹就是酒馆的标签：放进来的卡会带上同名标签。')}</p>
      {tags.length > 0 && <>
        <div class="rbt-tag-group">{t('或把已有标签变成文件夹')}</div>
        <div class="rbt-tag-list">
          {tags.map((x) => (
            <button key={x.id} type="button" role="menuitem" class="rbt-tag-row" onClick={() => { void turn(x.id); }}>
              <i class="fa-solid fa-tag fa-fw rbt-tag-kind" aria-hidden="true" /><span>{x.name}</span><small>{t('{n} 张卡', { n: count.get(x.id) ?? 0 })}</small>
            </button>
          ))}
        </div>
      </>}
    </>
  );
}

/** 文件夹里右上角的「⋯」 */
export function FolderMenu({ f, onGone }: { f: Folder; onGone: () => void }) {
  const rename = async () => {
    const name = await askText(t('重命名文件夹'), f.name, t('重命名'));
    if (!name || name === f.name) return;
    if (!(await renameTag(f.id, name))) toast('error', t('已经有叫「{name}」的标签或文件夹了。请换一个名字。', { name }));
  };
  return (
    <MoreMenu title={f.name} fill items={[
      { icon: 'fa-pen', text: t('重命名'), next: true, onClick: () => { void rename(); } },
      f.closed
        ? { icon: 'fa-eye', text: t('在首页也显示这些卡'), onClick: () => { void setFolderType(f.id, 'OPEN'); } }
        : { icon: 'fa-eye-slash', text: t('只在文件夹里显示这些卡'), onClick: () => { void setFolderType(f.id, 'CLOSED'); } },
      { icon: 'fa-tag', text: t('变回普通标签'), sub: t('卡和标签都会留着'), onClick: () => { onGone(); void setFolderType(f.id, 'NONE').then(() => toast('success', t('「{name}」变回普通标签了，卡都还在。', { name: f.name }))); } },
    ]} />
  );
}
