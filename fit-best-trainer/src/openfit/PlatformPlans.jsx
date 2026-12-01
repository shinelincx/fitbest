import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useStore } from './upstream/frontend/src/store/useStore.js'
import { Button, Section } from './upstream/frontend/src/components/ui.jsx'
import EmptyState from './upstream/frontend/src/components/EmptyState.jsx'
import PageHeader from './upstream/frontend/src/components/PageHeader.jsx'
import Icon from './upstream/frontend/src/components/Icon.jsx'
import { exerciseNameFor, t } from './upstream/frontend/src/lib/i18n.js'
import { DAYN } from './upstream/frontend/src/lib/format.js'
import { exOr } from './upstream/frontend/src/lib/exercises.js'
import { parsePlan } from './upstream/frontend/src/lib/plan-share.js'
import { planImportSheet } from './upstream/frontend/src/sheets.jsx'

export function platformPlanBundle(plan) {
  const week = {}
  const routines = plan.blocks.map((block, index) => {
    const id = 'block-' + index
    for (const day of block.days) (week[day] ||= []).push(id)
    return {
      id, name: block.name,
      ex: block.exercises.map(item => ({
        id: item.id, sets: item.sets, weight: item.kg,
        ...(item.seconds ? { mode: 'time', sec: item.seconds } : { mode: 'reps', reps: item.reps }),
      })),
    }
  })
  return { opengym_plan: 1, name: plan.name, unit: 'kg', routines, week, customEx: [] }
}

export default function PlatformPlans({ plans, detail = false }) {
  const { t: fitbestText } = useTranslation()
  const { id } = useParams()
  const unit = useStore(state => state.S.unit)
  const current = plans.find(plan => plan.id === id)?.data
  const title = fitbestText('官方训练计划')
  const path = '/plan/official'
  return <div className="narrow fitbest-subpage">
    <PageHeader title={current?.name || title} back={detail ? path : '/plan'}
      backLabel={detail ? title : t('Plan')} />
    {!detail ? <div className="list fitbest-platform-plans">
      {plans.map(({ id: planId, data }) => <Link className="item fitbest-platform-plan" key={planId} to={path + '/' + planId}>
        <div className="grow">
          <h2 className="tt">{data.name}</h2>
          {data.description && <p className="ss">{data.description}</p>}
        </div>
        <Icon name="chevronRight" />
      </Link>)}
      {!plans.length && <EmptyState text={fitbestText('暂无官方训练计划')} />}
    </div> : current ? <>
      {current.description && <p className="fitbest-platform-description">{current.description}</p>}
      {current.blocks.map((block, index) => <Section key={index} title={block.name}
        footer={block.days.map(day => t(DAYN[day])).join(' · ')}>
        {block.exercises.map((item, order) => <div className="lrow fitbest-platform-target" key={order}>
          <span className="lrow-t">{exerciseNameFor(exOr(item.id))}</span>
          <span className="muted">{item.sets} × {item.seconds ? item.seconds + ' s' : item.reps}{item.kg > 0 ? ' · ' + item.kg + ' kg' : ''}</span>
        </div>)}
      </Section>)}
      <Button variant="primary" icon="plus" onClick={() => planImportSheet(parsePlan(platformPlanBundle(current), unit))}>{t('Add to my plan')}</Button>
    </> : <EmptyState text={fitbestText('此计划暂不可用')} />}
  </div>
}
