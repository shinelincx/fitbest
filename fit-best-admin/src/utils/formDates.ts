import type { KeyboardEvent } from 'react'

export const adminDateFormat = 'YYYY-MM-DD'
export const adminTimeFormat = 'HH:mm'

export function preventPickerSubmit(event: KeyboardEvent<HTMLElement>) {
  if (event.key === 'Enter') event.preventDefault()
}
