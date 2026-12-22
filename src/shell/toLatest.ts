/**
 * 聊天往上翻了一段以后，输入栏右上方淡入一个「↓」，点了回到最新消息。
 * 放在右边不挡正文；按钮放在输入栏（#send_form）里、消息外面：位置跟着输入栏的宽度和高度走，不碰消息本身。
 * 只在三栏界面里显示（shell.css）。
 */
import { t } from '../i18n/i18n';
import { editingMessage } from './older';

/** 往上翻过半屏才显示：刚动一下不出来，免得滑一点就闪出一个按钮 */
const far = (chat: HTMLElement): number => chat.clientHeight / 2;

export function installToLatest(): void {
  const chat = document.getElementById('chat');
  const form = document.getElementById('send_form');
  if (!chat || !form) { setTimeout(installToLatest, 1000); return; }
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'rbt-to-latest fa-solid fa-arrow-down';
  b.title = t('回到最新消息');
  b.setAttribute('aria-label', b.title);
  // 直接跳，不放滚动动画：隔着很多楼时不用等
  b.addEventListener('click', () => { chat.scrollTop = chat.scrollHeight; });
  form.append(b);
  let queued = false;
  // 显示 / 藏起来用 class 切换（不用 hidden），这样能淡入淡出（shell.css）
  const check = () => { queued = false; b.classList.toggle('on', !editingMessage() && chat.scrollHeight - chat.scrollTop - chat.clientHeight > far(chat)); };
  const soon = () => { if (!queued) { queued = true; requestAnimationFrame(check); } };
  chat.addEventListener('scroll', soon, { passive: true });
  // 编辑消息时会上下翻着看，不出来挡着：打开、关掉编辑框时焦点会变
  chat.addEventListener('focusin', soon);
  chat.addEventListener('focusout', soon);
  // 换聊天、加载更早的消息、来了新消息：没滚动，离最底下的距离也变了
  new MutationObserver(soon).observe(chat, { childList: true });
  soon(); // 装上时聊天可能已经停在中间
}
