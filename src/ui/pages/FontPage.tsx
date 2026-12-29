/** 全局工具箱 › 美化 › 聊天字体：上面是聊天预览，下面一个列表选字体，标题右边「添加字体」上传文件或加谷歌字体。 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { type ChatFont, FONT_EXT, googleFamily } from '../../core/fonts';
import { t, uiLang } from '../../i18n/i18n';
import { addGoogleFont, chatFont, chatFonts, fontCss, loadSamples, removeFont, renameFont, samples, setChatFont, uploadFont } from '../../look/fonts';
import { lookId, LOOKS, stAvatarStyle } from '../../look/look';
import { compact } from '../../shell/Shell';
import { askText, confirmText, toast } from '../../st/st';
import { Btn, IconBtn } from '../Btn';
import { NowTag } from '../common';
import { TextInput } from '../Field';
import { openFloatMenu } from '../floatMenu';
import { Preview } from './Looks';
import { Section } from './parts';

const SAMPLE = t('窗推开一条缝');
/** 推荐的：中文界面给中文字体，英文界面给英文字体 */
const PICKS: { family: string; name: string; note?: string }[] = uiLang() === 'en'
  ? [{ family: 'Literata', name: 'Literata' }, { family: 'Lora', name: 'Lora' }, { family: 'Atkinson Hyperlegible', name: 'Atkinson Hyperlegible' }, { family: 'Noto Serif SC', name: 'Noto Serif SC' }]
  : [{ family: 'Noto Serif SC', name: t('思源宋体') }, { family: 'LXGW WenKai TC', name: t('霞鹜文楷'), note: t('繁体字形') }, { family: 'ZCOOL XiaoWei', name: t('站酷小薇') }, { family: 'Ma Shan Zheng', name: t('马善政楷书') }];

const mb = (n = 0): string => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

interface RowProps {
  name: string;
  sub: string;
  /** 示例用的字体。null = 还没下载到，先空着，不拿系统字体顶替 */
  font: string | null;
  on: boolean;
  /** 正在下载、换上 */
  busy?: boolean;
  onPick: () => void;
  onMore?: (anchor: HTMLElement) => void;
}

function FontRow({ name, sub, font, on, busy, onPick, onMore }: RowProps) {
  return (
    <div class="rbt-font-row">
      <button type="button" class="rbt-font-pick" aria-pressed={on} aria-busy={busy} onClick={onPick}>
        <span class="l">
          <span class="n"><span title={name}>{name}</span>{on && <NowTag />}</span>
          <small>{sub}</small>
        </span>
        {busy ? <i class="fa-solid fa-spinner fa-spin" role="img" aria-label={t('正在添加…')} />
          : font !== null && <span class="s" style={font ? { fontFamily: `${font}, var(--rbd-font)` } : undefined} aria-hidden="true">{SAMPLE}</span>}
      </button>
      {onMore && <IconBtn icon="fa-ellipsis" label={t('更多')} aria-haspopup="menu" onClick={(e) => onMore(e.currentTarget as HTMLElement)} />}
    </div>
  );
}

/** 正在添加的是「添加字体」里来的，不是点了哪一行 */
const NEW = 'new';

export function FontPage() {
  const all = chatFonts.value;
  const cur = chatFont.value;
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState(false);
  const [q, setQ] = useState('');
  const input = useRef<HTMLDivElement>(null);
  // 推荐的一直在原来的位置，点了只换「当前」；自己加的在它们前面，新的在上
  const own = all.filter((f) => !PICKS.some((p) => p.family === f.family)).reverse();
  const families = [...PICKS.map((p) => p.family), ...own.flatMap((f) => (f.family ? [f.family] : []))];
  useEffect(() => loadSamples(families, SAMPLE), [families.join()]);
  useEffect(() => { if (form) input.current?.querySelector('input')?.focus(); }, [form]);
  const sample = (family: string): string | null => samples.value[family] || null;
  const offline = PICKS.every((p) => samples.value[p.family] === false);

  const run = async (who: string, job: () => Promise<void>): Promise<boolean> => {
    if (busy) return false;
    setBusy(who);
    try { await job(); return true; } catch (e) { toast('error', (e as Error).message); return false; } finally { setBusy(null); }
  };
  const upload = () => {
    const el = Object.assign(document.createElement('input'), { type: 'file', accept: FONT_EXT.map((x) => `.${x}`).join() });
    el.addEventListener('change', () => { const f = el.files?.[0]; if (f) void run(NEW, () => uploadFont(f)); }, { once: true });
    el.click();
  };
  const close = () => { setForm(false); setQ(''); };
  const addTyped = async () => {
    const family = googleFamily(q);
    if (!family) { toast('error', t('请填谷歌字体的英文名字，或者粘贴它的网址。')); return; }
    if (await run(NEW, () => addGoogleFont(family, PICKS.find((p) => p.family === family)?.name))) close();
  };
  const addMenu = (e: MouseEvent) => openFloatMenu(e.currentTarget as HTMLElement, t('添加字体'), [
    { label: t('上传字体文件'), icon: 'fa-upload', run: upload },
    { label: `${t('添加谷歌字体')} ›`, icon: 'fa-globe', run: () => setForm(true) },
  ]);
  const more = (f: ChatFont) => (anchor: HTMLElement) => openFloatMenu(anchor, f.name, [
    { label: t('重命名'), icon: 'fa-pen', run: async () => { const n = await askText(t('重命名字体'), f.name, t('保存')); if (n) renameFont(f.id, n); } },
    { label: t('删除'), icon: 'fa-trash-can', danger: true, run: async () => {
      const ok = await confirmText(t('删除字体「{name}」？', { name: f.name }), f.kind === 'file' ? t('上传的字体文件会一起删除，不能恢复。') : t('以后可以重新添加。'), t('删除'));
      if (ok) await removeFont(f).catch((e: Error) => toast('error', e.message));
    } },
  ]);
  return (
    <div class="rbt-page rbt-card-page">
      <Section title={t('聊天字体')} hint={t('用在聊天的正文和名字上，按钮和菜单不变。')} actions={<Btn small disabled={!!busy} aria-haspopup="menu" onClick={addMenu}>{busy === NEW ? t('正在添加…') : t('添加字体')}</Btn>}>
        {form && (
          <form class="rbt-font-add" onSubmit={(e) => { e.preventDefault(); void addTyped(); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }}>
            <div ref={input}>
              <TextInput value={q} placeholder={t('谷歌字体的名字或网址')} aria-label={t('谷歌字体的名字或网址')} onInput={(e) => setQ(e.currentTarget.value)} />
              <Btn disabled={!!busy || !q.trim()} onClick={() => void addTyped()}>{t('添加')}</Btn>
              <IconBtn icon="fa-xmark" label={t('取消')} onClick={close} />
            </div>
            <small>{t('填谷歌字体的英文名字，或粘贴字体页的网址。用到的字才下载，下载过的会存在浏览器里。')}</small>
          </form>
        )}
        <div class={`rbt-look-set ${compact.value ? 'pin' : ''}`}>
          <Preview look={LOOKS.find((l) => l.id === lookId.value) ?? LOOKS[0]} avatar={stAvatarStyle()} />
          {offline && <p class="rbt-font-off">{t('没能连上谷歌字体，暂时看不到它们的示例。')}</p>}
          <div class={`rbt-font-list ${own.length ? 'more' : ''}`}>
            <FontRow name={t('系统默认')} sub={t('跟随设备')} font="" on={!cur} onPick={() => setChatFont(null)} />
            {own.map((f) => (
              <FontRow key={f.id} name={f.name} on={cur?.id === f.id} onPick={() => setChatFont(f.id)} onMore={more(f)}
                sub={f.kind === 'file' ? t('上传的文件 · {size}', { size: mb(f.size) }) : f.name === f.family ? t('谷歌字体') : t('谷歌字体 · {name}', { name: f.family! })}
                font={f.kind === 'file' ? fontCss(f) : sample(f.family!)} />
            ))}
            {PICKS.map((p) => (
              <FontRow key={p.family} name={p.name} sub={[t('谷歌字体'), p.note].filter(Boolean).join(' · ')} font={sample(p.family)} on={cur?.family === p.family}
                busy={busy === p.family} onPick={() => void run(p.family, () => addGoogleFont(p.family, p.name))} />
            ))}
          </div>
        </div>
      </Section>
    </div>
  );
}
