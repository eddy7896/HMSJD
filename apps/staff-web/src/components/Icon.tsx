/**
 * The one icon set: 24px outlined line icons (design system, ADR-0022). Drawn for this project, so no licence to check.
 * An icon never replaces a word: every use sits beside a label or carries `title`.
 */
const PATHS = {
  home: 'M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  collect: 'M3 7h18v10H3z M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z M6 10v.01 M18 14v.01',
  spend: 'M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6',
  funds: 'M4 7a2 2 0 0 1 2-2h12v4 M4 7v10a2 2 0 0 0 2 2h14V9H6a2 2 0 0 1-2-2 M16 14h2',
  household: 'M4 20V10l8-6 8 6v10z M10 20v-6h4v6',
  cash: 'M3 7h18v10H3z M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z M6 10v.01 M18 14v.01',
  voucher: 'M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6',
  transfer: 'M4 8h14 M14 4l4 4-4 4 M20 16H6 M10 12l-4 4 4 4',
  report: 'M6 3h9l4 4v14H6z M14 3v5h5 M9 17v-3 M12 17v-5 M15 17v-2',
  settings: 'M4 7h10 M18 7h2 M4 17h2 M10 17h10 M14 5v4 M6 15v4',
  bell: 'M6 17v-6a6 6 0 0 1 12 0v6l1.5 2h-15z M10 21a2 2 0 0 0 4 0',
  check: 'M5 12.5 10 17.5 19 7',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v5l3 2',
  alert: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 8v5 M12 16.5v.01',
  send: 'M12 16V4 M7 9l5-5 5 5 M5 20h14',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M3 12h18 M12 3c3 3 3 15 0 18 M12 3c-3 3-3 15 0 18',
  back: 'M15 5l-7 7 7 7',
  qr: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h2v2h-2z M18 14h2v6h-4 M14 18v2',
  mosque: 'M5 21V12c0-3 3-4 7-9 4 5 7 6 7 9v9 M3 21h18 M10 21v-4a2 2 0 0 1 4 0v4',
  calendar: 'M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4',
  shield: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z M9 12l2 2 4-4',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, title }: { name: IconName; title?: string }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {title ? <title>{title}</title> : null}
      <path d={PATHS[name]} />
    </svg>
  );
}
