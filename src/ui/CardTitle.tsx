/**
 * 展开的条目的标题（预设的提示词、世界书条目）：点它收起，和收起时点它展开是同一个地方。
 * 「⋯ › 重命名」时原地换成输入框，回车、Esc 或点别处就好；改动边打边存，和内容一样。
 */
import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { TextInput } from './Field';

/** 正在改名的是哪一条（`ps:编号`、`wi:编号`） */
export const renaming = signal('');

export function CardTitle({ id, name, value, icon, after, label, onInput, onFold }: { id: string; /** 显示的名字 */ name: string; /** 存着的名字，没有就空着 */ value: string; icon?: ComponentChildren; after?: ComponentChildren; /** 输入框叫什么 */ label: string; onInput: (v: string) => void; onFold: () => void }) {
  const box = useRef<HTMLInputElement>(null);
  const head = useRef<HTMLButtonElement>(null);
  /** 按键结束的改名：焦点回到标题上 */
  const byKey = useRef(false);
  const editing = renaming.value === id;
  useLayoutEffect(() => {
    if (!editing) {
      if (byKey.current) head.current?.focus({ preventScroll: true });
      byKey.current = false;
      return;
    }
    box.current?.focus();
    box.current?.select();
    return () => { if (renaming.peek() === id) renaming.value = ''; };
  }, [editing]);
  const done = () => { if (renaming.peek() === id) renaming.value = ''; };
  if (!editing) return <button ref={head} type="button" class="rbt-cardtitle" aria-expanded={true} title={t('收起')} onClick={onFold}>{icon}<span class="rbt-wi-name">{name}</span>{after}</button>;
  return (
    <span class="rbt-wi-cardname">{icon}<TextInput inputRef={box} class="rbt-wi-titlein" value={value} placeholder={name} aria-label={label} onBlur={done}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.stopPropagation(); // 选字时按 Esc 也不关面板
        if (e.isComposing || e.keyCode === 229) return; // 229：Safari 用回车选字
        e.preventDefault();
        byKey.current = true;
        done();
      }}
      onInput={(e) => onInput((e.currentTarget as HTMLInputElement).value)} /></span>
  );
}

/** 改过、还没保存的小蓝点 */
export const ChangedDot = ({ show }: { show: boolean }) => (show ? <span class="rbt-changed" role="img" aria-label={t('有改动，未保存到预设')} title={t('有改动，未保存到预设')} /> : null);
