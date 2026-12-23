import { signal } from '@preact/signals';
/** 预设面板现在是哪一版（记在工具箱设置 presetEditor 里，见 mount.ts） */
export const psMode = signal<'red' | 'st'>('red');
