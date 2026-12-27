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

/**
 * 只有图标的按钮，样子也在 btn.css。只有两种：
 * - fill 有灰底：挨着文字按钮、开关、大标题。和 Btn 一样高；small 配 small 的 Btn。
 * - 不写：没有底，移上去才有。用在已经有底色的条里、卡片标题、输入框标题旁边，还有关掉一条提醒的 ✕。
 * 手机上看着小，能点的范围都有 40px。
 */
interface IconLook { fill?: boolean; small?: boolean; class?: string }
export function iconBtnClass({ fill, small, class: extra }: IconLook = {}): string {
  return ['rbt-ib', fill && 'fill', small && 'small', extra].filter(Boolean).join(' ');
}
type IconProps = IconLook & Omit<Props, keyof Look | 'children' | 'title'> & { /** 图标的名字，比如 fa-pen */ icon: string; /** 鼠标停在上面的说明，也读给读屏软件听 */ label: string };
export function IconBtn({ icon, label, fill, small, class: extra, ...rest }: IconProps) {
  return <button type="button" title={label} aria-label={label} {...rest} class={iconBtnClass({ fill, small, class: extra })}><i class={/^fa-(regular|brands) /.test(icon) ? icon : `fa-solid ${icon}`} aria-hidden="true" /></button>;
}

/** 一句话里、一段字下面的链接式按钮：蓝字，没有底。字号跟着周围的字 */
export function LinkBtn({ class: extra, children, ...rest }: { class?: string; children?: ComponentChildren } & Omit<Props, keyof Look>) {
  return <button type="button" {...rest} class={['rbt-linkbtn', extra].filter(Boolean).join(' ')}>{children}</button>;
}
