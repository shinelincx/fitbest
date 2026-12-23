import { useImperativeHandle, useRef, type Ref } from 'react'
import { View } from 'react-native'
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop, Text } from 'react-native-svg'
import { useTranslation } from 'react-i18next'
import type { SharePayload } from '../src/utils/sharePayload'
import { formatDistance, formatDuration } from '../src/utils/stats'

const ink = '#151719'
const muted = '#747474'
const accent = '#fb2637'
const maxSets = 8
const width = 360

function cardHeight(data: SharePayload) {
  const extra = data.v === 2 ? 126 : data.v === 3
    ? 42 + Math.min(maxSets, data.sets.length) * 24 + (data.sets.length > maxSets ? 24 : 0) : 0
  return 248 + (data.v === 2 ? 4 : Math.min(4, data.stats.length)) * 32 + extra + 62
}

function fit(text: string, max: number) {
  let value = ''
  let length = 0
  for (const char of text) {
    length += char.charCodeAt(0) < 128 ? 0.62 : 1
    if (length > max) return value + '…'
    value += char
  }
  return value
}

export default function WorkoutShareCard({ data, renderPng }: { data: SharePayload; renderPng?: Ref<() => Promise<string>> }) {
  const { t } = useTranslation()
  const height = cardHeight(data)
  const svg = useRef<Svg>(null)
  useImperativeHandle(renderPng, () => () => new Promise<string>((resolve, reject) => {
    if (!svg.current) return reject(new Error('Card unavailable'))
    // Handle a view disappearing while the native renderer is preparing the PNG.
    const timeout = setTimeout(() => reject(new Error('PNG timeout')), 10000)
    svg.current.toDataURL(base64 => {
      clearTimeout(timeout)
      if (base64) resolve(base64)
      else reject(new Error('PNG empty'))
    }, { width: width * 3, height: height * 3 })
  }), [height])
  const name = data.v === 2 ? t('本周训练总结') : data.v === 3 ? data.exercise : data.machine
  const subtitle = data.v === 2 ? data.range : data.subtitle
  const metric = data.v === 2 ? String(data.count) : data.metricValue
  const label = data.v === 2 ? t('训练次数') : data.metricLabel
  const unit = data.v === 2 ? t('次') : data.metricUnit
  const stats = data.v === 2 ? [
    { label: t('总时长'), value: formatDuration(data.durationSec) },
    { label: t('总距离'), value: formatDistance(data.distanceM) },
    { label: t('总消耗'), value: `${data.calories} kcal` },
    { label: t('连续训练'), value: t('{{count}} 天', { count: data.streak }) },
  ] : data.stats.slice(0, 4)
  const rowsY = data.v === 2 ? 374 : 248
  const tallest = data.v === 2 ? Math.max(1, ...data.days) : 1
  const summary = [name, subtitle, label, metric, unit, ...stats.map(item => `${item.label} ${item.value}`)].join(' · ')

  return <View accessible accessibilityLabel={summary} style={{ width: '100%', aspectRatio: width / height, borderRadius: 16, overflow: 'hidden' }}>
    <Svg ref={svg} width="100%" height="100%" viewBox={`0 0 ${width} ${height}`}>
      <Defs>
        <LinearGradient id="score" x1="0" y1="0" x2="100%" y2="65%">
          <Stop offset={0} stopColor="#ff664c" /><Stop offset={1} stopColor={accent} />
        </LinearGradient>
      </Defs>
      <Rect width={width} height={height} fill="white" />
      <Rect width={width} height={173} fill="url(#score)" />
      <G fill="none" stroke="#fff" strokeOpacity={0.12} strokeWidth={15}>
        {[42, 67, 92].map(radius => <Circle key={radius} cx={336} cy={115} r={radius} />)}
      </G>
      <Path d="M21 28h4l3-8 5 14 3-6h5" stroke="#fff" strokeWidth={2.3} strokeLinejoin="round" strokeLinecap="round" fill="none" />
      <Text x={48} y={33} fontSize={16} fontWeight="bold" fill="#fff">FITBEST</Text>
      <Text x={339} y={33} fontSize={13} textAnchor="end" fill="#fff">
        {fit(data.nickname || t('个人训练记录'), 14)}
      </Text>
      <Text x={21} y={82} fontSize={26} fontWeight="bold" fill="#fff">{fit(name, 11)}</Text>
      <Text x={21} y={109} fontSize={13} fill="#fff">{fit(subtitle, 22)}</Text>
      <Rect y={134} width={width} height={113} fill="white" rx={17} />
      <Text x={180} y={164} fontSize={14} textAnchor="middle" fill={muted}>
        {fit(label, 12)}{unit ? ` · ${fit(unit, 7)}` : ''}
      </Text>
      <Text x={180} y={217} fontSize={metric.length > 8 ? 32 : 42} textAnchor="middle" fill={ink} fontWeight="bold">
        {fit(metric, 10)}
      </Text>
      {data.v === 2 && data.days.map((minutes, i) => {
        const bar = Math.round(68 * minutes / tallest)
        return <G key={i} x={48 + i * 44} y={333}>
          <Rect x={-8} y={-Math.max(bar, 3)} width={16} height={Math.max(bar, 3)} rx={5} fill={minutes ? accent : '#eee'} />
          <Text y={-bar - 7} textAnchor="middle" fontSize={11} fill={muted}>{minutes}</Text>
          <Text y={18} textAnchor="middle" fontSize={12} fill={muted}>{t(['一','二','三','四','五','六','日'][i])}</Text>
        </G>
      })}
      {stats.map((stat, i) => <G y={rowsY + 32 * i} key={i}>
        <Rect x={21} width={318} height={1} fill="#e6e8eb" />
        <Text x={21} y={21} fontSize={13} fill={muted}>{fit(stat.label, 13)}</Text>
        <Text x={339} y={21} textAnchor="end" fontSize={15} fontWeight="bold" fill={ink}>{fit(stat.value, 8)}</Text>
      </G>)}
      {data.v === 3 && <G y={rowsY + 32 * stats.length + 8}>
        <Rect x={21} width={318} height={26} rx={4} fill="#f3f5f7" />
        {[t('组'), t('配重'), t('次数'), t('幅度')].map((title, i) =>
          <Text key={i} x={[30, 93, 222, 330][i]} textAnchor={i > 1 ? 'end' : 'start'} y={18}
            fontSize={12} fill={muted}>{fit(title, 6)}</Text>)}
        {data.sets.slice(0, maxSets).map((set, i) => <G key={i} y={44 + i * 24}>
          <Text x={30} fontSize={13} fill={muted}>{i + 1}</Text>
          <Text x={93} fontSize={13} fill={ink}>{set.weight ? `${set.weight} kg` : t('自重')}</Text>
          <Text x={222} textAnchor="end" fontSize={13} fill={ink}>{set.reps}</Text>
          <Text x={330} textAnchor="end" fontSize={13} fill={ink}>{set.romCm ? `${set.romCm} cm` : '—'}</Text>
        </G>)}
        {data.sets.length > maxSets && <Text x={30} y={44 + 24 * maxSets} fontSize={13} fill={muted}>
          {t('…还有 {{count}} 组', { count: data.sets.length - maxSets })}
        </Text>}
      </G>}
      <Rect x={21} y={height - 50} width={318} height={1} fill="#e6e8eb" />
      <Text x={21} y={height - 20} fontSize={12} fill={accent}>{fit(t('一起，为了活力'), 14)}</Text>
      <Text x={339} y={height - 20} textAnchor="end" fontSize={12} fill={muted}>
        {fit(data.v === 2 ? t('本周战报') : data.date, 10)}
      </Text>
    </Svg>
  </View>
}
