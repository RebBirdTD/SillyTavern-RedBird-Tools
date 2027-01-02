/**
 * 选模型的菜单，角色档案、预设详情、角色表共用。
 * 第一页是模型。有几个 API 时，最上面多一行「API」，点进去换；只有一个 API 的玩家看不到它。
 * 换 API 时，模型跟着换成那个 API 存着的；之后再选别的模型，只换模型。
 * 没选 API 的，API 跟随全局：以后换全局 API，这里也跟着换。
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { choiceOf } from '../../api/actions';
import { apiTick, liveConn, liveId, loadModels, modelsOf, profiles, profilesOn } from '../../api/bridge';
import { orderApis } from '../../core/apiProfile';
import type { ModelChoice } from '../../core/cards';
import { t } from '../../i18n/i18n';
import { openDrawer } from '../../shell/drawers';
import { globalValue } from '../../tools/env/setup';
import { modelSub } from '../../tools/model';
import { Btn } from '../Btn';
import { MenuFoot, MenuHead, MenuOpt, ModelForm, Pill, type Opt, type PillKind } from './setupParts';

const next = <i class="fa-solid fa-chevron-right rbt-menu-next" aria-hidden="true" />;
const globalNow = () => globalValue('model') as ModelChoice | null;
const apis = () => profiles().filter((p) => p.conn.source);

/** 这里用不着提 API：总共就一个，绑定的也是它 */
export function oneApi(value: ModelChoice | null | undefined): boolean {
  if (!profilesOn()) return false;
  const g = globalNow();
  const saved = apis();
  const unsaved = g && !saved.some((p) => p.id === g.profile) ? 1 : 0;
  return saved.length + unsaved <= 1 && (!value || !!value.follow || !g || (value.profile ? value.profile === g.profile : value.source === g.source));
}

interface Props {
  open: boolean; close: () => void;
  /** 现在绑定的。没有 = 全部跟随全局 */
  value: ModelChoice | null | undefined;
  /** null = 跟随全局。stay：刚换了 API，菜单还开着，可以接着选模型 */
  pick: (m: ModelChoice | null, stay?: boolean) => void;
  /** 绑定是谁的（API 那一行右边的标签） */
  kind?: PillKind; img?: string;
  /** 换 API 先不生效，选了模型或关掉菜单再生效：角色表里一生效，这个菜单就没了 */
  late?: boolean;
  tail?: ComponentChildren;
}

/** 交给 Popup / PickRow 的那几项 */
export function useModelMenu({ open, close, value, pick, kind, img, late, tail }: Props) {
  void apiTick.value;
  const [inApi, setInApi] = useState(false);
  const [draft, setDraft] = useState<ModelChoice | null>(null);
  const waiting = useRef<ModelChoice | null>(null);
  const set = (m: ModelChoice | null) => { waiting.current = m; setDraft(m); };
  useEffect(() => {
    if (open) return;
    setInApi(false);
    const m = waiting.current;
    set(null);
    if (m) pick(m);
  }, [open]);
  const cur = draft ?? value ?? null;
  const g = open ? globalNow() : null;
  const follows = !cur || !!cur.follow;
  /** 列的是哪个 API 的模型 */
  const at = follows ? g : cur;
  useEffect(() => { if (open && at) void loadModels(at); }, [open, at?.profile, at?.at?.url, at?.source]);
  if (!open) return { page: '', options: [] as Opt[] };

  if (inApi) {
    const saved = orderApis(apis(), liveId(), String(g?.profile ?? ''));
    const use = (m: ModelChoice | null, same: boolean) => { setInApi(false); if (same) return; if (late) set(m); else pick(m, true); };
    // 以前绑定的只记了来源（或者那个 API 已经删掉）：照旧换到那个来源，列出来打着勾
    const loose = cur && !follows && !saved.some((p) => p.id === cur.profile) ? [{ key: 'loose', title: modelSub(cur), sub: cur.model, selected: true, onPick: () => setInApi(false) }] : [];
    return {
      page: 'api', back: { title: 'API', on: () => setInApi(false) }, placeholder: t('搜索 API'),
      top: <MenuOpt title={t('跟随全局')} sub={g ? modelSub(g) : undefined} selected={follows} onPick={() => use(null, follows)} />,
      head: t('已保存'),
      options: [...loose, ...saved.map((p): Opt => ({ key: p.id, title: p.name, sub: p.gone ? t('保存的密钥已删除') : [p.conn.model, p.where].filter(Boolean).join(' · '), selected: !follows && cur?.profile === p.id, onPick: () => use(choiceOf(p), !follows && cur?.profile === p.id) }))],
      bottom: <>
        {/* 酒馆的「连接配置」停用时没有存好的 API，来源在这里填 */}
        {!profilesOn() && <><MenuHead>{t('列表里没有，手动填写')}</MenuHead><ModelForm initial={cur ?? undefined} onUse={(m) => { waiting.current = null; pick(m); }} /></>}
        <MenuFoot label={t('API 设置')} onClick={() => { close(); openDrawer('api'); }} />
      </>,
    };
  }

  const one = oneApi(cur);
  const use = (model: string) => {
    waiting.current = null;
    if (!follows && cur) { const { at: place, base, ...rest } = cur; void place; void base; pick({ ...rest, model }); return; }
    pick({ source: g?.source ?? liveConn().source, model, ...(g?.provider !== undefined ? { provider: g.provider } : {}), follow: true });
  };
  const { state, list } = at ? modelsOf(at) : { state: 'none' as const, list: [] };
  const own = cur?.model;
  const all = own && !list.some((o) => o.id === own) ? [{ id: own, label: own }, ...list] : list;
  return {
    page: '', search: true, placeholder: t('搜索或输入模型名'), back: undefined,
    above: one ? undefined : <>
      <button type="button" class="rbt-menu-opt rbt-menu-api" onClick={() => setInApi(true)}>
        <span class="rbt-menu-api-k">API</span><span class="rbt-menu-api-v">{at ? modelSub(at) : t('API 没连上')}</span>
        {follows ? <Pill kind="global" /> : kind && <Pill kind={kind} img={img} />}{next}
      </button>
      <div class="rbt-menu-line rbt-menu-split" />
      <MenuHead>{t('模型')}</MenuHead>
    </>,
    top: follows || one ? <MenuOpt title={t('跟随全局')} sub={g?.model || undefined} selected={!cur} onPick={() => { waiting.current = null; pick(null); }} /> : undefined,
    options: all.map((o): Opt => ({ key: o.id, title: o.label, selected: o.id === own, onPick: () => use(o.id) })),
    typed: (q: string) => (all.some((o) => o.id.toLowerCase() === q.toLowerCase()) ? null : <MenuOpt title={t('使用「{name}」', { name: q })} onPick={() => use(q)} />),
    bottom: <>
      {state === 'busy' && <div class="rbt-menu-note" role="status"><span class="rbt-spin" aria-hidden="true" /> {t('正在读取模型列表')}</div>}
      {(state === 'failed' || state === 'none') && <div class="rbt-menu-note">{t('没有读到模型列表，可以在上面直接输入模型名。')}{state === 'failed' && <Btn small onClick={() => { if (at) void loadModels(at, true); }}>{t('重试')}</Btn>}</div>}
      {tail}
    </>,
  };
}
