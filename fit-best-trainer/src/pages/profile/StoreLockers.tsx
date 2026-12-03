import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import PageHeader from '../../components/PageHeader'
import { request } from '../../api/client'
import { useAuth } from '../../context/AuthContext'

const api = '/me/lockers'
const card = 'space-y-3 rounded-lg border border-border bg-surface p-4'
const button = 'inline-flex min-h-11 items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium disabled:opacity-50'
const openLabel: Record<string, string> = {
  pending: '正在确认开柜结果', opened: '已开柜', not_opened: '柜门未打开', unknown: '开柜结果待核实',
  acknowledged: '柜机已受理开柜',
}
const boxLabel = { mine: '我在使用', available: '空闲', occupied: '使用中', unavailable: '暂不可用' }

type Gym = { id: string; name: string; can_store: boolean }
type Box = {
  id: string; cabinet: string; lockNo: number; state: keyof typeof boxLabel; useId: string | null
  online: boolean; gymActive: boolean; contact: string; lastKind: string | null; lastResult: string | null
  lockTelemetry?: boolean
}
type BoxList = { gym: Gym; canStore: boolean; boxes: Box[] }
type Result = { result: string }
type Open = 'deposit' | 'add' | 'pickup'
const pickupAccepted = (result: string | null) => result === 'opened' || result === 'acknowledged'

export default function StoreLockers() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const userId = user?.id
  const [params, setParams] = useSearchParams()
  const selected = params.get('gym')
  const [gyms, setGyms] = useState<Gym[]>([])
  const [data, setData] = useState<BoxList>()
  const [version, setVersion] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState<{ path: string; requestId: string }>()
  const [releasePending, setReleasePending] = useState<string>()
  const selectedData = data?.gym.id === selected ? data : undefined
  const own = selectedData?.boxes.find(box => box.state === 'mine')
  const oneTapPickup = own?.lockTelemetry === false
  const retryRelease = oneTapPickup && Boolean(own?.useId &&
    (releasePending === own.useId || own.lastKind === 'pickup' && pickupAccepted(own.lastResult)))

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    const options = { userId, signal: controller.signal }
    setLoading(true)
    request<Gym[]>(api, options).then(async result => {
      if (controller.signal.aborted) return
      setGyms(result)
      if (selected && result.some(gym => gym.id === selected)) {
        const detail = await request<BoxList>(api + '/gyms/' + selected, options)
        if (!controller.signal.aborted) setData(detail)
      } else {
        setData(undefined)
        if (!selected && result.length > 0) setParams({ gym: result[0].id }, { replace: true })
      }
    }).catch((err: Error) => {
      if (!controller.signal.aborted) setError(err.message)
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [userId, selected, version, setParams])

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !busy) setVersion(value => value + 1)
    }, 20000)
    return () => window.clearInterval(interval)
  }, [busy])

  async function open(box: Box, kind: Open) {
    if (!userId || !selected || busy || kind !== 'deposit' && !box.useId) return
    const path = kind === 'deposit' ? api + '/gyms/' + selected + '/boxes/' + box.id + '/deposit'
      : api + '/uses/' + box.useId + '/' + kind
    const requestId = retry?.path === path ? retry.requestId : crypto.randomUUID()
    setRetry({ path, requestId })
    setBusy(true)
    setNotice('')
    setError('')
    if (kind === 'add') setReleasePending(undefined)
    try {
      const response = await request<Result>(path, { method: 'POST', userId, body: { requestId } })
      setRetry(response.result === 'pending' ? { path, requestId } : undefined)
      if (kind === 'pickup' && box.lockTelemetry === false && box.useId && pickupAccepted(response.result)) {
        setReleasePending(box.useId)
        setNotice('柜机已响应，正在核对箱格是否空闲')
        await releaseBox(userId, box.useId)
      } else {
        setNotice(openLabel[response.result] || '开柜结果待核实')
      }
    } catch (err) {
      setNotice('')
      setError((err as Error).message)
    } finally {
      setBusy(false)
      setVersion(value => value + 1)
    }
  }

  async function releaseBox(userId: string, useId: string) {
    await request(api + '/uses/' + useId + '/finish', { method: 'POST', userId })
    setReleasePending(undefined)
    setRetry(undefined)
    setNotice('已结束使用，箱格已释放')
  }

  async function finish(box: Box) {
    if (!userId || !box.useId || busy) return
    setBusy(true)
    setNotice('')
    setError('')
    try {
      await releaseBox(userId, box.useId)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
      setVersion(value => value + 1)
    }
  }

  const free = selectedData?.boxes.filter(box => box.state === 'available').length ?? 0
  return <>
    <PageHeader title={t('门店储物柜')} />
    <div className="mx-auto max-w-xl space-y-4 px-4 pb-8">
      {gyms.length > 0 && <div className={card}>
        <label className="block space-y-2">
          <span>{t('门店')}</span>
          <select className="min-h-11 w-full rounded-md border border-border bg-surface px-3"
            value={selected || ''} disabled={busy} onChange={event => {
              setNotice('')
              setError('')
              setRetry(undefined)
              setParams({ gym: event.target.value })
            }}>
            {selected && !gyms.some(gym => gym.id === selected) && <option value={selected}>{t('预约门店')}</option>}
            {gyms.map(gym => <option key={gym.id} value={gym.id}>{gym.name}</option>)}
          </select>
        </label>
        <button className={button} type="button" disabled={busy || loading} onClick={() => {
          setError('')
          setVersion(value => value + 1)
        }}>{t('刷新状态')}</button>
      </div>}
      {error && <p role="alert" className="rounded-md border border-red-500 p-3">{error}</p>}
      {notice && <p role="status" className="rounded-md border border-border p-3">{t(notice)}</p>}
      {!selectedData && loading && <p role="status">{t('加载中…')}</p>}
      {!loading && !error && gyms.length === 0 && <div className={card}>
        <p>{t('当前没有可用储物服务的预约，也没有正在使用的箱格。')}</p>
        <Link className={button} to="/profile/store-reservations">{t('查看门店预约')}</Link>
      </div>}
      {selected && !loading && !error && !selectedData && gyms.length > 0 && <p className={card}>{t('该门店当前暂无可用储物服务。')}</p>}
      {own && <section className={card} aria-label={t('我的箱格')}>
        <h2 className="font-semibold">{t('我的箱格')} · {own.cabinet} {own.lockNo}</h2>
        <p>{own.lastResult ? t(openLabel[own.lastResult] || '已登记现场处置') : t('使用中')}</p>
        {!own.online && <p>{t('柜机暂不可远程开柜，请联系门店。')}</p>}
        {!own.gymActive && <p>{t('门店当前状态受限，取物资格仍保留。')}</p>}
        <div className="flex flex-wrap gap-2">
          {retryRelease
            ? <button className={button} type="button" disabled={busy} onClick={() => void finish(own)}>{t('重新核对箱格')}</button>
            : <button className={button} type="button" disabled={busy || !own.online || !own.gymActive}
              onClick={() => void open(own, 'pickup')}>{t(oneTapPickup ? '取出' : '取物开柜')}</button>}
          {selectedData?.canStore && !retryRelease && <button className={button} type="button" disabled={busy || !own.online || !own.gymActive}
            onClick={() => void open(own, 'add')}>{t('继续存物 / 补放')}</button>}
          {!oneTapPickup && own.lastKind === 'pickup' && own.lastResult === 'opened' &&
            <button className={button} type="button" disabled={busy} onClick={() => void finish(own)}>
              {t('确认已取完并关门')}
            </button>}
        </div>
        <p>{t('联系门店')} · {/^[+\d ()-]+$/.test(own.contact)
          ? <a className="underline" href={'tel:' + own.contact.replace(/[ ()-]/g, '')}>{own.contact}</a> : own.contact}</p>
      </section>}
      {selectedData && <section className={card} aria-label={t('箱格状态')}>
        <div className="flex items-center justify-between gap-2"><h2 className="text-lg font-semibold">{t('箱格状态')}</h2>
          <span className="rounded-full bg-blue-50 px-3 py-1 text-sm font-medium text-blue-800">{free ? t('空闲') + ' · ' + free : selectedData.boxes.length && selectedData.boxes.every(box => box.state === 'occupied' || box.state === 'mine') ? t('已满') : t('暂无可选箱格')}</span></div>
        {!selectedData.canStore && <p>{t('当前不在存物窗口内。已使用的箱格仍可取物。')}</p>}
        {selectedData.boxes.length === 0 && <p>{t('该门店暂无可用箱格。')}</p>}
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {selectedData.boxes.map(box => <li className="space-y-1 rounded-md border border-border p-3" key={box.id}>
            <p className="break-words font-medium">{box.cabinet} · {box.lockNo}</p>
            <p className="text-sm">{t(boxLabel[box.state])}</p>
            {box.state === 'available' && selectedData.canStore && !own &&
              <button type="button" className={button} disabled={busy}
                aria-label={t('选择并开柜') + ' ' + box.cabinet + ' ' + box.lockNo}
                onClick={() => void open(box, 'deposit')}>{t('选择并开柜')}</button>}
          </li>)}
        </ul>
      </section>}
    </div>
  </>
}
