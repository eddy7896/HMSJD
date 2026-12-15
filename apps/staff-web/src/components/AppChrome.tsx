import type { ReactNode } from 'react';
import logoUrl from '../../../../documentation/design-system/logo/logo-mark.svg';
import { Icon, type IconName } from './Icon.tsx';
import type { Tone } from './tone.ts';

export type Group = 'home' | 'collect' | 'spend' | 'funds';

/** Four bottom items (design rule FRM-5); the views inside a group are chosen with a segmented control. */
export const GROUPS: { id: Group; icon: IconName; en: string; ur: string }[] = [
  { id: 'home', icon: 'home', en: 'Home', ur: 'ہوم' },
  { id: 'collect', icon: 'collect', en: 'Collect', ur: 'وصولی' },
  { id: 'spend', icon: 'spend', en: 'Spend', ur: 'اخراجات' },
  { id: 'funds', icon: 'funds', en: 'Funds', ur: 'فنڈز' },
];

export function AppHero({
  title,
  subtitle,
  greeting,
  waiting,
  waitingLabel,
  languageLabel,
  onLanguage,
  onBell,
  compact,
}: {
  title: string;
  subtitle: string;
  greeting: string;
  waiting: number;
  waitingLabel: string;
  languageLabel: string;
  onLanguage: () => void;
  onBell: () => void;
  compact: boolean;
}) {
  return (
    <header className={compact ? 'hero is-compact no-print' : 'hero no-print'}>
      <div className="hero-art" aria-hidden="true" />
      <div className="hero-bar">
        <button type="button" className="btn btn-pill btn-quiet" onClick={onLanguage}>
          <Icon name="globe" />
          {languageLabel}
        </button>
        <button type="button" className="icon-btn" onClick={onBell} aria-label={waitingLabel}>
          <Icon name="bell" />
          {waiting > 0 && <span className="badge-dot">{waiting}</span>}
        </button>
      </div>
      <div className="hero-brand">
        <img src={logoUrl} alt="" width={48} height={48} />
        <h1>{title}</h1>
        {!compact && <p className="hero-sub">{subtitle}</p>}
      </div>
      {!compact && <p className="hero-greeting">{greeting}</p>}
    </header>
  );
}

export function BottomNav({
  active,
  locale,
  onSelect,
}: {
  active: Group;
  locale: 'en' | 'ur';
  onSelect: (g: Group) => void;
}) {
  return (
    <nav className="bottom-nav no-print" aria-label="Staff sections">
      {GROUPS.map((g) => (
        <button
          key={g.id}
          type="button"
          className={active === g.id ? 'nav-item is-on' : 'nav-item'}
          aria-current={active === g.id ? 'page' : undefined}
          onClick={() => onSelect(g.id)}
        >
          <Icon name={g.icon} />
          <span>{locale === 'ur' ? g.ur : g.en}</span>
        </button>
      ))}
    </nav>
  );
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented no-print" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="tab"
          aria-selected={value === o.id}
          className={value === o.id ? 'seg is-on' : 'seg'}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function ServiceTile({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  return (
    <button type="button" className="tile" onClick={onClick}>
      <Icon name={icon} />
      <span>{label}</span>
    </button>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="block">
      <h2 className="block-title">{title}</h2>
      {children}
    </section>
  );
}

/** A status is always an icon plus a word (design rule A11Y-1). */
export function StatusChip({ tone, children }: { tone: Tone; children: ReactNode }) {
  const icon: IconName | null = tone === 'ok' ? 'check' : tone === 'wait' ? 'clock' : tone === 'bad' ? 'alert' : null;
  return (
    <span className={tone === 'plain' ? 'status-pill' : `status-pill is-${tone}`}>
      {icon && <Icon name={icon} />}
      {children}
    </span>
  );
}
