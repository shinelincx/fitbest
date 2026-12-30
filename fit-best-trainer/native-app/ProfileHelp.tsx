import { themedStyles, usePalette } from './appTheme'
import { ImageBackground, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { ModeIcon } from './SportIcons'

const connect = '点击「快速开始」，选择附近的蓝牙器械进行连接。'
const modes = [['quick', '快速开始'], ['target', '设定目标'], ['custom', '自定义']] as const
const bluetooth = 'M-13-13 12 11 0 23V-23L12-11-13 13'

function BluetoothDiagram() {
  const palette = usePalette()
  const styles = stylesFor(palette)
  return <View accessible={false} style={[styles.figure, { aspectRatio: 447 / 488 }]}>
    <Svg width="100%" height="100%" viewBox="0 0 447 488">
      <Defs>
        <LinearGradient id="screen" x1="0%" x2="70%" y1="0%" y2="100%">
          <Stop offset="0%" stopColor="#dedfe7"/>
          <Stop offset="35%" stopColor="#cac9ce"/>
          <Stop offset="68%" stopColor="#dddde0"/>
          <Stop offset="100%" stopColor="#e6e6e7"/>
        </LinearGradient>
      </Defs>
      <Rect x={136} y={31} width={194} height={421} fill="url(#screen)"/>
      <Path d="M200 447H266" stroke="#171719" strokeWidth={3} strokeLinecap="round"/>
      <G stroke="white" strokeWidth={1.5} fill="none" strokeLinecap="round">
        <Path d="M156 83v-1m3 1v-3m3 3v-5m3 5v-7M274 78q6-5 12 0m-10 2q4-3 8 0m-6 2q2-1 4 0"/>
        <Rect x={293} y={77} width={15} height={7} rx={1}/>
        <Path d="M296 80.5h7m8 0v1"/>
      </G>
      <G fill="#6e6e71">
        <Rect x={151} y={96} width={79} height={79} rx={11}/>
        <Rect x={236} y={96} width={79} height={79} rx={11}/>
        <Rect x={151} y={182} width={36} height={36} rx={9}/>
        <Rect x={194} y={182} width={36} height={36} rx={9}/>
        <Rect x={151} y={225} width={79} height={36} rx={9}/>
        {[236, 279].map(x => <Rect key={x} x={x} y={182} width={36} height={79} rx={10}/>)}
        {[151, 194, 236, 279].map(x => <Rect key={x} x={x} y={268} width={36} height={36} rx={9}/>)}
      </G>
      <Circle cx={208} cy={118} r={14} fill="#34cf5d"/>
      <Circle cx={208} cy={153} r={14} fill="#0084ff"/>
      <Path d="M208 123v-6m-3-2q-2 2 0 5m6-5q2 2 0 5m-8-7q-4 4 0 9m10-9q4 4 0 9"
        stroke="#fff" fill="none" strokeWidth={1.2}/>
      <G fill="#fff">
        <Path d="M272 147l10 6-10 6zM236 233h36v18q0 10-10 10h-16q-10 0-10-10ZM279 211h36v40q0 10-10 10h-16q-10 0-10-10Z"/>
        <Path opacity=".48" d="M246 153l6-4v8l-6-4 1-1 11-3v8ZM308 153l-6-4v8l6-4-1-1-11-3v8ZM255 112h40v3h-40Z"/>
        <Path d="M164 278h10l-3 7v9h-4v-9ZM247 282h4l2-3h5l2 3h3v10h-16Z"/>
        <Circle cx={255} cy={287} r={3.5} fill="#6e6e71"/>
        <Circle cx={297} cy={286} r={5}/>
        <Circle cx={163} cy={243} r={6}/><Circle cx={166} cy={241} r={5} fill="#6e6e71"/>
        <Rect x={178} y={242} width={32} height={2} rx={1}/>
      </G>
      <G stroke="#fff" strokeWidth={1.6} fill="none" strokeLinejoin="round">
        <Circle cx={169} cy={200} r={7}/><Path d="M169 195v5l4 2M204 203v-9h11"/>
        <Rect x={209} y={198} width={11} height={8} rx={1}/>
        <Rect x={207} y={278} width={10} height={16} rx={1}/>
        <Path d="M207 283h10m-7 4h5m-5 3h5"/>
        <Circle cx={297} cy={286} r={8}/>
      </G>
      <G fill="#c8c8cb">
        <Circle cx={254} cy={244} r={4}/>
        <Path d="M289 242h4l5-4v12l-5-4h-4Z"/>
      </G>
      <Path d="M254 237v-2m0 18v-2m-7-7h-2m18 0h-2m41-3q3 3 0 6m3-8q5 5 0 10"
        fill="none" stroke="#c8c8cb" strokeWidth={1.5}/>
      <Circle cx={149} cy={147} r={44} fill="#151928" opacity=".1"/>
      <Circle cx={149} cy={141} r={42} fill="#087cff"/>
      <G fill="none" stroke="#fff" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
        <Path transform="translate(149 141)" d={bluetooth}/>
        <Path transform="translate(208 153) scale(.26)" d={bluetooth}/>
      </G>
    </Svg>
  </View>
}

function PowerDiagram() {
  const palette = usePalette()
  const styles = stylesFor(palette)
  return <View accessible={false} style={[styles.figure, { aspectRatio: 447 / 291 }]}>
    <Svg width="100%" height="100%" viewBox="0 0 447 291">
      <Circle cx={228} cy={146} r={120} fill="#f0f3f7"/>
      <Path d="M164 44A120 120 0 0 1 336 199H210Q164 199 164 153Z" fill="white"/>
      <G fill="none" stroke="#dadada" strokeWidth={2.3} strokeLinecap="round">
        <Circle cx={228} cy={146} r={120}/>
        <Path d="M164 44V153Q164 199 210 199H336"/>
        <Path d="M249 102V124M243 104a21 21 0 1 0 12 0" stroke="#d2d2d2"/>
        <Path transform="translate(206 168) scale(.37)" d={bluetooth} strokeWidth={3.5} stroke="#bcbec1"/>
      </G>
      <Circle cx={191} cy={168} r={5.2} fill="#30ca56"/>
    </Svg>
  </View>
}

function HomeDiagram() {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  return <View style={[styles.figure, styles.preview]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <View style={styles.phone}>
      <View style={styles.speaker}/>
      <View style={styles.screen}>
        <View style={styles.toolbar}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.selector}>{t('选择器械')} ﹀</Text>
          <View style={styles.avatar}>
            <Svg width={14} height={14} viewBox="0 0 24 24">
              <Circle cx={12} cy={7} r={4} fill="none" stroke="#00b8bf" strokeWidth={1.6}/>
              <Path d="M4 21Q4 13 12 13T20 21Z" stroke="#00b8bf" fill="none" strokeWidth={1.6}/>
            </Svg>
          </View>
        </View>
        <ImageBackground style={styles.banner} source={require('./art/course.jpg')}>
          <Text style={styles.brand}>FitBest</Text>
        </ImageBackground>
        <View style={styles.actions}>
          {modes.map(([mode, title]) => <View key={mode} style={styles.action}>
            <View style={styles.mode}><ModeIcon mode={mode}/></View>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.caption}>{t(title)}</Text>
          </View>)}
        </View>
        <Text style={styles.explore}>{t('运动探索')}</Text>
        <View style={styles.photos}>
          <ImageBackground source={require('./art/plan.jpg')} style={styles.photo}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.photoTitle}>{t('课程训练')}</Text>
          </ImageBackground>
          <ImageBackground source={require('./art/scenic.jpg')} style={styles.photo}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.photoTitle}>{t('风景视频')}</Text>
          </ImageBackground>
        </View>
      </View>
      <View style={styles.handle}/>
    </View>
  </View>
}

function Guide() {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  return <>
    <Text style={styles.body}>{t('FitBest 可以记录器械训练、查看计划和挑战，并按周、月、年回顾运动数据。')}</Text>
    <Text accessibilityRole="header" style={styles.subhead}>{t('运动')}</Text>
    <Text style={styles.body}>{t('在左上角选择器械类型，再选择训练方式。')}</Text>
    <Text style={styles.body}>- {t(connect)}</Text>
    <Text style={styles.body}>- {t('点击「设定目标」，按时间、距离或热量设置本次训练目标。')}</Text>
    <Text style={styles.body}>- {t('在「运动探索」中查看当前器械支持的课程和风景视频。')}</Text>
    <HomeDiagram/>
    <Text accessibilityRole="header" style={styles.subhead}>{t('计划')}</Text>
    <Text style={styles.body}>{t('浏览训练安排，点击计划查看每次训练的时长和强度。')}</Text>
    <Text accessibilityRole="header" style={styles.subhead}>{t('挑战')}</Text>
    <Text style={styles.body}>{t('在 HYROX 或 BTWE 详情中查看各组动作，进入训练时会打开对应站点。')}</Text>
    <Text accessibilityRole="header" style={styles.subhead}>{t('运动报告')}</Text>
    <Text style={styles.body}>{t('在「我的」中打开「运动报告」，选择周期和器械查看运动详情。')}</Text>
  </>
}

function Questions() {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  return <>
    <Text accessibilityRole="header" style={styles.subhead}>1.{t('如何将设备与 FitBest 连接？')}</Text>
    <Text style={styles.body}>1. {t('打开手机蓝牙，并允许 FitBest 使用蓝牙或查找附近设备。')}</Text>
    <BluetoothDiagram/>
    <Text style={styles.body}>2. {t('打开器械电源，唤醒处于待机状态的设备。')}</Text>
    <PowerDiagram/>
    <Text style={styles.body}>3. {t(connect)}</Text>
    <Text accessibilityRole="header" style={styles.subhead}>2.{t('为什么没有搜到设备？')}</Text>
    <Text style={styles.body}>{t('确认选择的器械类型正确，设备未连接到其他手机或应用，然后点击「重新搜索」。')}</Text>
    <Text accessibilityRole="header" style={styles.subhead}>3.{t('如何查看训练记录？')}</Text>
    <Text style={styles.body}>{t('进入「我的」并选择「运动记录」，点击记录查看详情。')}</Text>
  </>
}

export default function ProfileHelp({ topic }: { topic: '新手指南' | '常见问题' }) {
  const palette = usePalette()
  const styles = stylesFor(palette)
  const { t } = useTranslation()
  return <ScrollView key={topic} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
    <Text accessibilityRole="header" style={styles.heading}>{t(topic)}</Text>
    {topic === '新手指南' ? <Guide/> : <Questions/>}
  </ScrollView>
}

const stylesFor = themedStyles(palette => StyleSheet.create({
  content: { paddingHorizontal: 15, paddingBottom: 36, gap: 9 },
  heading: { fontSize: 28, fontWeight: '600', lineHeight: 36, color: palette.text, marginBottom: 4 },
  subhead: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: palette.text },
  body: { fontSize: 16, lineHeight: 19.5, color: palette.text },
  figure: { width: '95%', maxWidth: 490, backgroundColor: palette.subtle, borderRadius: 12, overflow: 'hidden' },
  preview: { paddingVertical: 44, alignItems: 'center' },
  phone: { width: '72%', paddingHorizontal: '4%', borderRadius: 37, paddingVertical: 16, alignItems: 'center',
    backgroundColor: palette.card, borderWidth: 3, borderColor: palette.line, boxShadow: '2px 3px 10px #59708644' },
  speaker: { width: 36, height: 4, borderRadius: 3, backgroundColor: palette.subtle, marginBottom: 18 },
  screen: { backgroundColor: palette.page, width: '100%', borderWidth: 1, borderColor: palette.line },
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 9, gap: 6 },
  selector: { color: palette.text, fontSize: 14, fontWeight: '800', flexShrink: 1 },
  avatar: { width: 21, height: 21, borderRadius: 12, backgroundColor: '#bef8fa', alignItems: 'center', justifyContent: 'center' },
  banner: { aspectRatio: 1.9, justifyContent: 'center', paddingLeft: 12 },
  brand: { fontSize: 20, color: 'white', fontStyle: 'italic', fontWeight: '900' },
  actions: { flexDirection: 'row', marginVertical: 15, alignItems: 'center' },
  action: { flex: 1, alignItems: 'center' },
  mode: { transform: [{ scale: .57 }], marginVertical: -9 },
  caption: { fontSize: 9, textAlign: 'center', color: palette.text, marginTop: 4 },
  explore: { fontSize: 12, fontWeight: '700', color: palette.text, marginLeft: 9 },
  photos: { flexDirection: 'row', gap: 5, padding: 8 },
  photo: { flex: 1, aspectRatio: .82, justifyContent: 'flex-end', padding: 6, borderRadius: 6, overflow: 'hidden' },
  photoTitle: { fontSize: 10, fontWeight: '700', color: 'white' },
  handle: { width: '36%', height: 3, marginTop: 12, borderRadius: 2, backgroundColor: palette.text },
}))
