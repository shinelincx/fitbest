import { useEffect, useState } from 'react'
import { Alert, Button, DatePicker, Form, Input, InputNumber, Modal, Select, Space } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import http from '@/api/http'
import MemberSelect from './MemberSelect'
import {
  benefits,
  operations,
  dateTime,
  type BenefitKind,
  type ChangeKind,
  type Dialog,
  type Gym,
  type Product,
} from './types'

type Values = {
  name: string
  price: number
  durationMonths?: number
  gymIds: string[]
  kinds: BenefitKind[]
  quantities: Partial<Record<BenefitKind, number>>
  productId: string
  memberId: string
  startsOn: Dayjs
  endsOn?: Dayjs
  amount: number
  lessonKind: BenefitKind
  course: string
  attendedAt: Dayjs
  hours: number
  kind: ChangeKind
  reason: string
  targetMemberId?: string
  newEndsOn?: Dayjs
  approved: boolean
  approvedAmount?: number
  actualAmount: number
  receipt: string
  evidence: string
  occurredAt: Dayjs
}
const titles = {
  product: '卡产品',
  issue: '发卡',
  price: '门店储值入场价',
  recharge: '储值充值',
  lesson: '课时核销',
  change: '申请卡务',
  review: '审批卡务',
  receipt: '登记线下退款',
  evidence: '提交迟到入场证据',
  lateReview: '复核入场证据',
  noEntry: '确认未到店',
}
const required = [{ required: true, message: '请填写此项' }]
const textRequired = [{ required: true, whitespace: true, message: '请填写此项' }]
const billingPath = '/admin/store-reservations/'
const amountBox = (min = 0, precision = 2) => (
  <InputNumber min={min} precision={precision} style={{ width: '100%' }} />
)

export default function OperationDialog({
  dialog,
  gym,
  gyms,
  close,
  saved,
}: {
  dialog: Dialog
  gym: Gym
  gyms: Gym[]
  close: () => void
  saved: () => void
}) {
  const [form] = Form.useForm<Values>()
  const [operationId] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [products, setProducts] = useState<Product[]>([])
  const [impact, setImpact] = useState<{ id: string; starts_at: string; gym_name: string }[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const card = 'card' in dialog ? dialog.card : null
  const change = 'change' in dialog ? dialog.change : null
  const booking = 'booking' in dialog ? dialog.booking : null
  const path = '/admin/membership/gyms/' + gym.id
  const product = dialog.type === 'product' ? dialog.item : undefined
  const selectedKinds: BenefitKind[] = Form.useWatch('kinds', form) ?? []
  const changeKind: ChangeKind | undefined = Form.useWatch('kind', form)
  const approve = Form.useWatch('approved', form)
  const selectedProduct = Form.useWatch('productId', form)
  const selectedStart = Form.useWatch('startsOn', form)
  const needsImpact =
    (dialog.type === 'change' && ['stop', 'transfer', 'refund'].includes(changeKind ?? '')) ||
    (dialog.type === 'review' && change && ['stop', 'transfer', 'refund'].includes(change.kind))
  const impactedCard = needsImpact ? (card?.id ?? change?.card_id) : undefined

  useEffect(() => {
    const ctl = new AbortController()
    setLoadError(false)
    if (dialog.type === 'issue') {
      void http
        .get<Product[]>(path + '/products', { signal: ctl.signal })
        .then((rows) => {
          if (!ctl.signal.aborted) setProducts(rows.filter((p) => p.gym_ids.includes(gym.id)))
        })
        .catch(() => {
          if (!ctl.signal.aborted) setLoadError(true)
        })
    }
    if (impactedCard) {
      setImpact(null)
      void http
        .get<NonNullable<typeof impact>>(path + '/cards/' + impactedCard + '/impact', { signal: ctl.signal })
        .then((rows) => {
          if (!ctl.signal.aborted) setImpact(rows)
        })
        .catch(() => {
          if (!ctl.signal.aborted) setLoadError(true)
        })
    }
    return () => ctl.abort()
  }, [path, gym.id, dialog.type, impactedCard])

  useEffect(() => {
    if (dialog.type !== 'issue') return
    const entry = products.find((p) => p.id === selectedProduct)
    if (entry && selectedStart) {
      form.setFieldValue(
        'endsOn',
        entry.duration_months ? selectedStart.add(entry.duration_months, 'month').subtract(1, 'day') : undefined,
      )
    }
  }, [dialog.type, products, selectedProduct, selectedStart, form])

  async function submit(v: Values) {
    setBusy(true)
    try {
      switch (dialog.type) {
        case 'product': {
          const payload = {
            name: v.name,
            price: v.price,
            durationMonths: v.durationMonths,
            gymIds: v.gymIds,
            benefits: v.kinds.map((kind) => ({ kind, amount: kind === 'term' ? 0 : v.quantities[kind] })),
          }
          if (product) await http.put(path + '/products/' + product.id, payload)
          else await http.post(path + '/products', payload)
          break
        }
        case 'price':
          await http.put(path + '/entry-price', { price: v.price })
          break
        case 'issue':
          await http.post(path + '/cards', {
            operationId,
            productId: v.productId,
            memberId: v.memberId,
            startsOn: v.startsOn.format('YYYY-MM-DD'),
            endsOn: v.endsOn?.format('YYYY-MM-DD'),
          })
          break
        case 'recharge':
          await http.post(path + '/cards/' + dialog.card.id + '/recharges', {
            operationId,
            memberId: dialog.card.member_id,
            amount: v.amount,
          })
          break
        case 'lesson':
          await http.post(path + '/cards/' + dialog.card.id + '/lessons', {
            operationId,
            memberId: dialog.card.member_id,
            kind: v.lessonKind,
            course: v.course,
            hours: v.hours,
            attendedAt: v.attendedAt.toISOString(),
          })
          break
        case 'change':
          await http.post(path + '/cards/' + dialog.card.id + '/changes', {
            operationId,
            memberId: dialog.card.member_id,
            kind: v.kind,
            reason: v.reason,
            newEndsOn: v.kind === 'extend' ? v.newEndsOn?.format('YYYY-MM-DD') : undefined,
            targetMemberId: v.kind === 'transfer' ? v.targetMemberId : undefined,
          })
          break
        case 'review':
          await http.post(path + '/changes/' + dialog.change.id + '/review', {
            approved: v.approved,
            approvedAmount: v.approved && dialog.change.kind === 'refund' ? v.approvedAmount : undefined,
          })
          break
        case 'receipt':
          await http.post(path + '/changes/' + dialog.change.id + '/refund', {
            actualAmount: v.actualAmount,
            receipt: v.receipt,
          })
          break
        case 'evidence':
          await http.post(billingPath + dialog.booking.booking_id + '/billing-evidence', {
            evidence: v.evidence,
            occurredAt: v.occurredAt.toISOString(),
          })
          break
        case 'lateReview':
          await http.post(billingPath + dialog.booking.booking_id + '/billing-review', { approved: v.approved })
          break
        case 'noEntry':
          await http.post(billingPath + dialog.booking.booking_id + '/no-entry', { reason: v.reason })
          break
      }
      saved()
    } catch {
      // The API client displays the actionable server error and the dialog retains the input for retry.
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={titles[dialog.type]}
      open
      footer={null}
      onCancel={close}
      closable={!busy}
      mask={{ closable: !busy }}
    >
      {card && (
        <p>
          {card.member_name} · {card.name} · {card.ends_on ? '到期 ' + card.ends_on : '长期有效'}
        </p>
      )}
      {change && (
        <p>
          {change.member_name} · {change.card_name} · {operations[change.kind]}。{change.reason}
          {change.target_name && ' · 受让人 ' + change.target_name}
          {change.new_ends_on && ' · ' + change.old_ends_on + ' → ' + change.new_ends_on}
        </p>
      )}
      {booking && (
        <p>
          {booking.member_name} · {booking.card_name} · {dateTime(booking.starts_at)}。原约定{' '}
          {benefits[booking.benefit_kind]} {booking.amount}。
          {booking.evidence && (
            <>
              证据发生于 {dateTime(booking.occurred_at)}，{booking.evidence}
            </>
          )}
        </p>
      )}
      {loadError && <Alert type="error" title="资料加载失败，请关闭后重新打开" />}
      <Form
        form={form}
        layout="vertical"
        disabled={busy}
        onFinish={submit}
        initialValues={{
          name: product?.name,
          price: dialog.type === 'price' ? dialog.price : product?.price,
          durationMonths: product?.duration_months,
          gymIds: product?.gym_ids ?? [gym.id],
          kinds: product?.benefits.map((b) => b.kind),
          quantities: Object.fromEntries(product?.benefits.map((b) => [b.kind, b.amount]) ?? []),
          startsOn: dayjs(),
          hours: 1,
          actualAmount: change?.approved_amount,
          lessonKind: card?.benefits.find((b) => b.kind === 'personal' || b.kind === 'group')?.kind,
        }}
      >
        {dialog.type === 'product' && (
          <>
            <Form.Item name="name" label="产品名称" rules={textRequired}>
              <Input maxLength={120} />
            </Form.Item>
            <Form.Item name="price" label="售价（元）" rules={required}>
              {amountBox()}
            </Form.Item>
            <Form.Item name="gymIds" label="适用门店" rules={required}>
              <Select
                mode="multiple"
                options={gyms.filter((g) => g.org_id === gym.org_id).map((g) => ({ value: g.id, label: g.name }))}
              />
            </Form.Item>
            <Form.Item name="durationMonths" label="有效月数（可选）">
              <InputNumber
                min={1}
                max={1200}
                precision={0}
                placeholder="月卡 1、季卡 3、年卡 12"
                style={{ width: '100%' }}
              />
            </Form.Item>
            <Form.Item name="kinds" label="所含权益" rules={required}>
              <Select
                mode="multiple"
                options={Object.entries(benefits).map(([value, label]) => ({ value, label }))}
              />
            </Form.Item>
            {selectedKinds
              .filter((k) => k !== 'term')
              .map((k) => (
                <Form.Item
                  key={k}
                  name={['quantities', k]}
                  label={
                    benefits[k] + (k === 'stored' ? '初始金额（元）' : k === 'visit' ? '初始次数' : '初始课时')
                  }
                  rules={required}
                >
                  {amountBox(k === 'stored' ? 0 : 1, k === 'stored' ? 2 : 0)}
                </Form.Item>
              ))}
          </>
        )}
        {dialog.type === 'issue' && (
          <>
            <Form.Item name="memberId" label="持卡会员" rules={required}>
              <MemberSelect path={path} enabledOnly />
            </Form.Item>
            <Form.Item name="productId" label="卡产品" rules={required}>
              <Select options={products.map((p) => ({ value: p.id, label: p.name + ' · ¥' + p.price }))} />
            </Form.Item>
            <Form.Item name="startsOn" label="生效日" rules={required}>
              <DatePicker />
            </Form.Item>
            <Form.Item
              name="endsOn"
              label="到期日"
              rules={
                products.find((p) => p.id === selectedProduct)?.benefits.some((b) => b.kind === 'term')
                  ? required
                  : undefined
              }
            >
              <DatePicker disabledDate={(v) => !!selectedStart && v.isBefore(selectedStart, 'day')} />
            </Form.Item>
          </>
        )}
        {dialog.type === 'price' && (
          <Form.Item name="price" label="本店每次入场金额（元）" rules={required}>
            {amountBox(0.01)}
          </Form.Item>
        )}
        {dialog.type === 'recharge' && (
          <Form.Item name="amount" label="充值金额（元）" rules={required}>
            {amountBox(0.01)}
          </Form.Item>
        )}
        {dialog.type === 'lesson' && (
          <>
            <Form.Item name="lessonKind" label="使用权益" rules={required}>
              <Select
                options={card?.benefits
                  .filter((b) => b.kind === 'personal' || b.kind === 'group')
                  .map((b) => ({ value: b.kind, label: benefits[b.kind] + ' · 可用 ' + b.available + ' 课时' }))}
              />
            </Form.Item>
            <Form.Item name="course" label="实际课程" rules={textRequired}>
              <Input maxLength={120} />
            </Form.Item>
            <Form.Item name="attendedAt" label="实际授课时间" rules={required}>
              <DatePicker showTime />
            </Form.Item>
            <Form.Item name="hours" label="核销课时" rules={required}>
              {amountBox(1, 0)}
            </Form.Item>
          </>
        )}
        {dialog.type === 'change' && (
          <>
            <Form.Item name="kind" label="卡务类型" rules={required}>
              <Select
                options={Object.entries(operations)
                  .filter(
                    ([key]) =>
                      (key !== 'resume' || card?.state === 'stopped') &&
                      (key !== 'stop' || card?.state === 'active') &&
                      (key !== 'extend' || !!card?.ends_on),
                  )
                  .map(([value, label]) => ({ value, label }))}
              />
            </Form.Item>
            {changeKind === 'transfer' && (
              <Form.Item name="targetMemberId" label="整卡转给" rules={required}>
                <MemberSelect path={path} forTransfer exclude={card?.member_id} />
              </Form.Item>
            )}
            {changeKind === 'extend' && (
              <Form.Item name="newEndsOn" label="新到期日" rules={required}>
                <DatePicker disabledDate={(v) => !v.isAfter(dayjs(card?.ends_on), 'day')} />
              </Form.Item>
            )}
            <Form.Item name="reason" label="办理原因" rules={textRequired}>
              <Input.TextArea maxLength={400} showCount />
            </Form.Item>
          </>
        )}
        {impactedCard && (
          <section aria-label="受影响预约">
            <h4>受影响预约</h4>
            {impact === null ? (
              <p>读取中…</p>
            ) : impact.length === 0 ? (
              <p>无受影响预约</p>
            ) : (
              <ul>
                {impact.map((row) => (
                  <li key={row.id}>
                    {row.gym_name} · {dateTime(row.starts_at)}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {(dialog.type === 'review' || dialog.type === 'lateReview') && (
          <Form.Item name="approved" label="审批结果" rules={required}>
            <Select
              options={[
                { value: true, label: '同意' },
                { value: false, label: '驳回' },
              ]}
            />
          </Form.Item>
        )}
        {dialog.type === 'review' && approve && change?.kind === 'refund' && (
          <Form.Item name="approvedAmount" label="核准退款金额（元）" rules={required}>
            {amountBox()}
          </Form.Item>
        )}
        {dialog.type === 'receipt' && (
          <>
            <p>核准退款 {change?.approved_amount} 元</p>
            <Form.Item name="actualAmount" label="实退金额（元）" rules={required}>
              <InputNumber min={0} max={change?.approved_amount ?? undefined} precision={2} />
            </Form.Item>
            <Form.Item name="receipt" label="退款凭据（回单号或凭据说明）" rules={textRequired}>
              <Input.TextArea maxLength={400} />
            </Form.Item>
          </>
        )}
        {dialog.type === 'evidence' && (
          <>
            <Form.Item name="occurredAt" label="实际入场时间" rules={required}>
              <DatePicker showTime />
            </Form.Item>
            <Form.Item name="evidence" label="门点事件编号及核对依据" rules={textRequired}>
              <Input.TextArea maxLength={400} />
            </Form.Item>
          </>
        )}
        {dialog.type === 'noEntry' && (
          <Form.Item name="reason" label="未到店核实依据" rules={textRequired}>
            <Input.TextArea maxLength={240} />
          </Form.Item>
        )}
        <Space>
          <Button onClick={close}>取消</Button>
          <Button
            type="primary"
            htmlType="submit"
            loading={busy}
            disabled={loadError || (!!impactedCard && impact === null)}
          >
            确认提交
          </Button>
        </Space>
      </Form>
    </Modal>
  )
}
