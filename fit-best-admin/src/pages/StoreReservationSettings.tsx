import { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, DatePicker, Empty, Input, InputNumber, Modal, Select, Space, Spin, Switch, Tag, TimePicker } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import utc from 'dayjs/plugin/utc'
import timezone from 'dayjs/plugin/timezone'
import { useSearchParams } from 'react-router-dom'
import http from '@/api/http'
import { adminApi } from '@/api/admin'
import './storeReservationSettings.css'

dayjs.extend(utc)
dayjs.extend(timezone)

const weekdays = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
const api = '/admin/store-reservations/gyms/'
const weekdayOptions = weekdays.map((label, index) => ({ label, value: index + 1 }))
const allDays = weekdayOptions.map(day => day.value)

type Gym = { id: string; name: string; orgName: string }
type Period = { start: string; end: string; capacity: number | null; enabled?: boolean | null }
type WeekPeriod = Period & { day: number }
type DateException = { date: string; periods: Period[]; closed?: boolean | null }
type DateSchedule = { configured: boolean; closed: boolean; holiday: boolean; periods: Period[] }
type BusinessHours = { businessStart?: string; businessEnd?: string }
type Closure = { start: string; end: string; reason: string }
type Rule = BusinessHours & {
  closedOnHolidays?: boolean
  enabled: boolean; deviceId?: string | null; deviceIds: string[]; daysAhead: number | null
  cutoffMinutes: number | null; earlyMinutes: number | null
  weekly: WeekPeriod[]; exceptions: DateException[]; closures: Closure[]
}
type Device = { id: string; name: string; available?: boolean }
type Slot = { start: string; end: string; capacity: number; booked?: number; remaining?: number; state: 'closed' | 'disabled' | 'elapsed' | 'outside' | 'full' | 'open' }
type Week = { week: string; timezone: string; slots: Slot[]; holidays?: string[] }
type Editor = 'schedule' | 'closure' | 'exception'
const slotStatus = { closed: '闭店', disabled: '不可预约', elapsed: '已截止', outside: '未到预约日期', full: '已满', open: '有余量' }

const minutesInDay = 24 * 60
const timeValue = (value: string) => dayjs('2000-01-01T' + value)

function minuteOfDay(time: string) {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

function timeLabel(minute: number) {
  const local = minute % minutesInDay
  return String(Math.floor(local / 60)).padStart(2, '0') + ':' + String(local % 60).padStart(2, '0')
}

function businessWindow(rule: BusinessHours) {
  const first = minuteOfDay(rule.businessStart ?? '00:00')
  const close = minuteOfDay(rule.businessEnd ?? '00:00')
  return { first, last: close > first ? close : close + minutesInDay }
}

function insideBusiness(period: Period, hours: BusinessHours) {
  const { first, last } = businessWindow(hours)
  if (last - first === minutesInDay) return true
  const start = minuteOfDay(period.start)
  const end = minuteOfDay(period.end)
  const until = end < start ? end + minutesInDay : end
  return until <= (start < first ? last - minutesInDay : last)
}

function periodPickerTimes(hours: BusinessHours, isEnd: boolean) {
  const { first, last } = businessWindow(hours)
  if (last - first === minutesInDay) return undefined
  const minuteOptions = Array.from({ length: 60 }, (_, index) => index)
  const disabledMinutes = (hour: number) => minuteOptions.filter(minute => {
    const time = hour * 60 + minute
    const relative = time < first ? time + minutesInDay : time
    return isEnd ? relative <= first || relative > last : relative < first || relative >= last
  })
  return () => ({
    disabledHours: () => Array.from({ length: 24 }, (_, hour) => hour).filter(hour => disabledMinutes(hour).length === 60),
    disabledMinutes,
  })
}

function periodError(periods: Period[], hours: BusinessHours) {
  const ranges = periods.map(period => {
    const from = minuteOfDay(period.start)
    const end = minuteOfDay(period.end)
    return { from, until: end < from ? end + minutesInDay : end }
  }).sort((a, b) => a.from - b.from)
  if (ranges.some(range => range.from === range.until)) return '时段的开始和结束时间不能相同。'
  if (periods.some(period => !insideBusiness(period, hours))) return '预约时段必须在门店营业时间内。'
  if (ranges.some((range, index) => index > 0 && range.from < ranges[index - 1].until)) return '预约时段不能重叠。'
  if (periods.some(period => period.capacity == null || period.capacity < 1 || period.capacity > 1000)) return '名额为 1 至 1000 人。'
  return ''
}

function PeriodRows({ periods, hours, onChange, dateException = false }: {
  periods: Period[]; hours: BusinessHours; onChange: (periods: Period[]) => void; dateException?: boolean
}) {
  const previous = periods.at(-1)
  const start = previous && minuteOfDay(previous.start)
  const end = previous && minuteOfDay(previous.end)
  const bounds = businessWindow(hours)
  let next: Period | undefined
  if (previous && start != null && end != null) {
    const until = end + (end - start)
    if (end > start) {
      const candidate = { start: previous.end, end: timeLabel(until), capacity: previous.capacity }
      if (insideBusiness(candidate, hours)) next = candidate
    }
  } else {
    next = { start: timeLabel(bounds.first), end: timeLabel(Math.min(bounds.first + 60, bounds.last)), capacity: 1 }
  }
  const error = periodError(periods, hours)
  return <div className="reservation-periods">
    {periods.map((period, index) => {
      const update = (patch: Partial<Period>) => onChange(periods.map((item, i) => i === index ? { ...item, ...patch } : item))
      return <div key={index}>
        <label>开始时间<TimePicker aria-label={'时段 ' + (index + 1) + ' 开始时间'} format="HH:mm" allowClear={false}
          disabledTime={periodPickerTimes(hours, false)} hideDisabledOptions
          value={timeValue(period.start)} onChange={value => { if (value) update({ start: value.format('HH:mm') }) }} /></label>
        <label>结束时间<TimePicker aria-label={'时段 ' + (index + 1) + ' 结束时间'} format="HH:mm" allowClear={false}
          disabledTime={periodPickerTimes(hours, true)} hideDisabledOptions
          value={timeValue(period.end)} onChange={value => { if (value) update({ end: value.format('HH:mm') }) }} /></label>
        <label>名额<InputNumber aria-label={'时段 ' + (index + 1) + ' 名额'} min={1} max={1000} precision={0}
          value={period.capacity} onChange={capacity => update({ capacity })} /></label>
        {dateException && <Switch aria-label={'时段 ' + (index + 1) + ' 可预约'} checked={period.enabled !== false}
          checkedChildren="开放" unCheckedChildren="停约" onChange={enabled => update({ enabled })} />}
        <Button type="link" danger onClick={() => onChange(periods.filter((_, i) => i !== index))}>移除</Button>
      </div>
    })}
    <Button disabled={periods.length >= 20 || (!next && !dateException)} onClick={() => {
      if (next) onChange([...periods, next])
      else if (dateException) onChange([...periods, {
        start: timeLabel(bounds.first), end: timeLabel(Math.min(bounds.first + 60, bounds.last)), capacity: 1,
      }])
    }}>添加时段</Button>
    {error && <p className="reservation-field-error" role="alert">{error}</p>}
  </div>
}

function rangeOnDay(start: Dayjs, end: Dayjs, date: string, first: number, last: number) {
  const base = dayjs.utc(date)
  const minutes = (time: Dayjs) => dayjs.utc(time.format('YYYY-MM-DD')).diff(base, 'day') * minutesInDay
    + time.hour() * 60 + time.minute()
  const from = Math.max(first, minutes(start))
  const until = Math.min(last, minutes(end))
  if (from >= until) return
  const duration = last - first
  return { top: ((from - first) / duration) * 100 + '%',
    height: ((until - from) / duration) * 100 + '%', short: until - from < 60 }
}

function WeekView({ week, rule }: { week: Week; rule: Rule }) {
  const dates = weekdays.map((label, i) => ({ label, date: dayjs(week.week).add(i, 'day').format('YYYY-MM-DD') }))
  const today = dayjs().tz(week.timezone).format('YYYY-MM-DD')
  const slots = week.slots.map(slot => ({ ...slot, localStart: dayjs(slot.start).tz(week.timezone), localEnd: dayjs(slot.end).tz(week.timezone) }))
  const closureRanges = rule.closures.map(closure => ({ ...closure, localStart: dayjs.utc(closure.start), localEnd: dayjs.utc(closure.end) }))
  const { first, last } = businessWindow(rule)
  const hours = [first]
  for (let tick = Math.ceil((first + 1) / 120) * 120; tick < last; tick += 120) {
    if (tick - first >= 30 && last - tick >= 30) hours.push(tick)
  }
  hours.push(last)
  const topAtTime = (time: number) => ((time - first) / (last - first)) * 100 + '%'
  const stopDays = new Map((week.holidays ?? []).map(date => [date, '法定节假日']))
  rule.exceptions.forEach(exception => {
    if ((exception.closed ?? !exception.periods.length) && !stopDays.has(exception.date)) {
      stopDays.set(exception.date, '全天不可预约')
    }
  })
  return <div className="reservation-week-scroll" tabIndex={0} aria-label="周排班视图">
    <div className="reservation-week" style={{ ['--reservation-grid-height' as string]: Math.max(128, (last - first) / 120 * 84) + 'px' }}>
      <div className="reservation-week-clock" aria-hidden="true">
        <div>时间</div>
        <div className="reservation-week-lane">
          {hours.map(hour => <span key={hour} style={{ top: topAtTime(hour) }}>
            {hour === minutesInDay && first === 0 ? '24:00' : (hour >= minutesInDay ? '次日 ' : '') + timeLabel(hour)}
          </span>)}
        </div>
      </div>
      {dates.map(({ label, date }) => {
        const exception = rule.exceptions.find(item => item.date === date)
        const dayBlocks = [date, dayjs(date).add(1, 'day').format('YYYY-MM-DD')].flatMap(day => {
          const status = stopDays.get(day)
          const start = dayjs.utc(day)
          const block = status && rangeOnDay(start, start.add(1, 'day'), date, first, last)
          return block ? [{ day, status, block }] : []
        })
        const dayStatus = stopDays.get(date)
        const closures = closureRanges.flatMap((closure, index) => {
          const block = rangeOnDay(closure.localStart, closure.localEnd, date, first, last)
          return block ? [{ block, closure, index }] : []
        })
        return <section key={date} aria-label={label + ' ' + date}>
          <div className={'reservation-week-day' + (today === date ? ' reservation-week-today' : '')}>
            <strong>{label}</strong><span>{dayjs(date).format('MM-DD')}</span>
            {(dayStatus || exception) && <Tag color={dayStatus ? 'red' : 'blue'}>{dayStatus || '日期例外'}</Tag>}
          </div>
          <div className="reservation-week-lane">
            {hours.slice(1, -1).map(hour => <span key={hour} className="reservation-week-hour-line"
              aria-hidden="true" style={{ top: topAtTime(hour) }} />)}
            {dayBlocks.map(({ day, status, block }) => <div key={day} className="reservation-week-closed reservation-week-all-day"
              style={{ top: block.top, height: block.height }}>{status}</div>)}
            {closures.map(({ block, closure, index }) => <div key={index} className="reservation-week-closed"
              style={{ top: block.top, height: block.height }} tabIndex={0}
              title={[closure.start.replace('T', ' '), closure.end.replace('T', ' '), closure.reason].join(' · ')}
              aria-label={'临时闭店 ' + closure.start + ' 至 ' + closure.end}>
              临时闭店
            </div>)}
            {slots.map(slot => {
              const { localStart: start, localEnd: end } = slot
              const block = rangeOnDay(start, end, date, first, last)
              if (!block) return null
              const time = start.format('HH:mm') + '–' + end.format('HH:mm')
              const count = (slot.booked ?? '—') + ' / ' + (slot.remaining ?? '—')
              const people = slot.booked == null || slot.remaining == null
                ? '预约人数暂不可用' : '已预约 ' + slot.booked + ' 人 · 剩余 ' + slot.remaining + ' 人'
              const description = time + ' · ' + people + ' · 总名额 ' + slot.capacity + ' 人 · ' + slotStatus[slot.state]
              return <article key={slot.start + slot.end} className={'reservation-week-slot ' + slot.state + (block.short ? ' compact' : '')}
                style={{ top: block.top, height: block.height }} title={description} aria-label={description}>
                <strong>{time}</strong><span>{count}</span>
              </article>
            })}
          </div>
        </section>
      })}
    </div>
  </div>
}

export default function StoreReservationSettings({ view }: { view: 'rules' | 'schedule' }) {
  const [params, setParams] = useSearchParams()
  const gymParam = params.get('gym') || ''
  const [gyms, setGyms] = useState<Gym[]>([])
  const [draftGym, setDraftGym] = useState(gymParam)
  const [rule, setRule] = useState<Rule>()
  const [devices, setDevices] = useState<Device[]>([])
  const [week, setWeek] = useState<Week>()
  const [weekDate, setWeekDate] = useState<string>()
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [editor, setEditor] = useState<Editor>()
  const [scheduleDays, setScheduleDays] = useState<number[]>([1])
  const [schedulePeriods, setSchedulePeriods] = useState<Period[]>([])
  const [scheduleChanged, setScheduleChanged] = useState(false)
  const [closedOnHolidays, setClosedOnHolidays] = useState(false)
  const [exceptionDate, setExceptionDate] = useState('')
  const [dateSchedule, setDateSchedule] = useState<DateSchedule>()
  const [exceptionLoadError, setExceptionLoadError] = useState(false)
  const [dateRevision, setDateRevision] = useState(0)
  const [closureTimes, setClosureTimes] = useState<[Dayjs, Dayjs]>()
  const [reason, setReason] = useState('')
  const [affected, setAffected] = useState<number>()
  const isRules = view === 'rules'
  const gym = gymParam || gyms[0]?.id || ''
  const selectedGym = gyms.find(item => item.id === gym)
  const path = api + gym

  useEffect(() => {
    let active = true
    adminApi.gyms().then(result => { if (active) setGyms(result) })
      .catch(() => { if (active) setError('门店加载失败') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    setDraftGym(gymParam)
  }, [gymParam])

  useEffect(() => {
    if (!selectedGym) return
    const controller = new AbortController()
    const { signal } = controller
    setLoading(true)
    setError('')
    const details = http.get<Rule>(path, { signal })
    const result = isRules
      ? Promise.all([details, http.get<Device[]>(path + '/devices', { signal })]).then(([data, options]) => {
        if (!signal.aborted) {
          setRule({ ...data, deviceIds: data.deviceIds ?? (data.deviceId ? [data.deviceId] : []), closures: data.closures ?? [] })
          setDevices(options)
        }
      })
      : Promise.all([details, http.get<Week>(path + '/schedule', { signal, params: { week: weekDate } })]).then(([data, timeline]) => {
        if (!signal.aborted) {
          setRule({ ...data, closures: data.closures ?? [] })
          setWeek(timeline)
        }
      })
    result.catch(() => { if (!signal.aborted) setError('加载失败，请重新查询') })
      .finally(() => { if (!signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [selectedGym, path, isRules, weekDate, revision])

  useEffect(() => {
    if (editor !== 'exception' || !exceptionDate) return
    const controller = new AbortController()
    const { signal } = controller
    http.get<DateSchedule>(path + '/date-exception/' + exceptionDate, { signal }).then(result => {
      if (!signal.aborted) setDateSchedule(result)
    }).catch(() => {
      if (!signal.aborted) setExceptionLoadError(true)
    })
    return () => controller.abort()
  }, [editor, path, exceptionDate, dateRevision])

  function chooseGym(value: string) {
    if (value !== gym) {
      setRule(undefined)
      setDevices([])
      setWeek(undefined)
      setWeekDate(undefined)
    }
    setNotice('')
    setError('')
    setParams(value ? { gym: value } : {}, { replace: true })
    setRevision(current => current + 1)
  }

  const field = (update: Partial<Rule>) => setRule(current => current && ({ ...current, ...update }))
  async function run(work: () => Promise<void>, done = '') {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await work()
      if (done) setNotice(done)
    } catch {
      setError('操作未完成，请查看系统提示')
    } finally {
      setBusy(false)
    }
  }

  async function save(section: 'rules' | 'schedule', update?: Partial<Rule>) {
    if (!rule) return
    await run(async () => {
      const saved = await http.put<Rule>(path, section === 'schedule' ? update : rule, { params: { section } })
      setRule(saved)
      setEditor(undefined)
      setRevision(value => value + 1)
    }, '已保存')
  }

  function chooseDate(date: string) {
    if (date === exceptionDate) return
    setError('')
    setExceptionDate(date)
    setDateSchedule(undefined)
    setExceptionLoadError(false)
  }

  function saveException(remove = false) {
    if (!dateSchedule) return
    const target = path + '/date-exception/' + exceptionDate
    void run(async () => {
      const saved = remove ? await http.delete<Rule>(target) : await http.put<Rule>(target, {
        closed: dateSchedule.closed, periods: dateSchedule.periods,
      })
      setRule(saved)
      setEditor(undefined)
      setWeekDate(exceptionDate)
      setRevision(value => value + 1)
    }, remove ? '已恢复常规排班' : '已保存')
  }

  function periodsFor(day: number) {
    return rule?.weekly.filter(period => period.day === day && insideBusiness(period, rule))
      .sort((a, b) => a.start.localeCompare(b.start)) ?? []
  }

  function chooseScheduleDays(days: number[]) {
    if (days.length && !days.some(day => scheduleDays.includes(day))) {
      setSchedulePeriods(periodsFor(days[0]))
    }
    setScheduleDays(days)
  }

  function openEditor(type: Editor) {
    if (!rule || !week) return
    setError('')
    setNotice('')
    if (type === 'schedule') {
      setScheduleDays([1])
      setScheduleChanged(false)
      setSchedulePeriods(periodsFor(1))
      setClosedOnHolidays(Boolean(rule.closedOnHolidays))
    } else if (type === 'exception') {
      const today = dayjs().tz(week.timezone).format('YYYY-MM-DD')
      setExceptionDate(today >= week.week && today < dayjs(week.week).add(7, 'day').format('YYYY-MM-DD') ? today : week.week)
      setDateSchedule(undefined)
      setExceptionLoadError(false)
    } else {
      setClosureTimes(undefined)
      setReason('')
      setAffected(undefined)
    }
    setEditor(type)
  }

  const closureRange = closureTimes && {
    start: closureTimes[0].format('YYYY-MM-DDTHH:mm:ss'), end: closureTimes[1].format('YYYY-MM-DDTHH:mm:ss'),
  }
  const validClosure = closureRange && closureRange.start < closureRange.end
  function previewClosure() {
    if (!validClosure) return
    void run(async () => {
      const bookings = await http.get<unknown[]>(path + '/closure', { params: closureRange })
      setAffected(bookings.length)
    })
  }

  function confirmClosure() {
    if (!validClosure || affected == null || !reason.trim()) return
    void run(async () => {
      const result = await http.post<{ cancelled: number; pending: number }>(path + '/closure', { ...closureRange, reason: reason.trim() })
      setEditor(undefined)
      setWeekDate(closureRange.start.slice(0, 10))
      setRevision(value => value + 1)
      setNotice('闭店已登记 · 已取消 ' + result.cancelled + ' 笔 · 待核实 ' + result.pending + ' 笔')
    })
  }

  const gymOptions = gyms.map(item => ({ value: item.id, label: item.name + ' · ' + item.orgName }))
  const ready = Boolean(selectedGym && rule && !loading)
  const { first: opensAt, last: closesAt } = businessWindow(rule ?? {})
  const invalidHours = opensAt !== 0 && closesAt - opensAt === minutesInDay
  const ruleInvalid = !rule || rule.daysAhead == null || rule.earlyMinutes == null || invalidHours
    || rule.enabled && (rule.deviceIds.length === 0 || rule.cutoffMinutes == null)

  return <div className="admin-view-body reservation-settings">
    {error && !editor && <Alert type="error" showIcon title={error} />}
    {notice && <Alert type="success" showIcon title={notice} />}
    {!isRules && <form className="admin-filters" onSubmit={event => {
      event.preventDefault()
      chooseGym(draftGym || gym)
    }}>
      <div className="admin-filter-field">
        <label htmlFor="reservation-schedule-gym">门店</label>
        <Select id="reservation-schedule-gym" showSearch optionFilterProp="label" style={{ width: 230 }}
          placeholder="选择门店" value={draftGym || gym || undefined} options={gymOptions} disabled={busy} onChange={setDraftGym} />
      </div>
      <div className="admin-filter-actions">
        <Button type="primary" htmlType="submit" disabled={!gym || busy} loading={loading}>查询</Button>
        <Button disabled={!gym || busy} onClick={() => chooseGym('')}>重置</Button>
      </div>
    </form>}
    {isRules && <section className="admin-list-panel reservation-rule-panel" aria-label="门店预约配置">
      <div className="reservation-rule-fields">
        <label htmlFor="reservation-rule-gym">门店</label>
        <Select id="reservation-rule-gym" showSearch optionFilterProp="label" placeholder="选择门店" options={gymOptions}
          value={gym || undefined} onChange={chooseGym} disabled={busy} />
        <label htmlFor="reservation-business-start">营业时间</label>
        <div>
          <Space wrap>
            <TimePicker id="reservation-business-start" aria-label="营业开始时间" format="HH:mm" allowClear={false}
              value={timeValue(rule?.businessStart ?? '00:00')} disabled={!ready || busy}
              onChange={value => { if (value) field({ businessStart: value.format('HH:mm') }) }} />
            <span>至</span>
            <TimePicker aria-label="营业结束时间" format="HH:mm" allowClear={false}
              value={timeValue(rule?.businessEnd ?? '00:00')} disabled={!ready || busy}
              onChange={value => { if (value) field({ businessEnd: value.format('HH:mm') }) }} />
            {!invalidHours && closesAt >= minutesInDay && <span>{opensAt === 0 ? '全天营业' : '次日结束'}</span>}
          </Space>
          {invalidHours && <p className="reservation-field-error" role="alert">全天营业请选择 00:00 至 00:00。</p>}
        </div>
        <label htmlFor="reservation-rule-enabled">开放预约</label>
        <Switch id="reservation-rule-enabled" aria-label="开放预约" checked={rule?.enabled} onChange={enabled => field({ enabled })} disabled={!ready || busy} />
        <label htmlFor="reservation-rule-days">可预约天数</label>
        <InputNumber id="reservation-rule-days" min={1} max={31} precision={0} value={rule?.daysAhead}
          disabled={!ready || busy} onChange={daysAhead => field({ daysAhead })} />
        <label htmlFor="reservation-rule-cutoff">最晚预约提前分钟数</label>
        <div>
          <InputNumber id="reservation-rule-cutoff" min={0} precision={0} value={rule?.cutoffMinutes}
            disabled={!ready || busy} onChange={cutoffMinutes => field({ cutoffMinutes })} />
          <p className="reservation-field-help">填写 0 可预约进行中的时段，直至时段结束。</p>
        </div>
        <label htmlFor="reservation-rule-early">提前入场分钟数</label>
        <InputNumber id="reservation-rule-early" min={0} max={120} precision={0} value={rule?.earlyMinutes}
          disabled={!ready || busy} onChange={earlyMinutes => field({ earlyMinutes })} />
        <label htmlFor="reservation-rule-devices">预约入口设备</label>
        <Select id="reservation-rule-devices" mode="multiple" allowClear showSearch optionFilterProp="label"
          placeholder="选择入口设备" value={rule?.deviceIds} disabled={!ready || busy}
          options={devices.map(device => ({ value: device.id, label: device.name, disabled: device.available === false && !rule?.deviceIds.includes(device.id) }))}
          onChange={deviceIds => field({ deviceIds, deviceId: deviceIds[0] ?? null })} />
        <div className="reservation-rule-save">
          <Button type="primary" disabled={!ready || ruleInvalid} loading={busy} onClick={() => void save('rules')}>保存预约规则</Button>
        </div>
      </div>
    </section>}
    {!isRules && <>
      <div className="admin-actions reservation-schedule-actions">
        <Space wrap>
          <Button type="primary" disabled={!ready} onClick={() => openEditor('schedule')}>排班配置</Button>
          <Button disabled={!ready} onClick={() => openEditor('closure')}>临时闭店</Button>
          <Button disabled={!ready} onClick={() => openEditor('exception')}>日期例外</Button>
        </Space>
        {week && <Space wrap>
          <Button disabled={loading} onClick={() => setWeekDate(dayjs(week.week).subtract(7, 'day').format('YYYY-MM-DD'))}>上一周</Button>
          <span aria-label="当前周">{week.week} 至 {dayjs(week.week).add(6, 'day').format('YYYY-MM-DD')}</span>
          <Button disabled={loading} onClick={() => setWeekDate(dayjs(week.week).add(7, 'day').format('YYYY-MM-DD'))}>下一周</Button>
          <Button disabled={loading} onClick={() => setWeekDate(undefined)}>本周</Button>
        </Space>}
      </div>
      {rule && week ? <section className="admin-list-panel reservation-schedule-panel" aria-label="排班可视化">
        <div className="reservation-week-legend">
          <span className="reservation-week-count-label">已预约 / 剩余名额</span>
          <span><i className="open" />有余量</span><span><i className="unavailable" />暂不可订</span>
          <span><i className="closed" />停约或闭店</span><span>{week.timezone}</span>
        </div>
        <Spin spinning={loading}><WeekView week={week} rule={rule} /></Spin>
      </section> : loading && <Spin />}
    </>}
    {!loading && !selectedGym && <Empty description={gymParam ? '该门店不在可管理范围内' : '暂无可管理门店'} />}

    <Modal title={editor === 'schedule' ? '排班配置' : editor === 'exception' ? '日期例外' : '临时闭店'}
      width={650} open={Boolean(editor)} confirmLoading={busy}
      onCancel={() => { if (!busy) { setEditor(undefined); setError('') } }}
      okText={editor === 'closure' ? '确认闭店' : '保存'}
      okButtonProps={{ disabled: editor === 'closure' ? !validClosure || affected == null || !reason.trim()
        : editor === 'exception' ? !dateSchedule || !dateSchedule.closed
          && (!dateSchedule.periods.length || Boolean(periodError(dateSchedule.periods, rule ?? {})))
          : !scheduleDays.length || Boolean(periodError(schedulePeriods, rule ?? {})) }}
      onOk={() => {
        if (editor === 'schedule' && rule) {
          const weekly = scheduleChanged || scheduleDays.length > 1 ? [
            ...rule.weekly.filter(period => !scheduleDays.includes(period.day)),
            ...scheduleDays.flatMap(day => schedulePeriods.map(period => ({ ...period, day }))),
          ] : undefined
          void save('schedule', { closedOnHolidays, weekly })
        }
        if (editor === 'exception') saveException()
        if (editor === 'closure') confirmClosure()
      }}>
      {error && editor && <Alert type="error" showIcon title={error} />}
      {editor === 'schedule' && <div className="reservation-editor">
        <fieldset className="reservation-weekday-picker">
          <legend>应用星期</legend>
          <Checkbox.Group aria-label="应用星期" value={scheduleDays} options={weekdayOptions} onChange={chooseScheduleDays} />
          <Button type="link" size="small" onClick={() => chooseScheduleDays(scheduleDays.length === 7 ? [] : allDays)}>
            {scheduleDays.length === 7 ? '清空选择' : '全选'}
          </Button>
        </fieldset>
        {scheduleDays.length > 1 && <p className="reservation-field-help">{schedulePeriods.length
          ? '保存后，所选星期会使用下方时段。' : '未添加时段时，所选星期将暂停受理预约。'}</p>}
        <Checkbox checked={closedOnHolidays} onChange={event => setClosedOnHolidays(event.target.checked)}>
          节假日例外（国家法定节假日不可预约）
        </Checkbox>
        <PeriodRows periods={schedulePeriods} hours={rule ?? {}} onChange={periods => {
          setSchedulePeriods(periods)
          setScheduleChanged(true)
        }} />
      </div>}
      {editor === 'exception' && <div className="reservation-editor">
        <label>日期<DatePicker aria-label="例外日期" value={exceptionDate ? dayjs(exceptionDate) : null}
          disabled={busy} onChange={value => chooseDate(value?.format('YYYY-MM-DD') || '')} /></label>
        {exceptionLoadError && <Alert type="error" showIcon title="排班加载失败"
          action={<Button size="small" onClick={() => { setExceptionLoadError(false); setDateRevision(value => value + 1) }}>重试</Button>} />}
        {exceptionDate && !dateSchedule && !exceptionLoadError && <Spin aria-label="正在加载当日排班" />}
        {dateSchedule && <>
          {dateSchedule.holiday && <Alert type="info" showIcon title="法定节假日，节假日例外已停约" />}
          <div className="reservation-inline-field">
            <label htmlFor="reservation-date-closed">全天不可预约</label>
            <Switch id="reservation-date-closed" checked={dateSchedule.closed}
              onChange={closed => setDateSchedule({ ...dateSchedule, closed })} />
          </div>
          {!dateSchedule.closed && <PeriodRows dateException periods={dateSchedule.periods} hours={rule ?? {}}
            onChange={periods => setDateSchedule({ ...dateSchedule, periods })} />}
          {dateSchedule.configured && <div><Button disabled={busy} onClick={() => saveException(true)}>恢复常规排班</Button></div>}
        </>}
      </div>}
      {editor === 'closure' && <div className="reservation-editor">
        <label>闭店时间<DatePicker.RangePicker showTime={{ format: 'HH:mm' }} format="YYYY-MM-DD HH:mm"
          placeholder={['开始时间', '结束时间']} value={closureTimes} onChange={value => {
            setClosureTimes(value?.[0] && value[1] ? [value[0], value[1]] : undefined)
            setAffected(undefined)
          }} /></label>
        <label>闭店原因<Input.TextArea aria-label="闭店原因" value={reason} maxLength={240} onChange={event => setReason(event.target.value)} /></label>
        <div><Button disabled={!validClosure || busy} onClick={previewClosure}>预览受影响预约</Button></div>
        {affected != null && <Alert type={affected > 0 ? 'warning' : 'info'} title={'受影响 ' + affected + ' 笔预约'}
          description={affected > 0 ? '确认后取消尚未开放入场的预约，已开放入场的预约按原流程核实。' : undefined} />}
      </div>}
    </Modal>
  </div>
}
