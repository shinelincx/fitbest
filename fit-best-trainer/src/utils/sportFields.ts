import type { SportFields } from '../types'

// Keep legacy records unclassified. Never send a partial goal on restore.
export function sportFields(input: SportFields): SportFields {
  const { sportTypeCode, targetType, targetValue } = input
  if (!sportTypeCode || !Number.isInteger(sportTypeCode) || sportTypeCode < 1 || sportTypeCode > 7) return {}
  if (sportTypeCode !== 2) return { sportTypeCode }
  return targetType && [1, 2, 3].includes(targetType) && targetValue && targetValue > 0 && Number.isFinite(targetValue)
    ? { sportTypeCode, targetType, targetValue } : {}
}
