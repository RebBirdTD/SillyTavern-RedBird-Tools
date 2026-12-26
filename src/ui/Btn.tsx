import type { ComponentChildren, JSX } from 'preact';

/**
 * 按钮只有这一个，样子在 btn.css。不要自己写 class="rbt-btn"（styleScale.test.ts 会拦）。
 * - 大小两种：普通；small 给标题旁边、列表行里的。手机上都会自动变高。
 * - kind：不写是灰的；primary 一屏最多一个；tool 列表上面那一排（管理、新建、切换），比搜索框和行更亮；
 *   quiet 没有底色；outline 描边，给「取消××」用，和「设为××」分得开；danger 删除。
 */
export type BtnKind = 'primary' | 'tool' | 'quiet' | 'outline' | 'danger';
interface Look { kind?: BtnKind; small?: boolean; /** 按下去的状态，比如正在「管理」 */ on?: boolean; class?: string }

/** 链接、菜单的触发块不能是 <button>，用它拿到一样的样子 */
export function btnClass({ kind, small, on, class: extra }: Look = {}): string {
  return ['rbt-btn', kind && `rbt-btn-${kind}`, small && 'rbt-btn-small', on && 'active', extra].filter(Boolean).join(' ');
}

type Props = Look & Omit<JSX.IntrinsicElements['button'], 'class' | 'className' | 'type' | 'ref'> & { children?: ComponentChildren };
export function Btn({ kind, small, on, class: extra, children, ...rest }: Props) {
  return <button type="button" {...rest} class={btnClass({ kind, small, on, class: extra })}>{children}</button>;
}
