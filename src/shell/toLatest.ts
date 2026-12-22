/**
 * 聊天翻楼：滚动时输入栏右上方淡入一个「到底」，停下一会儿就淡出。
 * 用鼠标时，移上去在它上方再出现到顶、上一楼、下一楼。
 * 触屏上平时只有「到底」，快速往上翻（在找前面的楼层）时上方多一个「上一楼」，往下翻就收回。
 * 位置跟着输入栏（#send_form）走，不碰消息本身。
 * 电脑上放到正文栏右边的空白里，不压着消息的「⋯」和铅笔；窗口窄、正文拉满时没有空，退回输入栏右上方。
 * 只在三栏界面里显示（shell.css）。
 */
import { ctx } from '../st/st';
import { t } from '../i18n/i18n';
import { sideOffset, stepFloor, upSeeker } from '../core/older';
import { compact } from './Shell';
import { editingMessage, scrollChat } from './older';

/** 离最底下半屏以内不出来：刚动一下就闪出一个按钮会分心 */
const far = (chat: HTMLElement): number => chat.clientHeight / 2;
/** 停下多久淡出：要够把鼠标从正文移到按钮上 */
const LINGER_MS = 2500;
/** 电脑上按钮的直径（和 shell.css 的 --rbt-size 一样） */
const SIZE = 34;

/** 粗细一样的四个线条图标；到顶、到底是「箭头顶着一条线」 */
const ICONS = {
  top: 'M6 4.5h12M12 19.5V9M7.5 13 12 8.5l4.5 4.5',
  up: 'm7 14.5 5-5 5 5',
  down: 'm7 9.5 5 5 5-5',
  bottom: 'M6 19.5h12M12 4.5V15M7.5 11l4.5 4.5 4.5-4.5',
};

function make(icon: keyof typeof ICONS, label: string, run: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[icon]}"/></svg>`;
  b.addEventListener('click', run);
  return b;
}

export function installToLatest(): void {
  const chat = document.getElementById('chat');
  const form = document.getElementById('send_form');
  if (!chat || !form) { setTimeout(installToLatest, 1000); return; }

  /** 上一楼（-1）先回到这一楼的开头，已经在开头才到上一楼；下一楼（1）到下一楼的开头，没有就到底 */
  const step = (dir: -1 | 1) => {
    const top = chat.getBoundingClientRect().top;
    const y = stepFloor([...chat.querySelectorAll(':scope > .mes')].map((m) => m.getBoundingClientRect())
      .filter((r) => r.height > 0).map((r) => r.top - top), dir); // 高度是 0 = 被美化或插件藏起来的楼
    scrollChat(y === null ? (dir < 0 ? 0 : chat.scrollHeight) : chat.scrollTop + y);
  };

  const box = document.createElement('div');
  box.className = 'rbt-to-latest';
  const up = make('up', t('上一楼'), () => step(-1));
  up.className = 'rbt-to-latest-up';
  const more = document.createElement('div');
  more.className = 'rbt-to-latest-more';
  more.append(
    make('top', t('到顶'), () => scrollChat(0)),
    up,
    make('down', t('下一楼'), () => step(1)),
  );
  // 直接跳，不放滚动动画：隔着很多楼时不用等
  box.append(more, make('bottom', t('回到最新消息'), () => scrollChat(chat.scrollHeight)));
  form.append(box);

  /**
   * 摆位置：每次滚动时看一眼，窗口宽度、工具箱开关、正文宽度都会变。
   * 手机上放在输入栏里（键盘弹出时跟着走）；电脑上放在 body 下面：很多美化的聊天区很窄，伸出去的部分会被裁掉。
   */
  const place = () => {
    const home = compact.value ? form : document.body;
    if (box.parentElement !== home) home.append(box);
    if (compact.value) return;
    const f = form.getBoundingClientRect();
    const edge = window.innerWidth - (parseFloat(getComputedStyle(document.body).getPropertyValue('--rbt-R')) || 0);
    const x = sideOffset(f.right, chat.getBoundingClientRect().right, edge, chat.offsetWidth - chat.clientWidth, SIZE);
    // 外面：和一行高的输入栏上下居中；里面：输入栏右上方
    // 只写成变量，由 shell.css 里「在 body 下面」那条用：换到手机布局时不会带着电脑上的坐标跑出窗口
    box.style.setProperty('--rbt-x', `${f.right + (x ?? -4) - SIZE}px`);
    box.style.setProperty('--rbt-y', `${x === null ? f.top - SIZE - 8 : f.bottom - (42 + SIZE) / 2}px`);
  };

  /** 手机上点过以后，浏览器会一直当它「停在上面」，所以只认鼠标 */
  const mouse = window.matchMedia('(hover: hover) and (pointer: fine)');
  const hovered = () => mouse.matches && (box.matches(':hover') || !!box.querySelector(':focus-visible'));
  const seeker = upSeeker();
  let timer = 0;
  /** 收起来；下次出来从头判断 */
  const off = () => { box.classList.remove('on', 'seek'); seeker.reset(); };
  const hide = () => {
    // 鼠标还停在上面（连着翻楼）：不收
    if (hovered()) { timer = window.setTimeout(hide, LINGER_MS); return; }
    off();
  };
  let queued = false;
  // 显示 / 藏起来用 class 切换（不用 hidden），这样能淡入淡出（shell.css）
  const check = () => {
    queued = false;
    const on = !editingMessage() && (chat.scrollHeight - chat.scrollTop - chat.clientHeight > far(chat) || (box.classList.contains('on') && hovered()));
    clearTimeout(timer);
    if (!on) { off(); return; }
    place();
    box.classList.toggle('seek', seeker.move(performance.now(), chat.scrollTop, chat.scrollHeight, chat.clientHeight));
    box.classList.add('on');
    timer = window.setTimeout(hide, LINGER_MS);
  };
  const soon = () => { if (!queued) { queued = true; requestAnimationFrame(check); } };
  chat.addEventListener('scroll', soon, { passive: true });
  // 窗口、工具箱、输入栏高度变了：等它们真的变完再摆（窗口的 resize 事件来得太早，那时宽度还是旧的）
  const moved = new ResizeObserver(() => { if (box.classList.contains('on')) soon(); });
  moved.observe(chat);
  moved.observe(form);
  // 开关左栏：聊天区平移、大小不变，移完再摆一次
  document.getElementById('sheld')?.addEventListener('transitionend', () => { if (box.classList.contains('on')) soon(); });
  // 拖工具箱的边：聊天区可能只平移
  new MutationObserver(() => { if (box.classList.contains('on')) soon(); }).observe(document.body, { attributes: true, attributeFilter: ['style'] });
  // 换聊天、回首页：马上收起来，不等淡出
  ctx().eventSource.on(ctx().eventTypes.CHAT_CHANGED, off);
  // 编辑消息时会上下翻着看，不出来挡着：打开编辑框时焦点会变，马上收起来
  chat.addEventListener('focusin', () => { if (editingMessage()) soon(); });
}
