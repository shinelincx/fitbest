export function MiniRing({ values }: { values: number[] }) {
  const trained = values.filter((v) => v > 0).length
  const circumference = 2 * Math.PI * 8
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" className="shrink-0" aria-hidden="true">
      <circle cx="11" cy="11" r="8" fill="none" stroke="#e3e6ea" strokeWidth="2.5" />
      {trained > 0 && (
        <circle
          cx="11"
          cy="11"
          r="8"
          fill="none"
          stroke="#f8481f"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={`${(trained / 7) * circumference} ${circumference}`}
          transform="rotate(-90 11 11)"
        />
      )}
    </svg>
  )
}
