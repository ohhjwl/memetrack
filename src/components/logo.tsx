/** MemeTrack mark: an "m" whose last stroke rises into an arrow. Drawn in the text colour; the app icon keeps its own tile. */
export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="9 9 46 46" width={size} height={size} className={className} role="img" aria-label="MemeTrack">
      <path d="M15 47V20l17 17 17-20" fill="none" stroke="currentColor" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M38.5 15.5H50.5V27.5" fill="none" stroke="currentColor" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="49" cy="47" r="3.6" fill="currentColor" />
    </svg>
  );
}
