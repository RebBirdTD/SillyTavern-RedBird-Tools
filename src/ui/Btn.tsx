import type { ComponentChildren, JSX } from 'preact';

/**
 * 按钮只有这一个，样子在 btn.css。不要自己写 class="rbt-btn"（styleScale.test.ts 会拦）。
 * - 大小三种：普通；small 给标题旁边、列表行里的；large 给占满一整行的主要操作。
 *   手机上中、小看起来不高，但能点的范围都有 40px。
 * - kind：不写是灰的，大部分按钮用它；primary 蓝色，一屏最多一个；danger 红色，只给删除；quiet 没有底色；
 *   soft 比灰的暗一档，给标题栏上和列表每一行里反复出现的操作。都没有边框。
 */
export type BtnKind = 'primary' | 'quiet' | 'soft' | 'danger';
interface Look { kind?: BtnKind; small?: boolean; large?: boolean; /** 按下去的状态，比如正在「管理」 */ on?: boolean; class?: string }

/** 链接、菜单的触发块不能是 <button>，用它拿到一样的样子 */
export function btnClass({ kind, small, large, on, class: extra }: Look = {}): string {
  return ['rbt-btn', kind && `rbt-btn-${kind}`, small && 'rbt-btn-small', large && 'rbt-btn-large', on && 'active', extra].filter(Boolean).join(' ');
}

type Props = Look & Omit<JSX.IntrinsicElements['button'], 'class' | 'className' | 'type' | 'ref'> & { children?: ComponentChildren };
export function Btn({ kind, small, large, on, class: extra, children, ...rest }: Props) {
  return <button type="button" {...rest} class={btnClass({ kind, small, large, on, class: extra })}>{children}</button>;
}
