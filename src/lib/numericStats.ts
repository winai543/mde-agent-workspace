export function numericStats() {
  return { count: 0, sum: 0, min: Infinity, max: -Infinity }
}

export function collectNumber(stats: ReturnType<typeof numericStats>, value: number) {
  stats.count++
  stats.sum += value
  stats.min = Math.min(stats.min, value)
  stats.max = Math.max(stats.max, value)
}
