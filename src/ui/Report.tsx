/** 「排查信息」窗口：先给玩家看全文，再复制或存成文件，发给帮忙排查的人或 AI。 */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { formatReport, problemText, textChunks } from '../core/report';
import { t } from '../i18n/i18n';
import { copyText } from '../st/copy';
import { saveFiles } from '../st/saveFile';
import { toast } from '../st/st';
import { loadStVersion, stVersion } from '../st/stVersion';
import { exportDiagnostics, stamp } from '../tools/diag';
import { collectReport } from '../tools/report';
import { CheckRow } from './common';
import { Sheet } from './Sheet';

function ReportSheet({ onClose }: { onClose: () => void }) {
  const [hideNames, setHideNames] = useState(false);
  const [fullCss, setFullCss] = useState(false);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void loadStVersion(); }, []);
  const st = stVersion.value;
  // 内容在打开时定下来：看到的就是复制走的
  const data = useMemo(collectReport, []);
  const body = useMemo(() => formatReport({ ...data, stVersion: st }, { hideNames, fullCss }), [data, st, hideNames, fullCss]);
  const text = () => `${problemText(problem)}\n\n${body}`;
  // 打字时这一块不重画（几百条正则、很长的 CSS 在手机上重排一次要一两秒）
  const bodyView = useMemo(() => textChunks(body).map((x) => <div class="rbt-report-part">{x}</div>), [body]);

  const copy = async () => {
    if (await copyText(text())) toast('success', t('已复制排查信息。'));
    else toast('error', t('没能复制。请点「存成文件」，或者手动选中上面的文字。'));
  };
  return (
    <Sheet title={t('排查信息')} sub={t('遇到问题时，把这段发给帮你排查的人或 AI。不含聊天内容、人设描述和密钥。')} onClose={onClose}>
      <textarea class="rbt-report-ask text_pole" rows={2} value={problem} aria-label={t('问题')} placeholder={t('出了什么问题？怎么触发的？')} onInput={(e) => setProblem(e.currentTarget.value)}
        onKeyDown={(e) => { if (e.key === 'Escape' && !e.isComposing) onClose(); }} />
      <pre class="rbt-report" tabIndex={0} aria-label={t('排查信息')}><div>{`${problemText(problem)}\n\n`}</div>{bodyView}</pre>
      <div>
        <CheckRow label={t('隐藏预设和世界书的名字')} checked={hideNames} onChange={setHideNames} />
        {data.css && <CheckRow label={t('附上自定义 CSS 全文')} detail={t('界面错位、颜色不对时勾上')} checked={fullCss} onChange={setFullCss} />}
      </div>
      <div class="rbt-report-acts">
        <button type="button" class="rbt-btn rbt-btn-primary" onClick={() => { void copy(); }}><i class="fa-solid fa-copy" aria-hidden="true" /> {t('复制@@拷贝')}</button>
        <button type="button" class="rbt-btn" onClick={() => { void saveFiles([new File([text()], `redbird-report-${stamp()}.txt`, { type: 'text/plain' })]); }}><i class="fa-solid fa-download" aria-hidden="true" /> {t('存成文件')}</button>
      </div>
      <div class="rbt-report-full">
        <span>{t('聊天诊断文件')}<small>{t('含聊天、预设和世界书内容，开发者需要时再发')}</small></span>
        <button type="button" class="rbt-btn rbt-btn-small" disabled={busy} onClick={async () => { setBusy(true); try { await exportDiagnostics(); } finally { setBusy(false); } }}>{t('导出')}</button>
      </div>
    </Sheet>
  );
}

/** 标题栏上的入口：两个工具箱长得一样；聊天工具箱拉得很窄时只留图标（style.css）。 */
export function ReportButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" class="rbt-titlebar-pill" title={t('排查信息')} aria-label={t('排查信息')} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <i class="fa-solid fa-stethoscope" aria-hidden="true" /><span>{t('排查信息')}</span>
      </button>
      {open && <ReportSheet onClose={() => setOpen(false)} />}
    </>
  );
}
