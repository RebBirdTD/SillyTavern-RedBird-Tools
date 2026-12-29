/**
 * 发给 AI 的原文，都用这一个框（花费明细、预设编辑器的「预览发送内容」）：凹下去，和界面自己的字分开。
 * 点一下框里就复制整段；正在选字时不算点，照常能只选一段。
 */
import { copyText } from '../st/copy';
import { toast } from '../st/st';
import { t } from '../i18n/i18n';
import { IconBtn } from './Btn';

export function SentText({ text }: { text: string }) {
  const copy = async () => {
    if (!getSelection()?.isCollapsed) return;
    if (await copyText(text)) toast('success', t('已复制')); else toast('error', t('没能复制。请长按或选中文字再复制。'));
  };
  return (
    <div class="rbt-sentbox" title={t('点一下复制')} onClick={copy}>
      <IconBtn small class="rbt-sentbox-copy" icon="fa-regular fa-copy" label={t('复制@@文字')} />
      {text}
    </div>
  );
}
