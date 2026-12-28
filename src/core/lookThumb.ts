/**
 * 美化预览图的小图。
 * 上传时另存一张缩小的给列表用，文件名和原图只差结尾：`…-t.png` 的小图是 `…-s.jpg`。
 * 用文件名记，不多存一个字段：换图、同步、旧版本改过备注，都不会出现小图和原图对不上。
 */
const BIG = /-t\.\w+$/;

/** 列表里用哪张图：有小图用小图；以前上传的没有小图，用原图 */
export const thumbOf = (path: string): string => path.replace(BIG, '-s.jpg');

/**
 * 这张预览图是哪几个文件：显示时按这个找，换图、移除时一起删。
 * 只认工具箱自己存的：导入的存档里可能写着别的文件或外部网址，不加载，更不能删。
 */
export const filesOf = (path: string): string[] => (/^\/?user\/files\/rbt-look-preview-[\w-]+\.\w+$/.test(path) ? [...new Set([path, thumbOf(path)])] : []);

/** 小图的宽：列表里只露出中间一块（见 .rbt-look-art 的 .tall），这么宽在手机上才清楚 */
export const THUMB_W = 480;

/** 美化的底色常常是半透明的，小样后面没有背景图可透，按不透明画。完全透明 = '' */
export function solid(color: unknown): string {
  // 别人做的美化文件里，颜色可能不是文字
  const c = typeof color === 'string' ? color.trim() : '';
  const m = /^rgba\(\s*([^,]+),\s*([^,]+),\s*([^,]+),\s*([^)]+)\)$/.exec(c);
  if (!m) return c;
  return parseFloat(m[4]) === 0 ? '' : `rgb(${m[1]}, ${m[2]}, ${m[3]})`;
}
