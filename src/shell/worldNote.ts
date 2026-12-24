/**
 * 世界书面板：酒馆的编辑器不会自动打开这张卡的书。换卡或开新聊天后第一次打开面板时，
 * 如果编辑器是空的、或者还停在一本这次没加载的书上，就自动打开这张卡的书。
 * 同一个聊天里，你自己选了别的书就不再动它。
 */
import { chatId as chatNow } from '../st/st';
import { currentBookScopes } from '../tools/flow/capture';
import { openDrawers } from './drawers';

function editorSelect(): HTMLSelectElement | null {
  return document.getElementById('world_editor_select') as HTMLSelectElement | null;
}

function selectedBook(): string {
  const sel = editorSelect();
  return sel && sel.value !== '' ? (sel.selectedOptions[0]?.textContent ?? '') : '';
}

export function openBookInEditor(name: string): void {
  const sel = editorSelect();
  if (!sel) return;
  const opt = [...sel.options].find((o) => o.value !== '' && o.textContent === name);
  if (!opt || sel.value === opt.value) return;
  sel.value = opt.value;
  const $ = window.jQuery;
  if ($) $(sel).trigger('change');
  else sel.dispatchEvent(new Event('change', { bubbles: true }));
}

let autoDoneFor = '';

function autoSelect(): void {
  const chatId = chatNow();
  if (!chatId || autoDoneFor === chatId) return;
  autoDoneFor = chatId;
  const s = currentBookScopes();
  const loaded = [...s.character, ...s.chat, ...s.persona, ...s.global];
  const preferred = [...s.character][0] ?? [...s.chat][0];
  if (!preferred) return;
  const current = selectedBook();
  if (!current || !loaded.includes(current)) openBookInEditor(preferred);
}

export function installWorldNote(): void {
  openDrawers.subscribe((open) => { if (open.includes('worldinfo')) autoSelect(); });
}
