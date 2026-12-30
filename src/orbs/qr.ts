/**
 * 「加到快速回复栏」：输入框上方那排多一个按钮，点了打开面板。只在界面上加，不写进玩家的快速回复集。
 * 酒馆切换聊天、改快速回复时会把整排删掉重建，酒馆助手也会换掉它自己造的那排：看着输入框，按钮不在该在的地方就放回去。
 * 按钮从头到尾是同一个元素，只会被挪动，所以不会重复。
 * 开着「合并」时和快速回复在同一组：别的扩展收起整组，它跟着收起，不移到外面（用户定的：和别的快速回复按钮一样）。
 * 别的收纳脚本把它挪到自己那里时，随它去：抢回来会没完没了地互相挪。它不在页面上了才放回来。
 */
import { signal } from '@preact/signals';
import { t } from '../i18n/i18n';
import { APP_NAME, saveSettings, settings } from '../st/st';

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

const ID = 'rbt-orbs-qr';
const GROUP = 'qr--buttons rbt-orb-qr';

function make(open: () => void): HTMLElement {
  const group = document.createElement('div');
  group.className = GROUP;
  group.id = ID; // 登记的是整组：收纳扩展按组显示和隐藏，真的快速回复集也是整组
  // 它的菜单点的也是登记的这个元素。手指点到按钮旁边的空白不算（原版界面里这一组占满一整行）
  group.addEventListener('click', (e) => { if (e.target === group && !e.isTrusted) open(); });
  const b = document.createElement('div');
  b.className = 'qr--button menu_button interactable';
  b.title = t('悬浮球收纳');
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

/**
 * 登记给收纳快速回复的扩展（QR 助手公开的接口，见它的使用说明）：它收起快速回复时，这个按钮也列进它的菜单、能加白名单，和真的快速回复一样。
 * 它只认真的快速回复集和登记过的；不登记，整组收起后哪里都找不到这个按钮。没装它时只是多一个没人读的数组。
 */
function register(): void {
  const w = window as unknown as { qrAssistantExtensionApi?: { dom_id: string; group_name: string; button_name: string }[] };
  const list = (w.qrAssistantExtensionApi ??= []);
  if (Array.isArray(list) && !list.some((x) => x?.dom_id === ID)) list.push({ dom_id: ID, group_name: APP_NAME, button_name: t('悬浮球收纳') });
}

/** 弹出窗口 › 酒馆（或酒馆助手）的那排 › 都没有时自己放一排 */
function home(form: Element): Element {
  const inner = (box: Element) => box.querySelector(':scope > .qr--buttons:not(.rbt-orb-qr)');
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
  if (!button || !form || (button.isConnected && button.parentElement !== ownRow)) return;
  const to = home(form);
  if (button.parentElement !== to) { button.className = GROUP; to.append(button); } // 真的快速回复每次都是重建的：别的扩展加在上面的隐藏标记不带到新位置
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
  register();
  place();
  // 等这一轮改动做完再放，一轮只放一次
  let due: ReturnType<typeof setTimeout> | undefined;
  watch = new MutationObserver(() => { due ??= setTimeout(() => { due = undefined; place(); }, 0); });
  watch.observe(form, { childList: true, subtree: true });
  watch.observe(document.body, { childList: true }); // 弹出窗口直接放在 body 里
}
