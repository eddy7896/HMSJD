import type { ReactNode } from 'react';
import { Icon } from './Icon.tsx';

/** The arch and star-pattern header shared by every public page (design system, ADR-0022). */
export function PublicHero({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <header className="hero">
      <div className="hero-art" aria-hidden="true" />
      <div className="hero-bar">
        <span className="hero-mark">
          <Icon name="mosque" />
        </span>
        {action}
      </div>
      <div className="hero-brand">
        <h1>{title}</h1>
        {subtitle && <p className="hero-sub">{subtitle}</p>}
      </div>
    </header>
  );
}
