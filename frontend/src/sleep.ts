// The API and older exports use decimal hours. Round once, only for display.
export function sleepFields(value?: number | null) {
  if (value == null) return { hours: '', minutes: '' }
  const total = Math.round(value * 60)
  return { hours: String(Math.floor(total / 60)), minutes: String(total % 60).padStart(2, '0') }
}

export function sleepHours({ hours, minutes }: ReturnType<typeof sleepFields>, original?: number | null) {
  if (!hours && !minutes) return null
  if (![hours, minutes].every(value => /^\d{0,2}$/.test(value))) return NaN
  const total = Number(hours) * 60 + Number(minutes)
  if (Number(minutes) >= 60 || total > 24 * 60) return NaN
  // Preserve sub-minute precision when editing other fields on a legacy entry.
  return original != null && Math.round(original * 60) === total ? original : total / 60
}
