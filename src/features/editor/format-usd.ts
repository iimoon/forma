// Format integer cents without converting large monetary values to JS floats.
export function usd(minor: string) {
  const padded = minor.padStart(3, '0')
  return `$${new Intl.NumberFormat('en-US').format(BigInt(padded.slice(0, -2)))}.${padded.slice(-2)}`
}
