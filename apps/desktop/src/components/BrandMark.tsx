export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="brand-mark"
    >
      <rect
        x="1.25"
        y="1.25"
        width="29.5"
        height="29.5"
        rx="7.75"
        className="brand-mark-bg"
        strokeWidth="1.5"
      />
      <path
        d="M9.5 12.25H20M20 12.25L16.75 9M20 12.25L16.75 15.5"
        className="brand-mark-arrow-accent"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M22.5 19.75H12M12 19.75L15.25 16.5M12 19.75L15.25 23"
        className="brand-mark-arrow-ink"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="9.25" cy="12.25" r="1.75" className="brand-mark-dot-accent" />
      <circle cx="22.75" cy="19.75" r="1.75" className="brand-mark-dot-ink" />
    </svg>
  )
}
