/**
 * 聊天翻楼：离开最新消息时，输入栏右上方出现「到底」。
 * 用鼠标时，滚动才出现，停下一会儿就淡出；移上去在它上方再出现到顶、上一楼、下一楼。
 * 触屏上一直在，回到最新消息才收；翻过最后两楼以后，滑动时上方多一个「上一楼」，停下一会儿就收。
 * 位置跟着输入栏（#send_form）走，不碰消息本身。
 * 电脑上放到正文栏右边的空白里，不压着消息的「⋯」和铅笔；窗口窄、正文拉满时没有空，退回输入栏右上方。
 * 只在三栏界面里显示（shell.css）。
 */
import { ctx } from '../st/st';
import { t } from '../i18n/i18n';
import { sideOffset, stepFloor } from '../core/older';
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
  const step = (dir: -1 | 1, again = true) => {
    const top = chat.getBoundingClientRect().top;
    // TauriTavern 虚拟化：滑得很快时，屏幕上暂时是还没换上楼层的空位，附近没有楼可去。等它换上再翻，不然会一下跳到头或尾
    const blank = [...chat.querySelectorAll(':scope > tt-chat-spacer')].some((e) => { const r = e.getBoundingClientRect(); return r.top <= top && r.bottom > top + 1; });
    if (blank) { if (again) setTimeout(() => step(dir, false), 300); return; }
    const y = stepFloor([...chat.querySelectorAll(':scope > .mes')].map((m) => m.getBoundingClientRect())
      .filter((r) => r.height > 0).map((r) => r.top - top), dir); // 高度是 0 = 被美化或插件藏起来的楼
    scrollChat(y === null ? (dir < 0 ? 0 : chat.scrollHeight) : chat.scrollTop + y);
  };

  /** 屏幕最上面已经是倒数第三楼或更早的 */
  const pastLastTwo = (): boolean => {
    const top = chat.getBoundingClientRect().top;
    let seen = 0;
    for (let m = chat.lastElementChild; m; m = m.previousElementSibling) {
      if (!m.matches('.mes')) continue;
      const r = m.getBoundingClientRect();
      if (r.height > 0 && ++seen === 2) return r.top > top + 1;
    }
    return false;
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
    // 直接量工具箱，不读 --rbt-R：读到的是算式，不是数字
    const edge = document.querySelector('.rbt-dock')?.getBoundingClientRect().left ?? window.innerWidth;
    const x = sideOffset(f.right, chat.getBoundingClientRect().right, edge, chat.offsetWidth - chat.clientWidth, SIZE);
    // 外面：和一行高的输入栏上下居中；里面：输入栏右上方
    // 只写成变量，由 shell.css 里「在 body 下面」那条用：换到手机布局时不会带着电脑上的坐标跑出窗口
    box.style.setProperty('--rbt-x', `${f.right + (x ?? -4) - SIZE}px`);
    box.style.setProperty('--rbt-y', `${x === null ? f.top - SIZE - 8 : f.bottom - (42 + SIZE) / 2}px`);
  };

  /** 手机上点过以后，浏览器会一直当它「停在上面」，所以只认鼠标 */
  const mouse = window.matchMedia('(hover: hover) and (pointer: fine)');
  const hovered = () => mouse.matches && (box.matches(':hover') || !!box.querySelector(':focus-visible'));
  let timer = 0;
  let editing = 0;
  const off = () => { clearTimeout(timer); box.classList.remove('on', 'seek'); };
  const hide = () => {
    if (!mouse.matches) { box.classList.remove('seek'); return; }
    // 鼠标还停在上面（连着翻楼）：不收
    if (hovered()) { timer = window.setTimeout(hide, LINGER_MS); return; }
    off();
  };
  let queued = false;
  /** 真的滑动了才出「上一楼」，不是只因为窗口、输入栏变了 */
  let scrolled = false;
  // 显示 / 藏起来用 class 切换（不用 hidden），这样能淡入淡出（shell.css）
  const check = () => {
    queued = false;
    const moving = scrolled;
    scrolled = false;
    const rest = chat.scrollHeight - chat.scrollTop - chat.clientHeight;
    // 鼠标还在按钮上（连着翻楼）：半屏以内也留着，真的到底了才收
    const away = rest > far(chat) || (rest > 1 && box.classList.contains('on') && hovered());
    // 离底部够远才去找编辑框：找它要翻整个页面，AI 输出时这里几乎每一帧都跑
    if (!away || editingMessage()) {
      off();
      // 触屏上编辑完（保存、取消）要马上回来：编辑框什么时候真的收起没有事件，编辑时每半秒看一眼
      if (away && !mouse.matches) { clearTimeout(editing); editing = window.setTimeout(soon, 500); }
      return;
    }
    place();
    box.classList.add('on');
    // 已经在最上面：到顶、上一楼没有用了。上面又加载出消息时位置会变，跟着再出来
    const atTop = chat.scrollTop <= 1;
    box.classList.toggle('top', atTop);
    // 用键盘按的「到顶」：它自己要收了，焦点交给还在的按钮，不然会丢
    if (atTop && more.contains(document.activeElement) && document.activeElement !== more.lastElementChild) (more.lastElementChild as HTMLElement).focus();
    if (!mouse.matches) {
      if (!moving) return;
      box.classList.toggle('seek', !atTop && pastLastTwo());
    }
    clearTimeout(timer);
    timer = window.setTimeout(hide, LINGER_MS);
  };
  const soon = () => { if (!queued) { queued = true; requestAnimationFrame(check); } };
  chat.addEventListener('scroll', () => { scrolled = true; soon(); }, { passive: true });
  // 窗口、工具箱、输入栏高度变了：等它们真的变完再摆（窗口的 resize 事件来得太早，那时宽度还是旧的）
  let last: Element | null = null;
  // 触屏上「到底」一直在：键盘弹出、回复变长、换聊天以后，不滑动也可能离最新消息远了，要重新看一眼
  // 用鼠标时不看回复变长：不然边生成边重新计时，按钮一直不淡出
  const moved = new ResizeObserver((list) => { if (!mouse.matches || (box.classList.contains('on') && list.some((e) => e.target !== last))) soon(); });
  moved.observe(chat);
  moved.observe(form);
  const watchLast = () => {
    // 最后一条消息：它后面可能还有别的东西（小红鸟的状态行）
    let m = chat.lastElementChild;
    while (m && !m.matches('.mes')) m = m.previousElementSibling;
    if (m === last) return;
    if (last) moved.unobserve(last);
    if (m) moved.observe(m);
    last = m;
  };
  watchLast();
  new MutationObserver(watchLast).observe(chat, { childList: true });
  // 开关左栏：聊天区平移、大小不变，移完再摆一次
  document.getElementById('sheld')?.addEventListener('transitionend', () => { if (box.classList.contains('on')) soon(); });
  // 拖工具箱的边：聊天区可能只平移
  new MutationObserver(() => { if (box.classList.contains('on')) soon(); }).observe(document.body, { attributes: true, attributeFilter: ['style'] });
  // 换聊天、回首页：马上收起来，不等淡出。触屏上新聊天不一定停在最底下，画完再看一眼
  ctx().eventSource.on(ctx().eventTypes.CHAT_CHANGED, () => { off(); if (!mouse.matches) setTimeout(soon, 300); });
  // 编辑消息时会上下翻着看，不出来挡着：打开编辑框时焦点会变，马上收起来
  chat.addEventListener('focusin', () => { if (editingMessage()) soon(); });
}
