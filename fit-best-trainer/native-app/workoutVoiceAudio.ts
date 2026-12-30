function clips() {
  return {
    zh: { start: require('./art/cues/zh-start.wav'), paused: require('./art/cues/zh-paused.wav'), resume: require('./art/cues/zh-resume.wav'), end: require('./art/cues/zh-end.wav') },
    en: { start: require('./art/cues/en-start.wav'), paused: require('./art/cues/en-paused.wav'), resume: require('./art/cues/en-resume.wav'), end: require('./art/cues/en-end.wav') },
  }
}

export type Cue = keyof ReturnType<typeof clips>['zh']

export function createCuePlayer(language: string, cue: Cue) {
  const audio = require('expo-audio') as typeof import('expo-audio')
  return audio.createAudioPlayer(clips()[language.startsWith('zh') ? 'zh' : 'en'][cue], { updateInterval: 100 })
}
