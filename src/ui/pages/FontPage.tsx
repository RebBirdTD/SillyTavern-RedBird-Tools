/** 全局工具箱 › 美化 › 聊天字体：选一款、上传文件、加谷歌字体。 */
import { useEffect, useState } from 'preact/hooks';
import { type ChatFont, FONT_EXT, googleFamily } from '../../core/fonts';
import { t, uiLang } from '../../i18n/i18n';
import { addGoogleFont, chatFont, chatFonts, fontCss, loadSamples, removeFont, renameFont, setChatFont, uploadFont } from '../../look/fonts';
import { askText, confirmText, toast } from '../../st/st';
import { Btn, IconBtn } from '../Btn';
import { NowTag } from '../common';
import { TextInput } from '../Field';
import { openFloatMenu } from '../floatMenu';
import { Section } from './parts';

const SAMPLE = t('窗推开一条缝，风里有桂花的味道。');
/** 推荐的：中文界面给中文字体，英文界面给英文字体 */
const PICKS: { family: string; name: string; note?: string }[] = uiLang() === 'en'
  ? [{ family: 'Literata', name: 'Literata' }, { family: 'Lora', name: 'Lora' }, { family: 'Atkinson Hyperlegible', name: 'Atkinson Hyperlegible' }, { family: 'Noto Serif SC', name: 'Noto Serif SC' }]
  : [{ family: 'Noto Serif SC', name: t('思源宋体') }, { family: 'LXGW WenKai TC', name: t('霞鹜文楷'), note: t('繁体字形') }, { family: 'ZCOOL XiaoWei', name: t('站酷小薇') }, { family: 'Ma Shan Zheng', name: t('马善政楷书') }];

const mb = (n = 0): string => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

function FontRow({ name, sub, font, on, busy, onPick, onMore }: { name: string; sub: string; font?: string; on?: boolean; busy?: boolean; onPick: () => void; onMore?: (anchor: HTMLElement) => void }) {
  return (
    <div class="rbt-font-row">
      <button type="button" class="rbt-font-pick" aria-pressed={!!on} disabled={busy} onClick={onPick}>
        <span class="n"><span>{name}</span>{on && <NowTag />}</span>
        <small>{sub}</small>
        <span class="s" style={font ? { fontFamily: `${font}, var(--rbd-font)` } : undefined}>{SAMPLE}</span>
      </button>
      {onMore && <IconBtn icon="fa-ellipsis" label={t('更多')} aria-haspopup="menu" onClick={(e) => onMore(e.currentTarget as HTMLElement)} />}
    </div>
  );
}

export function FontPage() {
  const all = chatFonts.value;
  const cur = chatFont.value;
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [samples, setSamples] = useState<Record<string, string> | null>(null);
  const picks = PICKS.filter((p) => !all.some((f) => f.family === p.family));
  const families = [...new Set([...PICKS.map((p) => p.family), ...all.flatMap((f) => (f.family ? [f.family] : []))])];
  useEffect(() => {
    let live = true;
    void loadSamples(families, SAMPLE).then((r) => { if (live) setSamples(r); });
    return () => { live = false; };
  }, [families.join()]);
  const run = async (job: () => Promise<void>): Promise<boolean> => {
    setBusy(true);
    try { await job(); return true; } catch (e) { toast('error', (e as Error).message); return false; } finally { setBusy(false); }
  };
  const upload = () => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: FONT_EXT.map((x) => `.${x}`).join() });
    input.addEventListener('change', () => { const f = input.files?.[0]; if (f) void run(() => uploadFont(f)); }, { once: true });
    input.click();
  };
  const addTyped = async () => {
    const family = googleFamily(q);
    if (!family) { toast('error', t('请填谷歌字体的英文名字，或者粘贴它的网址。')); return; }
    if (await run(() => addGoogleFont(family))) setQ('');
  };
  const more = (f: ChatFont) => (anchor: HTMLElement) => openFloatMenu(anchor, f.name, [
    { label: t('重命名'), icon: 'fa-pen', run: async () => { const n = await askText(t('重命名字体'), f.name, t('保存')); if (n) renameFont(f.id, n); } },
    { label: t('删除'), icon: 'fa-trash-can', danger: true, run: async () => {
      const ok = await confirmText(t('删除字体「{name}」？', { name: f.name }), f.kind === 'file' ? t('上传的字体文件会一起删除，不能恢复。') : t('以后可以重新添加。'), t('删除'));
      if (ok) removeFont(f);
    } },
  ]);
  return (
    <div class="rbt-page rbt-card-page">
      <Section title={t('聊天字体')} hint={t('用在聊天的正文和名字上，按钮和菜单不变。')} actions={<Btn small disabled={busy} onClick={upload}>{busy ? t('正在添加…') : t('上传字体文件')}</Btn>}>
        <FontRow name={t('系统默认')} sub={t('跟随设备')} on={!cur} onPick={() => setChatFont(null)} />
        {all.map((f) => (
          <FontRow key={f.id} name={f.name} on={cur?.id === f.id} onPick={() => setChatFont(f.id)} onMore={more(f)}
            sub={f.kind === 'file' ? t('上传的文件 · {size}', { size: mb(f.size) }) : f.name === f.family ? t('谷歌字体') : t('谷歌字体 · {name}', { name: f.family! })}
            font={f.kind === 'file' ? fontCss(f) : samples?.[f.family!]} />
        ))}
      </Section>
      <Section title={t('添加谷歌字体')} hint={samples && !Object.keys(samples).length ? t('没能连上谷歌字体，下面的示例显示的是默认字体。') : t('每次打开酒馆时从谷歌下载，需要能访问谷歌字体。')}>
        <form class="rbt-font-add" onSubmit={(e) => { e.preventDefault(); void addTyped(); }}>
          <TextInput value={q} placeholder={t('谷歌字体的名字或网址')} aria-label={t('谷歌字体的名字或网址')} onInput={(e) => setQ(e.currentTarget.value)} />
          <Btn disabled={busy || !q.trim()} onClick={() => void addTyped()}>{t('添加')}</Btn>
        </form>
        {picks.map((p) => (
          <FontRow key={p.family} name={p.name} sub={[p.name === p.family ? t('谷歌字体') : p.family, p.note].filter(Boolean).join(' · ')} font={samples?.[p.family]} busy={busy} onPick={() => void run(() => addGoogleFont(p.family, p.name))} />
        ))}
      </Section>
    </div>
  );
}
