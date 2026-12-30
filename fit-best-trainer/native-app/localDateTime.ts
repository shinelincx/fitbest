import { readDisplay } from './displayPrefs'

export function hourCycle() {
  return readDisplay().hour12 ? 'h12' : 'h23'
}

export function localDateTime(date: Date, language?: string) {
  return date.toLocaleString(language, { hourCycle: hourCycle() })
}
