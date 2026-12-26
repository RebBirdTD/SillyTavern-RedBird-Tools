import type { JSX, Ref } from 'preact';

/**
 * 单行输入框和搜索框，样子在 field.css。多行的用 LongField。
 * 不要自己写 <input>（styleScale.test.ts 会拦）。高度和按钮一样：电脑 32px，手机 34px，放在同一行正好对齐。
 */
type InputProps = Omit<JSX.IntrinsicElements['input'], 'class' | 'className' | 'ref'>;

export function TextInput({ class: extra = '', inputRef, ...rest }: InputProps & { /** 只写宽度和它在那一行里怎么排 */ class?: string; inputRef?: Ref<HTMLInputElement> }) {
  return <input type="text" {...rest} ref={inputRef} class={`text_pole rbt-input rbt-in ${extra}`.trim()} />;
}

export function SearchBox({ value, onInput, placeholder, class: extra = '' }: { value: string; onInput: (q: string) => void; placeholder: string; class?: string }) {
  return (
    <label class={`rbt-search ${extra}`.trim()}>
      <i class="fa-solid fa-magnifying-glass" aria-hidden="true" />
      <input type="search" placeholder={placeholder} aria-label={placeholder} value={value} onInput={(e) => onInput(e.currentTarget.value)} />
    </label>
  );
}
