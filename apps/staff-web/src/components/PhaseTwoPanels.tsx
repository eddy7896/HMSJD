import { formatInrPaise } from '@hmsjd/i18n';
import { useRef, useState } from 'react';
import { normalizeStrokes, type SignatureStrokes, strokesToPath, type CashCountView } from '../offline/cashCount.ts';
import { DEFAULT_SETTINGS, type MosqueSettings } from '../offline/settings.ts';
import {
  buildVoucherChanges,
  decisionMessage,
  type VoucherDetail,
  type VoucherView,
  WELFARE_PURPOSES,
} from '../offline/voucher.ts';

const CHANGE_ERRORS = {
  INVALID_MONEY: 'Enter an amount in rupees, more than zero.',
  PURPOSE_REQUIRED: 'Enter the purpose.',
  INVALID_WELFARE_PURPOSE: 'Pick one of the welfare purposes.',
  NOTHING_CHANGED: 'Nothing was changed.',
} as const;

/** A box to sign in with a finger or pen. Hands back small 0 to 1000 strokes, or null when empty. */
export function SignaturePad({
  label,
  onChange,
}: {
  label: string;
  onChange: (strokes: SignatureStrokes | null) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Array<Array<{ x: number; y: number }>>>([]);
  const drawing = useRef(false);

  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function emit() {
    const c = canvasRef.current;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    onChange(normalizeStrokes(strokes.current, rect.width, rect.height));
  }

  function draw(p: { x: number; y: number }, fresh: boolean) {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const list = strokes.current[strokes.current.length - 1];
    const prev = fresh ? p : (list[list.length - 2] ?? p);
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#111';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }

  return (
    <div className="field-group signature-group">
      <span>{label}</span>
      <canvas
        ref={canvasRef}
        width={300}
        height={100}
        aria-label={label}
        className="signature-pad"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          const p = point(e);
          strokes.current.push([p]);
          draw(p, true);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const p = point(e);
          strokes.current[strokes.current.length - 1].push(p);
          draw(p, false);
        }}
        onPointerUp={() => {
          drawing.current = false;
          emit();
        }}
      />
      <button
        type="button"
        className="btn"
        onClick={() => {
          strokes.current = [];
          canvasRef.current?.getContext('2d')?.clearRect(0, 0, 300, 100);
          onChange(null);
        }}
      >
        Clear
      </button>
    </div>
  );
}

export function SignatureView({ strokes, label }: { strokes: SignatureStrokes | null | undefined; label: string }) {
  if (!strokes || strokes.length === 0) return <span>{label}: not signed</span>;
  return (
    <svg
      role="img"
      aria-label={`${label} signature`}
      viewBox="0 0 1000 1000"
      width={120}
      height={40}
      preserveAspectRatio="none"
    >
      <path d={strokesToPath(strokes)} fill="none" stroke="#111" strokeWidth={12} strokeLinecap="round" />
    </svg>
  );
}

export function CashCountHistory({ counts }: { counts: CashCountView[] }) {
  if (counts.length === 0) return <p>No saved cash counts yet.</p>;
  return (
    <ul className="queue-list">
      {counts.map((c) => (
        <li key={c.id} className="queue-item">
          <span>
            {c.businessDate} · {c.sourceKind} · {c.fundCode} · {formatInrPaise(c.totalPaise)} · {c.recorderName},{' '}
            {c.witness1Name}, {c.witness2Name}
          </span>
          <SignatureView strokes={c.witnessSignatures?.witness1} label={c.witness1Name} />
          <SignatureView strokes={c.witnessSignatures?.witness2} label={c.witness2Name} />
        </li>
      ))}
    </ul>
  );
}

/** The president changes the approval threshold and the Hijri day adjustment. */
const SETTINGS_TEXT = {
  title: ['Mosque settings', 'مسجد کی ترتیبات'],
  threshold: ['Two approvals from (INR)', 'دو منظوریاں اس رقم سے (روپے)'],
  hijri: ['Hijri date adjustment', 'ہجری تاریخ میں ردوبدل'],
  earlier: ['One day earlier', 'ایک دن پہلے'],
  none: ['No change', 'کوئی تبدیلی نہیں'],
  later: ['One day later', 'ایک دن بعد'],
  save: ['Save settings', 'ترتیبات محفوظ کریں'],
  onlyPresident: ['Only the president can change these.', 'یہ صرف صدر بدل سکتے ہیں۔'],
} as const;

export function SettingsCard({
  locale = 'en',
  settings,
  canChange,
  onSave,
}: {
  locale?: 'en' | 'ur';
  settings: MosqueSettings;
  canChange: boolean;
  onSave: (next: MosqueSettings) => Promise<string>;
}) {
  const [rupees, setRupees] = useState(String(settings.voucherThresholdPaise / 100));
  const [adjust, setAdjust] = useState<-1 | 0 | 1>(settings.hijriAdjustDays);
  const [message, setMessage] = useState('');
  const s = (k: keyof typeof SETTINGS_TEXT) => SETTINGS_TEXT[k][locale === 'ur' ? 1 : 0];
  const threshold = formatInrPaise(settings.voucherThresholdPaise);
  const hijriNow =
    locale === 'ur'
      ? settings.hijriAdjustDays === 0
        ? 'جیسا کیلنڈر بتائے'
        : `${settings.hijriAdjustDays} دن کے فرق سے`
      : settings.hijriAdjustDays === 0
        ? 'as the calendar says'
        : `shifted by ${settings.hijriAdjustDays} day`;
  return (
    <section className="card">
      <h2>{s('title')}</h2>
      <p>
        {locale === 'ur'
          ? `${threshold} یا اس سے زیادہ کے واؤچر کو دو منظوریاں چاہئیں۔ ہجری تاریخیں: ${hijriNow}۔`
          : `Vouchers of ${threshold} or more need two approvals. Hijri dates are ${hijriNow}.`}
      </p>
      {canChange ? (
        <form
          className="field-group"
          onSubmit={async (e) => {
            e.preventDefault();
            const paise = Math.round(Number(rupees) * 100);
            if (!Number.isFinite(paise) || paise <= 0) {
              setMessage('Enter an amount in rupees, more than zero.');
              return;
            }
            setMessage(await onSave({ voucherThresholdPaise: paise, hijriAdjustDays: adjust }));
          }}
        >
          <label htmlFor="set-threshold">{s('threshold')}</label>
          <input
            id="set-threshold"
            inputMode="decimal"
            className="field-input"
            value={rupees}
            onChange={(e) => setRupees(e.target.value)}
          />
          <label htmlFor="set-hijri">{s('hijri')}</label>
          <select
            id="set-hijri"
            className="field-input"
            value={adjust}
            onChange={(e) => setAdjust(Number(e.target.value) as -1 | 0 | 1)}
          >
            <option value={-1}>{s('earlier')}</option>
            <option value={0}>{s('none')}</option>
            <option value={1}>{s('later')}</option>
          </select>
          <button type="submit" className="btn btn-primary">
            {s('save')}
          </button>
          {message && <p role="status">{message}</p>}
        </form>
      ) : (
        <p className="hint">{s('onlyPresident')}</p>
      )}
    </section>
  );
}

export { DEFAULT_SETTINGS };

/** One voucher in full: who approved, a form to change it, and the money-returned button. */
export function VoucherDetailPanel({
  detail,
  canRevise,
  canReturn,
  onRevise,
  onReturned,
  onClose,
}: {
  detail: VoucherDetail;
  canRevise: boolean;
  canReturn: boolean;
  onRevise: (changes: Record<string, unknown>) => Promise<string>;
  onReturned: () => Promise<string>;
  onClose: () => void;
}) {
  const v: VoucherView = detail.voucher;
  const [rupees, setRupees] = useState(String(v.amountPaise / 100));
  const [purpose, setPurpose] = useState(v.purpose);
  const [welfare, setWelfare] = useState(v.isWelfare);
  const [payee, setPayee] = useState(v.beneficiaryName ?? '');
  const [message, setMessage] = useState('');
  return (
    <section className="card">
      <h2>
        Voucher {formatInrPaise(v.amountPaise)} · {v.purpose}
      </h2>
      <p>
        Approved by {detail.approvedCount} of {v.requiredApprovals} needed.
      </p>
      <ul className="queue-list">
        {detail.approvals.map((a) => (
          <li key={a.approverUserId} className="queue-item">
            {a.decision}
            {a.reason ? ` — ${a.reason}` : ''}
          </li>
        ))}
      </ul>
      {canRevise && (
        <form
          className="field-group"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = buildVoucherChanges(v, { rupees, purpose, isWelfare: welfare, beneficiaryName: payee });
            if (!r.ok) {
              setMessage(CHANGE_ERRORS[r.code]);
              return;
            }
            setMessage(await onRevise(r.changes));
          }}
        >
          <p className="hint">Changing a voucher cancels earlier approvals.</p>
          <label htmlFor="rev-amount">Amount (INR)</label>
          <input
            id="rev-amount"
            inputMode="decimal"
            className="field-input"
            value={rupees}
            onChange={(e) => setRupees(e.target.value)}
          />
          <label>
            <input type="checkbox" checked={welfare} onChange={(e) => setWelfare(e.target.checked)} /> Welfare
          </label>
          {welfare ? (
            <select
              className="field-input"
              aria-label="Purpose"
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
            >
              <option value="">Choose…</option>
              {WELFARE_PURPOSES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          ) : (
            <input
              className="field-input"
              aria-label="Purpose"
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
            />
          )}
          <label htmlFor="rev-payee">Payee</label>
          <input id="rev-payee" className="field-input" value={payee} onChange={(e) => setPayee(e.target.value)} />
          <button type="submit" className="btn btn-primary">
            Save changes
          </button>
        </form>
      )}
      {canReturn && (
        <button type="button" className="btn btn-primary" onClick={async () => setMessage(await onReturned())}>
          Money was returned
        </button>
      )}
      {message && <p role="status">{message}</p>}
      <button type="button" className="btn" onClick={onClose}>
        Close
      </button>
    </section>
  );
}

export { decisionMessage };
