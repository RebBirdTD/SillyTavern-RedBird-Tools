/**
 * 「加到快速回复栏」：输入框上方那排多一个按钮，点了打开面板。只在界面上加，不写进玩家的快速回复集。
 * 酒馆切换聊天、改快速回复时会把整排删掉重建，酒馆助手也会换掉它自己造的那排：看着输入框，按钮不在该在的地方就放回去。
 * 按钮从头到尾是同一个元素，只会被挪动，所以不会重复。
 * 别的收纳脚本把它挪到自己那里时，随它去：抢回来会没完没了地互相挪。它不在页面上了才放回来。
 */
import { signal } from '@preact/signals';
import { t } from '../i18n/i18n';
import { saveSettings, settings } from '../st/st';

/** 开关。没设过 = 开 */
export const inQr = signal(true);
export function setInQr(v: boolean): void {
  settings().orbs = { ...settings().orbs, inQr: v };
  saveSettings();
  inQr.value = v;
}

let button: HTMLElement | null = null;
/** 快速回复关着时自己放一排。不用酒馆的 id：酒馆助手会把它当成酒馆的那排来用 */
let ownRow: HTMLElement | null = null;
let watch: MutationObserver | null = null;

function make(open: () => void): HTMLElement {
  const group = document.createElement('div');
  group.className = 'qr--buttons rbt-orb-qr';
  const b = document.createElement('div');
  b.className = 'qr--button menu_button interactable';
  b.tabIndex = 0;
  b.setAttribute('role', 'button');
  const label = document.createElement('div');
  label.className = 'qr--button-label';
  label.textContent = t('悬浮球收纳');
  b.append(label);
  b.addEventListener('click', open);
  group.append(b);
  return group;
}

const isOff = (e: Element): boolean => getComputedStyle(e).display === 'none';
/** 开着「合并」时放在酒馆的那一组里。别的扩展（QR 助手这类收纳）藏起整组，或者只藏里面的按钮，就不能待在里面 */
const stuck = (): boolean => { const p = button?.parentElement; return !!p?.matches('[id="qr--bar"] > .qr--buttons, #qr--popout > .qr--body > .qr--buttons') && (isOff(p) || isOff(button!)); };

/** 弹出窗口 › 酒馆（或酒馆助手）的那排 › 都没有时自己放一排 */
function home(form: Element, outside: boolean): Element {
  const inner = (box: Element) => { if (outside) return null; const e = box.querySelector(':scope > .qr--buttons:not(.rbt-orb-qr)'); return e && !isOff(e) ? e : null; };
  const combined = !!document.querySelector<HTMLInputElement>('#qr--isCombined')?.checked;
  const pop = document.querySelector('#qr--popout > .qr--body');
  if (pop) return (combined && inner(pop)) || pop;
  const bars = [...form.querySelectorAll(':scope > [id="qr--bar"]')];
  const bar = bars.find((x) => !x.classList.contains('TH--qr--bar')) ?? bars[0];
  if (bar) return (combined && inner(bar)) || bar;
  ownRow ??= Object.assign(document.createElement('div'), { className: 'rbt-orb-qrrow' });
  if (ownRow.parentElement !== form) form.prepend(ownRow);
  return ownRow;
}

function place(): void {
  const form = document.getElementById('send_form');
  const out = stuck();
  if (!button || !form || (button.isConnected && button.parentElement !== ownRow && !out)) return;
  const to = home(form, out);
  if (button.parentElement !== to) to.append(button);
  if (ownRow && to !== ownRow) { ownRow.remove(); ownRow = null; }
}

/** 给「排查信息」用：按钮现在在哪、看不看得见。off = 设置里关着 */
export function qrState(): 'off' | 'noInput' | 'gone' | 'hidden' | 'moved' | 'shown' {
  if (!button) return 'off';
  if (!document.getElementById('send_form')?.getClientRects().length) return 'noInput'; // 在首页：整个输入栏都没显示，看不出来
  if (!button.isConnected) return 'gone';
  const b = button.querySelector('.qr--button');
  if (!b) return 'moved';
  const r = b.getBoundingClientRect(), c = getComputedStyle(b);
  if (!r.width || !r.height || c.visibility === 'hidden' || Number(c.opacity) < 0.05) return 'hidden';
  return button.closest('#send_form, #qr--popout') ? 'shown' : 'moved';
}

export function setQrButton(on: boolean, open: () => void): void {
  watch?.disconnect(); watch = null;
  if (!on) { button?.remove(); ownRow?.remove(); button = ownRow = null; return; }
  const form = document.getElementById('send_form');
  if (!form) return;
  button ??= make(open);
  place();
  // 等这一轮改动做完再放，一轮只放一次
  let due: ReturnType<typeof setTimeout> | undefined;
  watch = new MutationObserver(() => { due ??= setTimeout(() => { due = undefined; place(); }, 0); });
  watch.observe(form, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] }); // class：别的扩展用它藏起整组
  watch.observe(document.body, { childList: true }); // 弹出窗口直接放在 body 里
}
