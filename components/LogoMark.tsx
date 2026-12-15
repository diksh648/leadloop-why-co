export default function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true" focusable="false">
      <rect width="40" height="40" rx="12" fill="#12231C" />
      <path
        d="M10.5 15.1C10.5 12.5 12.6 10.4 15.2 10.4H21.2C24.9 10.4 27.9 13.4 27.9 17.1C27.9 20.8 24.9 23.8 21.2 23.8H18L12.7 27.5V22.6C11.4 21.5 10.5 19.5 10.5 17.3V15.1Z"
        fill="#D9F36B"
      />
      <path d="M15.8 16.8H23.2M15.8 20H20.1" stroke="#12231C" strokeWidth="2" strokeLinecap="round" />
      <circle cx="28.7" cy="27.2" r="4.7" fill="#2FAE83" stroke="#12231C" strokeWidth="2" />
      <path d="M26.6 27.2L28.1 28.7L30.9 25.8" stroke="#FFFDF8" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
