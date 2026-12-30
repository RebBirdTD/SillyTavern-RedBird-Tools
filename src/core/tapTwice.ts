export interface SendState {
  /** 输入框里的字，原样（酒馆也不去空格） */
  text: string;
  /** 有还没发出去的附件 */
  file: boolean;
  /** 聊天里最后一条；没有聊天时是 undefined */
  last: { is_user?: boolean } | undefined;
}

/**
 * 点发送要不要再确认一次：没写东西，最后一条又不是自己的，发出去就是让 AI 接着写，多半是碰到的。
 * 最后一条是自己的时，空着发送是在等回复；没有聊天时点了也不会生成。都不拦。
 */
export const emptySend = (s: SendState): boolean => !s.text && !s.file && !!s.last && !s.last.is_user;
