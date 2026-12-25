/** 列表里画出球的样子：照着它的底色和图标画一个小的，不复制它的元素（复制会带上它的脚本和样式）。 */
interface Face { bg: string; img?: string; icon?: string; text?: string; color: string }

const clear = (c: string) => !c || c === 'transparent' || /,\s*0\)$/.test(c);

function readFace(el: Element): Face {
  const all = [el, ...(el.shadowRoot?.querySelectorAll('*') ?? []), ...el.querySelectorAll('*')].slice(0, 60);
  const face: Face = { bg: '', color: getComputedStyle(el).color };
  for (const e of all) {
    const c = getComputedStyle(e);
    if (!face.bg) { if (c.backgroundImage !== 'none') face.bg = `${c.backgroundImage} center / cover`; else if (!clear(c.backgroundColor)) face.bg = c.backgroundColor; }
    if (face.img || face.icon) continue;
    if (e instanceof HTMLImageElement && e.currentSrc) face.img = e.currentSrc;
    else if (e instanceof SVGSVGElement) {
      const s = e.cloneNode(true) as SVGSVGElement;
      s.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      s.style.color = c.color;
      // 颜色和线条常写在页面的样式里，单独拿出来画时要带上
      const from = [e, ...e.querySelectorAll('*')], to = [s, ...s.querySelectorAll<SVGElement>('*')];
      from.slice(0, 40).forEach((x, i) => { const q = getComputedStyle(x); for (const k of ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'opacity']) to[i].style.setProperty(k, q.getPropertyValue(k)); });
      // 当成图片画：里面的脚本不会运行
      face.img = `data:image/svg+xml;utf8,${encodeURIComponent(new XMLSerializer().serializeToString(s))}`;
    } else {
      const fa = [...e.classList].filter((x) => /^fa([srb]|-.+)?$/.test(x));
      if (fa.length > 1) { face.icon = fa.join(' '); face.color = c.color; }
    }
  }
  const text = (el.textContent ?? '').trim().slice(0, 40);
  if (!face.img && !face.icon && text && !el.querySelector('style')) face.text = [...new Intl.Segmenter().segment(text)][0]?.segment;
  return face;
}

const seen = new WeakMap<Element, Face>();
/** 找到球的时候就记下样子：有的球会不停重建，等画列表时原来那个已经不在页面上了 */
export function faceOf(el: Element): Face {
  let f = seen.get(el);
  if (!f) {
    try { f = readFace(el); } catch { f = { bg: '', color: '' }; }
    seen.set(el, f);
  }
  return f;
}

export function OrbFace({ el }: { el: Element }) {
  const f = faceOf(el);
  return (
    <span class="rbt-orb-face" style={{ background: f.bg || undefined, color: f.color || undefined }} aria-hidden="true">
      {f.img ? <img src={f.img} alt="" class={f.img.startsWith('data:image/svg') ? 'svg' : ''} /> : f.icon ? <i class={f.icon} /> : f.text ? f.text : !f.bg.includes('url(') && <i class="fa-regular fa-circle-dot" />}
    </span>
  );
}
