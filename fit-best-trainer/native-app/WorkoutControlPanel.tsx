import type { ReactNode } from 'react'
import { workoutColors } from './workoutColors'
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Svg, { Path, Rect } from 'react-native-svg'
import X from 'lucide-react-native/icons/x'
import RefreshCw from 'lucide-react-native/icons/refresh-cw'

type Props = {
  children: ReactNode
  paused: boolean
  busy: boolean
  connected: boolean
  connecting: boolean
  retrySave: boolean
  onLock: () => void
  onSettings: () => void
  onClose: () => void
  onPause: () => void
  onResume: () => void
  onEnd: () => void
  onRetry: () => void
}

const colors = {
  lock: workoutColors.secondary, unlock: workoutColors.secondary, settings: workoutColors.secondary,
  pause: '#fff', end: workoutColors.accent, resume: '#25c58a', retry: workoutColors.accent,
}
type Icon = keyof typeof colors

function SymbolIcon({ icon, size }: { icon: Icon; size: number }) {
  if (icon === 'retry') return <RefreshCw color="white" size={size * .4}/>
  return <Svg width={size} height={size} viewBox="0 0 60 60" fill={icon === 'settings' || icon === 'lock' || icon === 'unlock' ? workoutColors.ink : 'white'}>
    {icon === 'pause' && <>
      <Rect x={19.3} y={19.4} width={5.4} height={21.2} rx={2.7} fill={workoutColors.ink}/>
      <Rect x={35.3} y={19.4} width={5.4} height={21.2} rx={2.7} fill={workoutColors.ink}/>
    </>}
    {icon === 'end' && <Rect x={20} y={20} width={20} height={20} rx={3.2}/>}
    {icon === 'resume' && <Path d="M22.7 21.6Q22.7 17 26.6 19.5L41 28.1Q44.6 30.3 41 32.6L26.6 42Q22.7 44.4 22.7 40Z"/>}
    {(icon === 'lock' || icon === 'unlock') && <>
      <Rect x={20.7} y={27.6} width={18.6} height={14.5} rx={1.5}/>
      <Path d={icon === 'unlock' ? 'M24.5 29V24a5.5 5.5 0 0 1 11 0v5' : 'M24.5 24a5.5 5.5 0 0 1 11 0v5'}
        stroke={workoutColors.ink} strokeWidth={2.3} strokeLinecap="round" fill="none"/>
    </>}
    {icon === 'settings' && <Path fillRule="evenodd" d="M27.5 20.2a10 10 0 0 1 5 0l2.2-1.4 3.6 2.1-.1 2.6 2.3 4 2.2 1.3v4.1l-2.4 1.1-2.3 3.6.1 2.4-3.6 2-2-1.5h-5l-2 1.5-3.6-2 .1-2.4-2.3-3.6-2.4-1.1v-4.1l2.2-1.3 2.3-4-.1-2.6 3.6-2.1ZM30 25.7a4.8 4.8 0 1 0 0 9.6 4.8 4.8 0 0 0 0-9.6"/>}
  </Svg>
}

function RoundButton({ icon, center, size, label, onPress, disabled }: {
  icon: Icon; center: number; size: number; label: string; onPress: () => void; disabled?: boolean
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={3} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [styles.circle, {
      left: `${center}%`, width: size, height: size, marginLeft: -size / 2, backgroundColor: colors[icon],
    }, (pressed || disabled) && styles.dim]}>
    <SymbolIcon icon={icon} size={size}/>
  </Pressable>
}

export default function WorkoutControlPanel(props: Props) {
  const { t } = useTranslation()
  const { width, height } = useWindowDimensions()
  const { paused, retrySave, busy, connected, connecting } = props
  const compact = width < height * 1.6
  const side = Math.min(76, Math.max(44, Math.min(height * .148, width * .105)))
  const main = Math.min(108, Math.max(48, Math.min(height * .212, width * .15)))
  const cross = Math.min(34, Math.max(22, height * .069))
  return <View style={[styles.sheet, compact && styles.narrow]} accessibilityViewIsModal>
    <Pressable accessibilityRole="button" accessibilityLabel={t('关闭')} onPress={props.onClose} style={styles.close}>
      <View style={[styles.closeDot, { width: cross, height: cross }]}>
        <X size={cross * .62} strokeWidth={2.6} color="#d5d8df"/>
      </View>
    </Pressable>
    <View style={styles.controls}>{props.children}</View>
    <View style={styles.actions}>
      <RoundButton icon="lock" label={t('锁定屏幕')}
        center={20.1} size={side} onPress={props.onLock} disabled={busy || retrySave || !connected}/>
      {retrySave ? <RoundButton icon="retry" label={t('重新保存本次训练')} center={50} size={main}
        disabled={busy} onPress={props.onRetry}/> : paused ? <>
        <RoundButton icon="end" center={39.45} size={main} label={t('结束训练')}
          disabled={busy || connecting} onPress={props.onEnd}/>
        <RoundButton icon="resume" center={60.55} size={main} disabled={busy || connecting}
          label={t(connected ? '恢复训练' : connecting ? '连接中…' : '重新连接原器械')} onPress={props.onResume}/>
      </> : <RoundButton icon="pause" center={50} size={main} label={t('暂停')} disabled={busy} onPress={props.onPause}/>}
      <RoundButton icon="settings" center={79.9} size={side} label={t('设置')} disabled={busy || retrySave}
        onPress={props.onSettings}/>
    </View>
  </View>
}

export function ScreenLock({ onUnlock }: { onUnlock: () => void }) {
  const { t } = useTranslation()
  const { width, height } = useWindowDimensions()
  const size = Math.max(48, Math.min(82, width * .091, height * .21))
  const inset = Math.min(width * .04, height * .08)
  return <View style={StyleSheet.absoluteFill} accessibilityViewIsModal pointerEvents="box-none">
    <View style={StyleSheet.absoluteFill} onStartShouldSetResponder={() => true}/>
    <Pressable accessibilityRole="button" accessibilityLabel={t('解锁屏幕')} onPress={onUnlock}
      style={[styles.circle, { left: inset, bottom: inset, width: size, height: size, backgroundColor: colors.unlock }]}>
      <SymbolIcon icon="unlock" size={size}/>
    </Pressable>
  </View>
}

export function ShortWorkoutDialog({ onClose, message }: { onClose: () => void; message: string }) {
  const { t } = useTranslation()
  const { width, height } = useWindowDimensions()
  const scale = Math.max(.94, Math.min(1.32, width / 904, height / 407))
  return <View style={styles.shade} accessibilityViewIsModal importantForAccessibility="yes">
    <View style={[styles.dialog, { width: 304 * scale, borderRadius: 12 * scale, padding: 22 * scale }]}>
      <Text accessibilityLiveRegion="polite" style={[styles.message, { textAlign: 'center', fontSize: 15 * scale,
        lineHeight: 22 * scale, marginTop: 10 * scale, marginBottom: 27 * scale }]}>{t(message)}</Text>
      <Pressable accessibilityRole="button" onPress={onClose}
        style={[styles.choice, styles.end, { alignSelf: 'center', height: Math.max(44, 39 * scale) }]}>
        <Text style={[styles.endText, { fontSize: 15 * scale }]}>{t('好的')}</Text>
      </Pressable>
    </View>
  </View>
}

export function EndWorkoutDialog({ onCancel, onEnd, disabled, canSave, goalTitle }: {
  goalTitle?: '训练时间到' | '目标达成'
  onCancel: () => void; onEnd: () => void; disabled: boolean; canSave: boolean
}) {
  const { t } = useTranslation()
  const { width, height } = useWindowDimensions()
  const scale = Math.max(.94, Math.min(1.32, width / 904, height / 407))
  return <View style={styles.shade} accessibilityViewIsModal importantForAccessibility="yes">
    <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onCancel}/>
    <View style={[styles.dialog, { width: 269 * scale, borderRadius: 13 * scale, paddingHorizontal: 22 * scale,
      paddingTop: 18 * scale, paddingBottom: 19 * scale }]}>
      <Text accessibilityRole="header" style={[styles.title, { fontSize: 18 * scale, lineHeight: 24 * scale }]}>
        {t(goalTitle ?? '结束运动')}
      </Text>
      <Text style={[styles.message, { fontSize: 15 * scale, lineHeight: 21 * scale, marginVertical: 18 * scale }]}>
        {t(goalTitle ? '运动仍在继续，是否结束？' : '你确定要结束运动吗？')}
      </Text>
      <View style={styles.choices}>
        <Pressable accessibilityRole="button" onPress={onCancel} hitSlop={4}
          style={({ pressed }) => [styles.choice, { height: 37 * scale }, pressed && styles.dim]}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.message, { fontSize: 15 * scale }]}>{t(goalTitle ? '继续' : '取消')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={onEnd} disabled={disabled} hitSlop={4}
          accessibilityHint={t(canSave ? '结束并保存' : '结束且不保存')}
          style={({ pressed }) => [styles.choice, styles.end, { height: 37 * scale }, (pressed || disabled) && styles.dim]}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.endText, { fontSize: 15 * scale }]}>{t('结束')}</Text>
        </Pressable>
      </View>
    </View>
  </View>
}

const styles = StyleSheet.create({
  sheet: { width: '80.55%', height: '89.75%', backgroundColor: workoutColors.panel,
    borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  narrow: { width: '94%' },
  controls: { position: 'absolute', top: '16%', height: '47%', left: '0.3%', right: '0.3%' },
  close: { position: 'absolute', top: 2, right: 10, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  closeDot: { backgroundColor: workoutColors.divider, borderRadius: 50, alignItems: 'center', justifyContent: 'center' },
  actions: { position: 'absolute', top: '68.5%', height: '23.55%', left: 0, right: 0, justifyContent: 'center' },
  circle: { position: 'absolute', borderRadius: 100, alignItems: 'center', justifyContent: 'center' },
  dim: { opacity: .52 },
  shade: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,.5)', alignItems: 'center', justifyContent: 'center' },
  dialog: { maxWidth: '94%', backgroundColor: '#fff' },
  title: { color: '#333', fontWeight: '600', textAlign: 'center', includeFontPadding: false },
  message: { color: '#333', textAlign: 'center', includeFontPadding: false },
  choices: { flexDirection: 'row', justifyContent: 'space-between' },
  choice: { width: '43.2%', backgroundColor: '#f0efef', borderRadius: 100, justifyContent: 'center', paddingHorizontal: 6 },
  end: { backgroundColor: workoutColors.accent },
  endText: { color: 'white', textAlign: 'center', fontWeight: '500', includeFontPadding: false },
})
