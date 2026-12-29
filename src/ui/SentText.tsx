export async function copySent(text: string): Promise<void> {
  if (await copyText(text)) toast('success', t('已复制')); else toast('error', t('没能复制。请长按或选中文字再复制。'));
}

/** 点一下一段文字：选字、双击、点一下取消选中都不算 */
export function useTextTap(run: () => void) {
  const selecting = useRef(false);
  const selected = (box: Node) => { const s = getSelection(); return !!s && !s.isCollapsed && s.containsNode(box, true); };
  return {
    onMouseDown: (e: MouseEvent) => { selecting.current = selected(e.currentTarget as Node); },
    onClick: (e: MouseEvent) => {
      if (!(e.target as Element).closest('button') && (selecting.current || e.detail > 1 || selected(e.currentTarget as Node))) return;
      run();
    },
  };
}

/**
 * 发给 AI 的原文，都用这一个框（花费明细、预设编辑器的「预览发送内容」）：浅底板，和能改的输入框分开。
 * 点一下框里就复制整段；选字、双击、点一下取消选中都不算，右上角的图标总能复制。
 */
import { useRef } from 'preact/hooks';
import { copyText } from '../st/copy';
import { toast } from '../st/st';
import { t } from '../i18n/i18n';
import { IconBtn } from './Btn';

export function SentText({ text }: { text: string }) {
  const tap = useTextTap(() => copySent(text));
  return (
    <div class="rbt-sentbox" title={t('点一下复制')} {...tap}>
      <IconBtn small class="rbt-sentbox-copy" icon="fa-regular fa-copy" label={t('复制@@文字')} />
      {text}
    </div>
  );
}
