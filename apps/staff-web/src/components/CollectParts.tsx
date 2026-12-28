import { formatInrPaise } from '@hmsjd/i18n';
import { useEffect, useState } from 'react';
import { filterHouseholds, type HouseholdOption } from '../offline/households.ts';
import { QUICK_AMOUNTS_PAISE, type ActionCard } from '../offline/todo.ts';
import { Icon, type IconName } from './Icon.tsx';

type Locale = 'en' | 'ur';
export const WALK_IN = 'walk-in';

/** Find a household by typing part of the name, lane or house; the choice shows as a chip with Change. */
export function HouseholdPicker({
  households,
  selectedId,
  onSelect,
  locale,
}: {
  households: HouseholdOption[];
  selectedId: string;
  onSelect: (id: string) => void;
  locale: Locale;
}) {
  const [query, setQuery] = useState('');
  const ur = locale === 'ur';
  const selected = households.find((h) => h.id === selectedId);

  if (selectedId) {
    return (
      <div className="field-group">
        <span className="field-label">{ur ? 'گھرانہ' : 'Household'}</span>
        <div className="chip-selected">
          <Icon name="household" />
          <span className="chip-text">
            {selected ? (
              <>
                <strong>{selected.headName}</strong>
                <small>
                  {selected.lane}, {selected.houseOrLandmark}
                </small>
              </>
            ) : (
              <strong>{ur ? 'بغیر گھرانہ (آنے والا)' : 'Walk-in (no household)'}</strong>
            )}
          </span>
          <button type="button" className="btn btn-quiet" onClick={() => onSelect('')}>
            {ur ? 'بدلیں' : 'Change'}
          </button>
        </div>
      </div>
    );
  }

  const matches = filterHouseholds(households, query).slice(0, 6);
  return (
    <div className="field-group">
      <label htmlFor="household-search">{ur ? 'گھرانہ تلاش کریں' : 'Find household'}</label>
      <input
        id="household-search"
        type="search"
        className="field-input"
        autoComplete="off"
        placeholder={ur ? 'نام، گلی یا مکان' : 'Name, lane or house'}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <ul className="pick-list" aria-label={ur ? 'گھرانے' : 'Households'}>
        {matches.map((h) => (
          <li key={h.id}>
            <button
              type="button"
              className="pick-row"
              onClick={() => {
                setQuery('');
                onSelect(h.id);
              }}
            >
              <strong>{h.headName}</strong>
              <small>
                {h.lane}, {h.houseOrLandmark}
              </small>
            </button>
          </li>
        ))}
        {matches.length === 0 && (
          <li className="hint">
            {households.length === 0
              ? ur
                ? 'ابھی کوئی گھرانہ نہیں۔ نیا گھرانہ شامل کریں یا آنے والے کو چنیں۔'
                : 'No households yet. Add one, or choose walk-in.'
              : ur
                ? 'کوئی میل نہیں کھاتا'
                : 'No match'}
          </li>
        )}
        <li>
          <button type="button" className="pick-row is-walkin" onClick={() => onSelect(WALK_IN)}>
            <strong>{ur ? 'بغیر گھرانہ (آنے والا)' : 'Walk-in (no household)'}</strong>
          </button>
        </li>
      </ul>
    </div>
  );
}

/** Large amount field with one-tap amounts under it. */
export function AmountField({
  value,
  onChange,
  locale,
}: {
  value: string;
  onChange: (v: string) => void;
  locale: Locale;
}) {
  return (
    <div className="field-group">
      <label htmlFor="amount-input">{ur(locale) ? 'رقم (روپے)' : 'Amount (INR)'}</label>
      <input
        id="amount-input"
        inputMode="decimal"
        className="field-input field-amount"
        placeholder="0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <fieldset className="chips">
        <legend className="sr-only">{ur(locale) ? 'فوری رقم' : 'Quick amounts'}</legend>
        {QUICK_AMOUNTS_PAISE.map((p) => (
          <button
            key={p}
            type="button"
            className="chip-btn"
            aria-pressed={value === String(p / 100)}
            onClick={() => onChange(String(p / 100))}
          >
            {formatInrPaise(p)}
          </button>
        ))}
      </fieldset>
    </div>
  );
}

const ur = (l: Locale) => l === 'ur';

const CARD_TEXT: Record<
  ActionCard['id'],
  { icon: IconName; en: (n: number) => string; ur: (n: number) => string; goEn: string; goUr: string }
> = {
  attention: {
    icon: 'alert',
    en: (n) => `${n} ${n === 1 ? 'entry' : 'entries'} could not be sent`,
    ur: (n) => `${n} اندراجات نہیں بھیجے جا سکے`,
    goEn: 'Try again',
    goUr: 'دوبارہ کوشش',
  },
  vouchers: {
    icon: 'voucher',
    en: (n) => `${n} ${n === 1 ? 'voucher needs' : 'vouchers need'} your approval`,
    ur: (n) => `${n} واؤچر آپ کی منظوری کے منتظر`,
    goEn: 'Review',
    goUr: 'دیکھیں',
  },
  transfers: {
    icon: 'transfer',
    en: (n) => `${n} ${n === 1 ? 'transfer needs' : 'transfers need'} your approval`,
    ur: (n) => `${n} منتقلی آپ کی منظوری کی منتظر`,
    goEn: 'Review',
    goUr: 'دیکھیں',
  },
  corrections: {
    icon: 'shield',
    en: (n) => `${n} ${n === 1 ? 'correction waits' : 'corrections wait'} for the president or a vice president`,
    ur: (n) => `${n} درستی صدر یا نائب صدر کی منتظر`,
    goEn: 'Review',
    goUr: 'دیکھیں',
  },
  unsent: {
    icon: 'send',
    en: (n) => `${n} ${n === 1 ? 'entry' : 'entries'} waiting to send`,
    ur: (n) => `${n} اندراجات بھیجنے کے منتظر`,
    goEn: 'Send now',
    goUr: 'ابھی بھیجیں',
  },
};

/** What needs you today; calm when nothing does. */
export function ActionCards({
  cards,
  locale,
  onGo,
}: {
  cards: ActionCard[];
  locale: Locale;
  onGo: (card: ActionCard) => void;
}) {
  if (cards.length === 0) {
    return (
      <section className="card action-clear" aria-label={ur(locale) ? 'آج کے کام' : 'Needs you'}>
        <Icon name="check" />
        <p>{ur(locale) ? 'سب ٹھیک ہے۔ کچھ باقی نہیں۔' : 'All clear. Nothing is waiting for you.'}</p>
      </section>
    );
  }
  return (
    <section className="action-list" aria-label={ur(locale) ? 'آج کے کام' : 'Needs you'}>
      {cards.map((c) => {
        const x = CARD_TEXT[c.id];
        return (
          <div key={c.id} className={`card action-card is-${c.tone}`}>
            <Icon name={x.icon} />
            <p>{ur(locale) ? x.ur(c.count) : x.en(c.count)}</p>
            <button type="button" className="btn btn-pill" onClick={() => onGo(c)}>
              {ur(locale) ? x.goUr : x.goEn}
            </button>
          </div>
        );
      })}
    </section>
  );
}

/** A short message that goes away by itself; screen readers hear it (role=status). */
export function Toast({ message, onDone }: { message: string; onDone: () => void }) {
  useEffect(() => {
    if (!message) return;
    const id = setTimeout(onDone, 4000);
    return () => clearTimeout(id);
  }, [message, onDone]);
  if (!message) return null;
  return (
    <div className="toast no-print" role="status">
      <Icon name="check" />
      {message}
    </div>
  );
}
