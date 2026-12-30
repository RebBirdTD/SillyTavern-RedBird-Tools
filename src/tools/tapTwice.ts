/**
 * 防止误触发送和停止（设置里打开）：输入框空着时点发送、生成时点停止，第一下只提示，3 秒内再点一下才算。
 * 发送和停止在同一个位置，连点两下发送，第二下也不会马上停掉。
 * 只拦手指和鼠标真的点下去的：回车、Esc、快捷回复、别的扩展和脚本触发的照旧。
 * 在 window 的捕获阶段拦下，酒馆和别的扩展都收不到第一下；第二下原样放过去，发送和停止还是酒馆自己做。
 */
import { emptySend } from '../core/tapTwice';
import { t } from '../i18n/i18n';
import { ctx, settings } from '../st/st';

const WAIT_MS = 3000;
const CLASS = 'rbt-tap-again';

const lastMessage = () => ctx().chat?.at(-1);

function sendIsEmpty(): boolean {
  const file = document.getElementById('file_form_input') as HTMLInputElement | null;
  const box = document.getElementById('send_textarea') as HTMLTextAreaElement | null;
  return !!box && emptySend({ text: box.value, file: !!file?.files?.length, last: lastMessage() });
}

/** 点了第一下、在等第二下的按钮 */
let waiting: { button: HTMLElement; until: number; end: () => void } | null = null;

function ask(button: HTMLElement, text: string, still: () => boolean): void {
  const tip = document.createElement('div');
  tip.className = 'rbt-tap-tip';
  tip.setAttribute('role', 'status');
  document.body.append(tip);
  tip.textContent = text;
  button.classList.add(CLASS);
  const until = Date.now() + WAIT_MS;
  /** 贴在按钮正上方，尖角对着按钮。按量到的差值挪，页面上别的样式改了定位的起点也不会偏 */
  const place = () => {
    const b = button.getBoundingClientRect(), r = tip.getBoundingClientRect();
    const mid = b.left + b.width / 2;
    const left = Math.max(8, Math.min(mid - r.width / 2, window.innerWidth - r.width - 8));
    const move = (side: 'left' | 'top', by: number) => { if (Math.abs(by) >= 1) tip.style[side] = `${(parseFloat(tip.style[side]) || 0) + by}px`; };
    move('left', left - r.left);
    move('top', b.top - r.height - 10 - r.top);
    tip.style.setProperty('--rbt-x', `${mid - left}px`);
  };
  // 键盘收起、写完了、换了聊天、开始打字：跟着挪，或者马上收掉
  const timer = setInterval(() => {
    if (Date.now() >= until || !button.getClientRects().length || !still()) end();
    else place();
  }, 100);
  const end = () => {
    clearInterval(timer);
    tip.remove();
    button.classList.remove(CLASS);
    waiting = null;
  };
  waiting = { button, until, end };
  place();
}

export function installTapTwice(): void {
  // 一条回复结束了，点过的那一下就不算了：群聊里下一个角色会接着写，用的还是同一个停止按钮
  const { eventSource, eventTypes } = ctx();
  for (const type of [eventTypes.GENERATION_ENDED, eventTypes.GENERATION_STOPPED]) eventSource.on(type, () => waiting?.end());
  // 点下去的时候在不在打字。等到 click，焦点已经移到按钮上了
  let typing = false;
  window.addEventListener('pointerdown', () => { typing = document.activeElement?.id === 'send_textarea'; }, true);
  window.addEventListener('click', (e) => {
    if (!e.isTrusted) return;
    const target = e.target instanceof Element ? e.target : null;
    const button = target?.closest<HTMLElement>('#send_but, #mes_stop') ?? null;
    // 页面卡住时上面的定时器会晚到，所以点的这一刻再核对一次时间
    const again = !!waiting && waiting.button === button && Date.now() < waiting.until;
    waiting?.end();
    if (again || !button || !settings().tapTwice) return;
    const stop = button.id === 'mes_stop';
    if (!stop && !sendIsEmpty()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    // 打开着的菜单靠「点了别处」收起，这一下它们收不到：替它在输入栏上点一下。
    // 酒馆发送后要不要回到输入框，看之前点的是不是输入框：本来在打字才点输入框，不然手机会弹出键盘
    document.getElementById(typing ? 'send_textarea' : 'send_form')?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    // 停止不看最后一条：刚开始生成时，聊天里会多出一条新的
    const last = lastMessage();
    ask(button, stop ? t('再点一次停止') : t('再点一次，让 AI 继续生成'), stop ? () => true : () => lastMessage() === last && sendIsEmpty());
  }, true);
}
