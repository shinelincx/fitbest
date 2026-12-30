export const metresPerMile = 1609.344
export const kilometresPerMile = metresPerMile / 1000

export function distanceLabel(metres: number, imperial: boolean) {
  return imperial ? Number((metres / metresPerMile).toFixed(3)) + ' mi' : metres / 1000 + ' km'
}

export function courseValue(metric: string, value: number, imperial: boolean) {
  if (imperial && metric === 'speed_kmh') return Number((value / kilometresPerMile).toFixed(1))
  if (imperial && metric === 'pace_s_km') return Number((value * kilometresPerMile).toFixed(1))
  return value
}

export function courseUnit(metric: string, unit: string, imperial: boolean) {
  if (imperial && metric === 'speed_kmh') return 'mph'
  if (imperial && metric === 'pace_s_km') return 's/mi'
  return unit
}
