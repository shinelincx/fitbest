import Svg, { Circle, Ellipse, G, Path } from 'react-native-svg'

type Period = 'week' | 'month' | 'year'

const blue = '#4553ef'
const navy = '#183e89'
const orange = '#ff8900'
const skin = '#ffaccd'
const shade = '#f68eae'

function Landscape({ period }: { period: Period }) {
  const year = period === 'year'
  return <>
    <Path fill="#f2f5fa" d={year
      ? 'M10 65Q9 39 50 29C93 19 119-10 145 13Q165 34 151 66L138 83 32 85Q14 83 10 65'
      : 'M9 62C6 41 32 27 52 17Q100-8 131 15Q164 37 151 65Q145 78 135 81L32 84Q10 84 9 62'}/>
    <Path fill="#e3eaf5" d={year
      ? 'M12 67Q25 50 49 62C71 71 80 19 94 35S112 22 127 45Q136 56 155 49Q153 71 134 84H30Z'
      : 'M9 59C36 46 43 68 70 55S97 68 125 54Q141 47 154 53Q150 74 134 81L27 84Q10 80 9 59'}/>
    <Path fill="#d3dff3" d="M12 72Q28 64 60 70C95 77 113 56 148 70L136 81Q123 86 97 78C73 70 62 83 30 84Q17 82 12 72"/>
    <G fill="#fff" transform={year ? 'translate(-12 -4)' : period === 'month' ? 'translate(-2 -1)' : undefined}>
      <Path d="M111 49q2-6 6-3 4-8 8-8 2 0 4 7 6-12 10 0 4-4 8-1 3-13 9-1 6-1 8 4l3 2Z"/>
      {period !== 'month' && <Path transform={year ? 'translate(20 -3) scale(1.45)' : undefined}
        d="M57 23q2-5 5-2 4-8 6 0 4-11 7 0 3-2 5 2Z"/>}
    </G>
    <G transform={year ? 'translate(4 -5) scale(1.5)' : period === 'month' ? 'translate(2 -1)' : undefined}>
      <Path fill="#84a4ff" d="M13 54C-1 53 7 46 2 41Q1 34 9 37L13 42C7 29 28 24 24 35Q19 44 22 52Z"/>
      <Path fill="#7b84ff" d="M17 54Q26 50 24 39C26 31 41 34 34 43Q29 47 31 54Z"/>
      <Path fill="none" stroke="#5964cc" strokeWidth=".6" d="M3 39Q10 40 12 52M19 30Q13 36 18 53M29 36Q25 42 27 51"/>
      <Path fill="#5154ce" d="M8 57Q10 51 14 53Q17 45 22 49Q28 44 33 53Q38 51 41 55Q27 53 12 57Z"/>
    </G>
    <G transform={year ? 'translate(-31 -18) scale(1.2)' : period === 'month' ? 'translate(-1 -1)' : undefined}>
      <Path fill="#797eff" d="M128 85C123 64 104 55 115 57Q124 59 129 76Q131 60 142 57L134 82Q150 54 154 57Q151 68 135 85Z"/>
      <Path fill="#91acff" d="M127 81Q106 48 117 59L128 77Q114 49 126 61L131 75Q142 58 139 69L131 83Z"/>
      <Path fill="none" stroke="#5660ce" strokeWidth=".65" d="M117 61L128 81M124 60L131 79M132 80L139 63M135 82L150 60"/>
      <Path fill="#5054cd" d="M105 86Q109 81 113 82C115 74 123 73 126 81Q130 77 134 83Q142 80 146 86Z"/>
    </G>
  </>
}

function Runner() {
  return <>
    <Ellipse cx="65" cy="94" rx="39" ry="3.2" fill="#d2def2"/>
    <Path fill={navy} d="M68 35C61 37 55 28 50 33Q48 34 48 37C38 41 46 48 55 43Q59 39 62 40L68 38Z"/>
    <Path fill={skin} d="M66 40L79 37 84 27Q81 23 85 22L90 25Q91 28 87 30L83 41Q82 43 69 45Z"/>
    <Path fill={shade} d="M65 42L69 38 70 34 67 33 62 39Z"/>
    <Path fill={skin} d="M66 32L72 31 73 37 69 38 66 36Z"/>
    <Path fill={navy} d="M65 35Q63 30 68 30Q76 27 73 33L69 33 67 36Z"/>
    <Path fill={orange} d="M66 33L73 30 76 31 66 35Z"/>
    <Path fill={skin} d="M57 59L66 63Q60 75 54 75L33 76 32 71 51 68Z"/>
    <Path fill={orange} d="M33 71L43 69 44 75 33 77Z"/>
    <Path fill={blue} d="M34 71Q32 75 35 78L34 87Q30 87 29 81L27 73Q27 70 34 71Z"/>
    <Path fill={skin} d="M72 58Q84 62 85 67L92 84 87 87 79 70 68 67Z"/>
    <Path fill={orange} d="M84 79L89 76 93 85 87 87Z"/>
    <Path fill="none" d="M86 83L90 81M88 86L92 84M36 72L37 75M39 71L40 75" stroke={navy} strokeWidth=".6"/>
    <Path fill={blue} d="M87 88L92 84Q97 85 102 85Q105 87 99 90L89 95Z"/>
    <Path fill={orange} d="M58 52L61 40Q64 36 68 39L71 43 68 46 67 53Z"/>
    <Path fill="#fff" d="M61 45L67 44 67 48 61 49Z"/>
    <Path fill="none" stroke={navy} strokeWidth=".6" d="M63 46V48M64 46V48M65 45V47"/>
    <Path fill={blue} d="M60 50L67 51 69 55 76 59 72 67 65 65 63 68Q56 67 54 61Z"/>
    <Path fill="none" stroke="#838aff" strokeWidth="1.1" d="M65 54L61 61Q62 64 66 65M56 59Q58 64 63 66"/>
    <Path fill={skin} d="M63 40Q62 37 58 40L51 46 46 56Q41 61 46 62Q49 64 51 59L56 50 63 45Z"/>
  </>
}

function Cyclist() {
  return <>
    <Ellipse cx="67" cy="95" rx="48" ry="1.7" fill="#d2def2"/>
    {[40, 98].map(cx => <G key={cx}>
      <Circle cx={cx} cy="75" r="18.6" fill="none" stroke={navy} strokeWidth="2.4"/>
      <Circle cx={cx} cy="75" r="17" fill="none" stroke="#607bbb" strokeWidth=".6"/>
      <Circle cx={cx} cy="75" r="1.8" fill={orange}/>
    </G>)}
    <Path fill="#dd6d00" d="M60 26L77 35Q87 38 82 46L68 68 63 65 73 45 54 38Z"/>
    <Path fill={blue} d="M63 63L69 66 68 70 73 72Q74 75 70 75L60 69Z"/>
    <Path fill="none" stroke={orange} strokeWidth="1.6" strokeLinejoin="round"
      d="M54 36L65 80 39 75 55 43 84 43 98 75M84 43L65 80M84 43L81 38H89Q92 44 88 46"/>
    <Path fill="none" stroke={navy} strokeWidth="1.3" d="M51 36H61M59 87L69 72M66 72H72M56 87H62"/>
    <Circle cx="65" cy="80" r="3.1" fill="none" stroke={orange} strokeWidth="1.6"/>
    <Path fill={orange} d="M53 27Q52 35 58 42L59 54 51 83 57 85 66 56 64 37 63 30Z"/>
    <Path fill={blue} d="M51 82L57 84Q57 87 62 88L61 90 49 87Z"/>
    <Path fill={shade} d="M70 22L74 20 78 23 76 28 72 26 70 29Z"/>
    <Path fill={navy} d="M72 22Q71 17 78 17L77 20 79 23 75 24 74 22Z"/>
    <Path fill="#fff" d="M74 21L77 20 78 21 75 22Z"/>
    <Path fill={blue} d="M50 28L56 15 72 22 75 30 74 36 82 38 80 44 69 43 64 31 60 31Z"/>
    <Path fill="#303f99" d="M57 16L65 20 61 23 61 31 51 28Z"/>
    <Path fill="none" stroke="#8f98fb" strokeWidth="1.1" d="M57 18L54 26M65 23L70 25M68 26L70 39 80 42"/>
    <Path fill={skin} d="M82 38L88 38Q93 39 90 46L87 46 86 43 81 43Z"/>
  </>
}

function Meditating() {
  return <>
    <Ellipse fill="#d3dcff" cx="77" cy="92" rx="43" ry="4.2"/>
    <Path fill={skin} d="M73 41L73 45 69 47 76 54 84 47 79 45 79 40Z"/>
    <Path fill={skin} d="M73 36L81 36 80 43 77 45 73 42Z"/>
    <Path fill={navy} d="M73 41L72 35 75 34Q78 31 81 36L80 40 78 37 74 37ZM74 40Q77 43 80 40Q79 47 75 43Z"/>
    <Path fill={blue} d="M60 59Q62 47 71 46L77 51 82 46Q91 47 94 59L87 61 84 57 83 69 70 69 67 57 66 61Z"/>
    <Path fill={skin} d="M60 59L67 60 63 70 44 79Q43 83 38 82L36 76 39 73 40 77 44 75 56 67ZM87 61L94 59 97 67 108 76 111 74 113 78Q112 84 107 82L104 79 90 71Z"/>
    <Path fill="#e06306" d="M74 69L48 76Q38 81 48 88L98 94 104 85 91 78Z"/>
    <Path fill={orange} d="M70 68L83 68 89 71 103 79Q110 85 103 90Q95 94 61 97L55 95 56 88 62 87 47 84Q42 81 47 77Z"/>
    <Path fill="none" stroke="#d76602" strokeWidth=".9" strokeLinecap="round"
      d="M48 77L79 83M55 88L101 79M69 70H84M75 70L74 78 77 78 76 70"/>
    <Path fill={blue} d="M56 90L49 89 47 98Q48 100 52 95H56ZM101 91L106 89 107 96Q104 96 101 91Z"/>
  </>
}

export function ReportArt({ period }: { period: Period }) {
  return <Svg width={132} height={80} viewBox="0 0 168 102" accessible={false}>
    <Landscape period={period}/>
    {period === 'week' ? <Runner/> : period === 'month' ? <Cyclist/> : <Meditating/>}
  </Svg>
}
