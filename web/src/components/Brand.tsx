export function CrownMark({ className = '' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 44"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 text-[#f0d27a] drop-shadow-[0_0_12px_rgba(255,204,81,0.38)] ${className}`}
    >
      <path d="M0 4l16 5 6 12L7 14zm8 14 12 6 4 8 4-8 12-6-16 25zM48 4L32 9l-6 12 15-7zM24 0l5 7-5 10-5-10z" />
      <path d="M0 15l7 3 9 15L4 22zm48 0-7 3-9 15 12-11z" />
    </svg>
  )
}

export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span
      className={`whitespace-nowrap font-serif font-black leading-none ${className}`}
    >
      <span className="text-lg leading-none tracking-[-0.04em] max-[360px]:text-base lg:text-2xl">
        <span className="text-white">Skin</span>
        <span className="text-[#f0d27a]">Battle</span>
        <span className="font-sans text-[0.52em] font-bold tracking-[0.03em] text-[#b5bfd1] uppercase">
          .lol
        </span>
      </span>
    </span>
  )
}
