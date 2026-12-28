const PATHS = {
  dashboard: 'M4 4h6v7H4zM14 4h6v4h-6zM14 12h6v8h-6zM4 15h6v5H4z',
  box: 'M21 8 12 3 3 8v8l9 5 9-5V8ZM3 8l9 5 9-5M12 13v8',
  factory: 'M3 21V10l6 4v-4l6 4V6h3v15H3ZM7 17h.01M11 17h.01M15 17h.01',
  tag: 'M3 12V4h8l10 10-8 8L3 12ZM8 8h.01',
  cart: 'M3 4h2l2.4 11h10.2L20 8H6.2M9 19.5h.01M17 19.5h.01',
  truck: 'M3 6h11v10H3zM14 9h4l3 3v4h-7M7.5 18h.01M17.5 18h.01',
  percent: 'M19 5 5 19M7.5 8.5h.01M16.5 15.5h.01M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
  store:
    'M4 9l1.5-5h13L20 9M4 9h16v2a2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-6 0 2.5 2.5 0 0 1-5 0V9ZM6 13v7h12v-7M10 20v-4h4v4',
  users:
    'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c0-3.3 2.9-5.5 6.5-5.5s6.5 2.2 6.5 5.5M16 4.5a3 3 0 0 1 0 6M18.5 14.8c1.8.7 3 2.2 3 4.2',
  handshake: 'M3 11l4-4 4 2 3-2 4 4-5 6-3-1-3 2-4-5ZM11 9l3 3',
  file: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5',
  headset:
    'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H5a1 1 0 0 1-1-1v-4ZM20 14h-3v5h2a1 1 0 0 0 1-1v-4ZM17 19c0 1.5-2 2-5 2',
  cubes:
    'M8 3l4 2.3v4.4L8 12 4 9.7V5.3L8 3ZM16 11l4 2.3v4.4L16 20l-4-2.3v-4.4l4-2.3ZM8 14l4 2.3v4.4',
  wallet: 'M4 7a2 2 0 0 1 2-2h12v3M4 7v11a2 2 0 0 0 2 2h14V8H6a2 2 0 0 1-2-1ZM16.5 14h.01',
  chart: 'M4 20V10M9 20V4M14 20v-8M19 20V7M3 20h18',
  bars: 'M6 20v-7M12 20V5M18 20v-10M3 20h18',
  shield: 'M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6l8-3ZM8.5 12l2.5 2.5L16 9.5',
  gift: 'M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7c-2 0-4-1-4-2.5S10 2 12 5c2-3 4-1.5 4 0S14 7 12 7Z',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8',
  bell: 'M6 9a6 6 0 1 1 12 0c0 5 2 6 2 6H4s2-1 2-6ZM10 19a2 2 0 0 0 4 0',
  palette:
    'M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2-.6-1.2.2-2.5 1.6-2.5H17a4 4 0 0 0 4-4c0-5-4-9.5-9-9.5ZM7.5 11h.01M10 7.5h.01M14.5 7.5h.01',
  cloud: 'M7 18a4 4 0 0 1-.5-8 5.5 5.5 0 0 1 10.6-1A4.5 4.5 0 0 1 17 18H7Z',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5M12 8h.01',
} as const;

export type NavIconName = keyof typeof PATHS;

export function NavIcon({ name, className }: { name: NavIconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
