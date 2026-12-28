/** 把图片缩到指定的宽；特别长的（长截图）只留上面一段，太高的画布手机内存不够。画不出来 = null 或抛出错误。type 不写时存成 PNG。 */
export async function shrinkImage(file: Blob, width: number, type?: string): Promise<Blob | null> {
  let bmp: ImageBitmap | undefined;
  try {
    // 有的浏览器不认缩小的参数：先整张解开，画完马上放掉
    bmp = await createImageBitmap(file, { resizeWidth: width, resizeQuality: 'medium' }).catch(() => createImageBitmap(file));
    const cv = document.createElement('canvas');
    cv.width = width; cv.height = Math.min(width * 4, Math.max(1, Math.round(width * bmp.height / bmp.width)));
    const g = cv.getContext('2d')!;
    // JPEG 没有透明，不垫底色会变成黑的
    if (type === 'image/jpeg') { g.fillStyle = 'white'; g.fillRect(0, 0, cv.width, cv.height); }
    g.drawImage(bmp, 0, 0, cv.width, width * bmp.height / bmp.width);
    return await new Promise<Blob | null>((ok) => cv.toBlob(ok, type, 0.85));
  } finally { bmp?.close(); }
}
