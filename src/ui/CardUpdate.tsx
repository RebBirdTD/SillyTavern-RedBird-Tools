import { signal } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { FunctionComponent } from 'preact';
import { t } from '../i18n/i18n';
import { normalizeUrl } from '../core/cards';
import { summarizeCard } from '../core/cardFile';
import { cardVersionChange, fetchCardSource, prepareCardUpdate, updateItem } from '../core/cardUpdate';
import { cardData, type CardData } from '../core/cardParts';
import { choicesFor, selectedData, selectedWorld, updatesWorld, UpdateChoices, type Choices } from './UpdateChoices';
import { ctx, toast } from '../st/st';
import { savedWorld } from '../wi/bridge';
import { exportCharacters, type CharItem } from '../shell/characters';
import { cardInfo, ensureFullCharacter, findChar, worldNames } from '../tools/cards/cards';
import type { ImportItem } from '../tools/importer';
import { CheckRow } from './common';
import { TitleBar } from './TitleBar';

interface Selection { target: CharItem; restore?: File }
export const updateTarget = signal<Selection | null>(null);

export function openCardUpdate(target: CharItem, restore?: File) {
  if (target.kind === 'character') updateTarget.value = { target, restore };
}

export interface UpdatePlan {
  target: CharItem;
  backup: boolean;
  world: string;
  worldUpdate: ReturnType<typeof selectedWorld>;
  build?: () => Promise<ImportItem>;
  original: object;
}

export function CardUpdate({ target, restore, busy, close, submit, Picture }: Selection & {
  busy: boolean; close: () => void; submit: (plan: UpdatePlan) => Promise<void>;
  Picture: FunctionComponent<{ it: ImportItem }>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const linkInput = useRef<HTMLTextAreaElement>(null);
  const download = useRef<AbortController>();
  const [link, setLink] = useState('');
  const [original, setOriginal] = useState<ReturnType<typeof findChar>>(null);
  const [choices, setChoices] = useState<Choices>();
  const next = choices?.next;
  const [reading, setReading] = useState(true);
  const [error, setError] = useState('');
  const [backup, setBackup] = useState(true);
  const info = useMemo(() => original && cardInfo(original.char), [original]);
  const old = useMemo(() => original && summarizeCard(original.char), [original]);
  const world = info?.world.name ?? '';
  const links = [...new Set([...(info?.record?.links ?? []).map((l) => l.url), info?.autoSource ?? ''].map(normalizeUrl).filter(Boolean))];
  const change = cardVersionChange(old?.version, next?.card.version);
  const locked = reading || busy;
  const title = restore ? t('恢复角色卡') : t('更新角色卡');

  async function downloadCard(url: string, saved: boolean) {
    const controller = new AbortController();
    download.current = controller;
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      return await fetchCardSource(url, ctx().getRequestHeaders(), controller.signal, saved);
    } finally {
      clearTimeout(timer);
      download.current = undefined;
    }
  }

  async function read(source: File | string, char: CardData, saved = false) {
    if (download.current) return;
    setChoices(undefined);
    setReading(true);
    setError('');
    try {
      const file = typeof source === 'string' ? await downloadCard(source, saved) : source;
      const bound = char.data?.extensions?.world;
      const book = bound && worldNames().includes(bound) ? await savedWorld(bound) : null;
      const prepared = await prepareCardUpdate(file, target.ref, book ?? undefined);
      setChoices(await choicesFor(cardData(char), prepared));
    } catch (e) {
      setError((e as Error).message);
    } finally { setReading(false); }
  }

  useEffect(() => {
    let gone = false;
    void (async () => {
      await ensureFullCharacter(target.ref);
      const found = findChar(target.ref);
      if (gone) return;
      if (!found || found.char.shallow || found.char.name !== target.name) throw new Error(t('无法验证原角色卡，请刷新后重试。'));
      setOriginal(found);
      if (restore) await read(restore, found.char);
      else setReading(false);
    })().catch((e) => { setError(e.message); setReading(false); });
    return () => { gone = true; download.current?.abort(); };
  }, []);

  return <>
    <div class="rbt-sheet-backdrop rbt-imp-backdrop" onMouseDown={() => { if (!busy) close(); }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); }} />
    <section class="rbt-sheet rbt-scope rbt-imp rbt-update" role="dialog" aria-label={title}
      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
      onDrop={(e) => {
        e.preventDefault(); e.stopPropagation();
        if (locked || !original || restore) return;
        const files = e.dataTransfer?.files;
        if (files?.length === 1) void read(files[0], original.char);
        else { setChoices(undefined); setError(t('请一次选择一张角色卡。')); }
      }}>
      <TitleBar class="rbt-sheet-bar" icon="fa-arrows-rotate" title={title} disabled={busy} onClose={close} />
      <div class="rbt-sheet-body">
        <div class="rbt-update-cards">
          <div><img class="rbt-imp-thumb" src={target.thumb} alt="" /><b>{target.name}</b><small class="rbt-muted">{target.ref}</small></div>
          <i class="fa-solid fa-arrow-right" />
          <div>
            {next && <>{/\.png$/i.test(next.item.file.name) ? <Picture it={next.item} /> : <img class="rbt-imp-thumb" src={target.thumb} alt="" />}<b>{next.card.name}</b></>}
            {!restore && <button class="rbt-btn" type="button" disabled={locked || !old} onClick={() => input.current?.click()}>{next ? t('重新选择') : t('选择角色卡文件')}</button>}
            {!next && <small class="rbt-muted">{reading ? t('正在读取…') : 'PNG / JSON'}</small>}
          </div>
        </div>
        <input hidden style={{ display: 'none' }} type="file" accept=".png,.json" ref={input} onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (file && original && !locked) void read(file, original.char);
        }} />
        {error && <div role="alert">{error}</div>}
        {!restore && (next
          ? <button type="button" class="rbt-linkbtn" disabled={locked} onClick={() => {
            setChoices(undefined);
            requestAnimationFrame(() => linkInput.current?.focus());
          }}>{t('从链接导入角色卡')}</button>
          : <form class="rbt-update-link" onSubmit={(e) => {
            e.preventDefault();
            if (original && !locked && link.trim()) void read(link, original.char);
          }}>
            <label for="rbt-update-link">{t('从链接导入角色卡')}</label>
            <textarea id="rbt-update-link" class="text_pole rbt-input" ref={linkInput} rows={2} value={link}
              placeholder={t('粘贴酒馆支持的角色卡链接或角色 ID')} disabled={locked || !original}
              autoComplete="off" autoCapitalize="off" spellcheck={false}
              onInput={(e) => { setLink(e.currentTarget.value); setError(''); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); }
              }} />
            <button type="submit" class="rbt-btn" disabled={!original || locked || !link.trim()}>{t('读取并预览')}</button>
          </form>)}
        {!restore && !next && links.map((url) => <div key={url} class="rbt-update-source">
          <a href={url} target="_blank" rel="noopener noreferrer">{new URL(url).hostname} ↗</a>
          <button class="rbt-linkbtn" type="button" disabled={locked} onClick={() => original && void read(url, original.char, true)}>{t('检查来源版本')}</button>
        </div>)}
        {old && choices && next && <>
          {old.name !== next.card.name && <b role="alert">{t('新旧卡名称不同。确认后会替换「{name}」，请核对目标。', { name: old.name })}</b>}
          {change !== null && <small>{change > 0 ? t('所选版本较新') : change < 0 ? t('所选版本较旧') : t('版本号相同')}</small>}
          <div class="rbt-update-facts">
            {[[t('版本'), old.version, next.card.version], [t('作者'), old.creator, next.card.creator],
              [t('内嵌世界书条目'), old.bookEntries, next.card.bookEntries], [t('正则脚本'), old.regexCount, next.card.regexCount],
              [t('开场白'), old.greetings, next.card.greetings]].map(([label, a, b]) =>
              <div key={String(label)}><span>{label}</span><span>{a === 0 ? 0 : a || '—'}</span><span>→</span><strong>{b === 0 ? 0 : b || '—'}</strong></div>)}
          </div>
          <fieldset class="rbt-imp-all" disabled={busy}>
            <UpdateChoices value={choices} set={setChoices} world={world} />
          </fieldset>
          {choices.enabled.size > 0 && <CheckRow label={t('更新前备份原角色卡')} detail={t('仅保存在本浏览器，可在「全局工具箱 › 备份」中恢复。')} checked={backup} onChange={(v) => { if (!busy) setBackup(v); }} />}
        </>}
      </div>
      <footer class="rbt-imp-foot">
        <button type="button" class="rbt-linkbtn" disabled={busy} onClick={() => void exportCharacters([target])}>{t('导出原卡')}</button>
        <button type="button" class="rbt-btn" disabled={busy} onClick={close}>{t('取消')}</button>
        <button type="button" class="rbt-btn rbt-btn-primary" disabled={locked || !choices || (!choices.enabled.size && !updatesWorld(choices)) || !old} onClick={() => {
          if (!choices || !next || !original) return;
          try {
            const full = choices.enabled.size === choices.available.length && !choices.keep.size;
            const build = async () => full && next.raw.spec ? next.item : updateItem(next, selectedData(choices), choices.enabled.has('image'));
            void submit({ target, backup, world, original: original.char, worldUpdate: selectedWorld(choices),
              build: choices.enabled.size ? build : undefined });
          } catch (e) { toast('error', (e as Error).message); }
        }}>{busy ? t('正在更新…') : restore ? t('确认恢复') : t('确认更新')}</button>
      </footer>
    </section>
  </>;
}
