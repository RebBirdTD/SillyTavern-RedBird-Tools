import { compareVersion } from './version';

/**
 * 点了「更新」以后该告诉玩家什么。看装好的到底是哪个版本，不只看酒馆说有没有拉到新内容：
 * 之前更新过还没刷新、装的不是正式版分支、安装来源落后时，酒馆都会说「已是最新」。
 *
 * loaded = 页面上正在跑的版本；disk = 更新后硬盘上的版本；latest = GitHub 正式版的版本。读不到的传 ''。
 * reload = 硬盘上的已经换了，刷新就好；behind = 更新完还是旧的；latest = 确实是最新
 */
export function updateResult(x: { loaded: string; disk: string; latest: string; pulled: boolean }): 'reload' | 'behind' | 'latest' {
  if (x.disk && x.latest && compareVersion(x.latest, x.disk) > 0) return 'behind';
  if (x.pulled || (x.disk && x.disk !== x.loaded)) return 'reload';
  return 'latest';
}

/** 装的来源是不是 GitHub 上的官方仓库（镜像站的地址里也会带着仓库名，不算） */
export const isOfficialRepo = (url: string): boolean =>
  /^(https?:\/\/(www\.)?github\.com\/|git@github\.com:)RebBirdTD\/SillyTavern-RedBird-Tools(\.git)?\/?$/i.test(url.trim());
