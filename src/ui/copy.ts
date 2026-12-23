/**
 * 同一件事在好几个地方说的文字，只写在这里一份：扩展设置、全局工具箱 › 美化、提示和确认框都从这里取，
 * 改一处，各处一起变。
 *
 * 说法的顺序：先说红鸟适配美化的好处、推荐用它，再说别人的美化可能有什么问题。不劝人去关掉。
 */

import { t } from '../i18n/i18n';

/** 工具箱自己那三套美化（深色 / 浅色 / 护眼）在界面上的名字。各处都用这一个名字。 */
export const LOOK_NAME = t('红鸟适配美化');

export const LOOK_COPY = {
  /** 扩展设置「界面」里的美化开关 */
  lookLabel: LOOK_NAME,
  // 「更流畅」有依据：这套美化关掉了背景模糊，实测每打一个字到画面刷新从 38–69ms 降到约 25ms（见 look.css）
  lookDesc: t('专为三栏界面和手机做，不会错位。去掉了耗性能的背景模糊，打字和滚动更流畅。在全局工具箱 › 美化里可以换成深色、浅色或护眼，也能改强调色。'),
  /** 扩展设置和全局工具箱 › 美化 里的手机消息排版开关 */
  mesLayoutLabel: t('手机沉浸阅读'),
  mesLayoutDesc: t('用{look}时，头像放到名字旁边，正文铺满屏幕宽。用别的美化时，按那个美化的排版显示。', { look: LOOK_NAME }),
  /** 全局工具箱 › 美化：「红鸟适配美化」下面的灰字 */
  builtInHint: t('专为三栏界面和手机做，推荐使用'),
  /** 全局工具箱 › 美化 › 美化库：红鸟适配美化那一块的说明 */
  libPitch: t('专为三栏界面和手机做，不会错位，打字和滚动更流畅。点一套就换上。'),
  /** 美化库：别人做的美化那一块的说明 */
  libOthers: t('装在酒馆里的其他美化。点开可以设为全局、写备注。'),
  /** 别人做的美化可能有什么问题（美化页的说明、换美化的确认框都用） */
  othersRisk: t('别人的美化是按酒馆原版界面做的，在三栏界面里有的地方可能错位，手机上更明显。'),
  recommend: t('推荐用{look}，它专为三栏界面和手机做，打字和滚动也更流畅。', { look: LOOK_NAME }),
  noAdapt: t('工具箱不会为单个美化做适配，有问题请找美化作者。'),
  /** 在酒馆「用户设置 › 界面主题」里换了主题（红鸟适配美化随之关掉）时的提示；点提示换回来 */
  switched: (name: string, hasCss: boolean) =>
    hasCss
      ? t('已换成「{name}」，{look}已关掉。别人的美化在三栏界面里有的地方可能错位，手机上更明显。点这里换回{look}。', { name, look: LOOK_NAME })
      : t('已换成「{name}」，{look}已关掉。点这里换回{look}。', { name, look: LOOK_NAME }),
  /** 用着别人带样式的美化时，提醒一次（手机、电脑各一句）；点提示换成红鸟适配美化 */
  phoneTip: t('手机上推荐用{look}：专为手机做，正文铺满屏幕，读起来更沉浸。点这里换成{look}。', { look: LOOK_NAME }),
  deskTip: t('推荐用{look}：专为三栏界面做，不会错位，打字和滚动也更流畅。你现在用的美化改了界面样式，有的地方可能错位。点这里换成{look}。', { look: LOOK_NAME }),
  /** 换成别人美化时的附注 */
  willTurnOff: t('现在用的是{look}。换成这个会把它关掉。', { look: LOOK_NAME }),
  importTurnsOff: t('会关掉{look}', { look: LOOK_NAME }),
} as const;

/** 信息流 › 用量、花费、用时（生成中的小红鸟、聊天里那一行、信息流里的开关和花费）。按 DESIGN.md「文案」写。 */
export const USAGE_COPY = {
  liveWait: t('等待回复'),
  liveThink: t('正在思考'),
  liveWrite: t('正在写正文'),
  liveDone: t('写完了'),
  liveStopped: t('已停止'),
  liveTokens: (n: number) => `${n.toLocaleString('zh-CN')} tokens`,
  liveAbout: (m: string) => t('约 {m}', { m }),
  liveStalled: (d: string) => t('已经 {d}没收到新内容', { d }),
  /** 生成时写了多少字（字数是准的；tokens 要写完接口才给，生成时不估） */
  liveChars: (n: number) => t('{n} 字', { n: n.toLocaleString('zh-CN') }),
  /** 聊天里那一行：总花费后面括号里，其他插件在后台找 AI 花的那部分 */
  sideCost: (m: string) => t('（含扩展费用 {m}）', { m }),
  showTitle: t('聊天显示设置'),
  showFloor: t('楼层号'),
  showTimer: t('回复用时'),
  // 酒馆每一楼（用户和 AI 都有）的 Token 数：不叫「回复」，用户那一楼也有
  showTokens: t('Token 数'),
  showCost: t('回复费用'),
  showBird: t('小红鸟状态栏'),
  /** 两组开关的小标题：手机上那一行在名字下面，电脑上在头像下面 */
  showUnderAvatar: (phone: boolean) => (phone ? t('每楼名字下方') : t('每楼头像下方')),
  showBottom: t('最新一楼底部'),
  /** 用别人做的美化时，每一楼那一组下面的说明 */
  showOthersLook: t('用其他美化时，每楼不显示「回复费用」。'),
  /** 收起时右边：开着的那几项；都没开 */
  showNone: t('都关了'),
  chatTotalSub: (n: number) => t('共 {n} 次回复（含重新生成）· 含扩展费用', { n }),
  chatTokensSub: (n: number) => t('输入 + 回复 · 共 {n} 次回复（含重新生成）· 接口未返回花费', { n }),
  noMoney: t('接口未返回本轮的花费。'),
  balanceFail: t('没能获取 OpenRouter 余额。'),
  bill: t('查看 OpenRouter 账单 ↗'),
  since: (d: string) => t('花费记录自 {d} 起。', { d }),
} as const;
