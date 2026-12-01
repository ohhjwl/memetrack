/** MemeTrack mark: an "m" whose last stroke rises into an arrow. */
export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} role="img" aria-label="MemeTrack">
      <rect width="64" height="64" rx="15" fill="#07070A" />
      <path d="M15 47V20l17 17 17-20" fill="none" stroke="#3DDC84" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M38.5 15.5H50.5V27.5" fill="none" stroke="#3DDC84" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="49" cy="47" r="3.6" fill="#3DDC84" />
    </svg>
  );
}
