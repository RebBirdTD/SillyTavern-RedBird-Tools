/**
 * 选 API 和模型的菜单，角色档案、预设详情、角色表共用。
 * 一次只选一样：第一页选 API，点进去是这个 API 的模型，选了模型才生效。
 * 两种混在一张列表里时，看不出点的是换 API 还是只换模型。
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { modelOpts } from '../../api/pick';
import { liveId, profiles, profilesOn } from '../../api/bridge';
import type { ModelChoice } from '../../core/cards';
import { t } from '../../i18n/i18n';
import { openDrawer } from '../../shell/drawers';
import { currentModel, modelsApply, modelSub } from '../../tools/model';
import { Btn } from '../Btn';
import { TextInput } from '../Field';
import { MenuAct, MenuFoot, MenuHead, ModelForm, type Opt } from './setupParts';

const next = <i class="fa-solid fa-chevron-right rbt-menu-next" aria-hidden="true" />;

interface Api { key: string; name: string; sub: string; value: ModelChoice }

/** value：现在绑定的（打勾）。没有绑定时不打勾 */
function apis(value: ModelChoice | null | undefined): Api[] {
  const list = profiles().filter((p) => p.conn.source).map((p): Api => {
    const mine = value?.profile === p.id;
    return { key: p.id, name: p.name, sub: p.gone ? t('密钥已删除') : mine ? value!.model : p.where, value: { source: p.conn.source, model: mine ? value!.model : p.conn.model ?? '', profile: p.id } };
  });
  // 绑定了模型、没写是哪个 API 的，或者现在连着的还没保存：也要能选它的模型
  const live = modelsApply() && !liveId() ? currentModel() : null;
  const loose = value && !list.some((a) => a.key === value.profile) ? value : live;
  if (loose) {
    const { at, profile, ...rest } = loose;
    void at; void profile;
    list.unshift({ key: 'loose', name: modelSub(rest), sub: [loose === value ? t('未指定 API') : t('未保存'), loose.model].join(' · '), value: rest });
  }
  return list;
}

function NameForm({ initial, onUse }: { initial: string; onUse: (name: string) => void }) {
  const [name, setName] = useState(initial);
  const ok = name.trim().length > 0;
  return (
    <div class="rbt-menu-form">
      <TextInput placeholder={t('模型名')} aria-label={t('模型名')} value={name} onInput={(e) => setName((e.currentTarget as HTMLInputElement).value)} onKeyDown={(e) => { if (e.key === 'Enter' && ok) onUse(name.trim()); }} />
      <Btn kind="primary" small disabled={!ok} onClick={() => onUse(name.trim())}>{t('用这个')}</Btn>
    </div>
  );
}

/** 交给 Popup / PickRow 的那几项。top：第一页最上面的选项（「全局」「不指定」） */
export function useModelMenu({ open, close, value, pick, top }: { open: boolean; close: () => void; value: ModelChoice | null | undefined; pick: (m: ModelChoice) => void; top?: ComponentChildren }) {
  const [at, setAt] = useState('');
  useEffect(() => { if (!open) setAt(''); }, [open]);
  if (!open) return { page: '', options: [] as Opt[] };
  const list = apis(value);
  const api = list.find((a) => a.key === at);
  if (!api) return {
    placeholder: t('搜索 API'), page: '', top, head: t('选择 API'),
    options: list.map((a): Opt => ({ key: a.key, title: a.name, sub: a.sub, trail: next, selected: !!value && (a.key === value.profile || a.key === 'loose' && a.value.source === value.source && a.value.model === value.model), onPick: () => setAt(a.key) })),
    bottom: <>
      {/* 酒馆的「连接配置」停用时没有存好的 API，来源也在这里填 */}
      {!profilesOn() && <><MenuHead>{t('列表里没有，手动填写')}</MenuHead><ModelForm initial={value ?? undefined} onUse={pick} /></>}
      <MenuFoot label={t('API 设置')} onClick={() => { close(); openDrawer('api'); }} />
    </>,
  };
  const known = modelOpts(api.value, pick);
  const own = api.value.model;
  const options = own && !known.some((o) => o.key === own) ? [{ key: own, title: own, onPick: () => pick(api.value) }, ...known] : known;
  const mine = value?.profile ? value.profile === api.key : api.key === 'loose';
  return {
    placeholder: t('搜索模型'), page: api.key,
    top: <MenuAct icon="fa-chevron-left" title={t('所有 API')} onPick={() => setAt('')} />,
    head: t('「{name}」的模型', { name: api.name }),
    options: options.map((o): Opt => ({ ...o, selected: mine && o.key === value?.model })),
    bottom: <>
      {!known.length && <div class="rbt-menu-note">{t('连接这个 API 后，会列出它的其他模型。')}</div>}
      <MenuHead>{t('列表里没有，手动填写')}</MenuHead>
      <NameForm key={api.key} initial="" onUse={(model) => pick({ ...api.value, model })} />
    </>,
  };
}
