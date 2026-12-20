import { formatInrPaise } from '@hmsjd/i18n';
import { useState } from 'react';
import {
  type CorrectionView,
  canApproveCorrections,
  canProposeOpening,
  canProposeReversal,
  correctionMessage,
  decideCorrection,
  entryKindLabel,
  type FundView,
  fundLabel,
  type LedgerRow,
  listCorrections,
  listFunds,
  listLedger,
  proposeOpeningBalance,
  reversalNeedsPresident,
  reverseEntry,
} from '../offline/funds.ts';
import type { Session } from '../offline/session.ts';

/** Fund balances, the ledger, and corrections that wait for the president (SSOT F-4, F-10). */
export function FundsPanel({
  session,
  baseUrl,
  today,
  locale = 'en',
}: {
  session: Session | null;
  baseUrl: string;
  today: string;
  locale?: 'en' | 'ur';
}) {
  const [funds, setFunds] = useState<FundView[]>([]);
  const [entries, setEntries] = useState<LedgerRow[]>([]);
  const [pending, setPending] = useState<CorrectionView[]>([]);
  const [message, setMessage] = useState('');
  const [openingFor, setOpeningFor] = useState('');
  const [openingRupees, setOpeningRupees] = useState('');
  const [reverseFor, setReverseFor] = useState('');
  const [reverseReason, setReverseReason] = useState('');
  const [decisionReason, setDecisionReason] = useState('');

  const code = (fundId: string) => fundLabel(funds.find((f) => f.id === fundId)?.code ?? '', 'Fund');

  async function refresh() {
    if (!session) {
      setMessage('Sign in to see funds from the server.');
      return;
    }
    const [f, l, c] = await Promise.all([
      listFunds(baseUrl, session),
      listLedger(baseUrl, session),
      listCorrections(baseUrl, session, 'pending'),
    ]);
    if (!f.ok) return setMessage(correctionMessage(f.reason));
    if (!l.ok) return setMessage(correctionMessage(l.reason));
    if (!c.ok) return setMessage(correctionMessage(c.reason));
    setFunds(f.funds);
    setEntries([...l.entries].reverse());
    setPending(c.corrections);
    setMessage('');
  }

  async function submitOpening(e: React.FormEvent, fundCode: string) {
    e.preventDefault();
    if (!session) return;
    const r = await proposeOpeningBalance(baseUrl, session, fundCode, openingRupees);
    if (!r.ok) return setMessage(correctionMessage(r.reason));
    setOpeningFor('');
    setOpeningRupees('');
    setMessage('Sent to the president or a vice president. The balance counts after approval.');
    await refresh();
  }

  async function submitReverse(e: React.FormEvent, entry: LedgerRow) {
    e.preventDefault();
    if (!session) return;
    const r = await reverseEntry(baseUrl, session, entry.id, reverseReason, today);
    if (!r.ok) return setMessage(correctionMessage(r.reason));
    setReverseFor('');
    setReverseReason('');
    setMessage(
      r.outcome === 'done' ? 'Reversed.' : 'Sent to the president or a vice president. Nothing changes until approved.',
    );
    await refresh();
  }

  async function decide(id: string, decision: 'approved' | 'rejected') {
    if (!session) return;
    const r = await decideCorrection(baseUrl, session, id, decision, decisionReason);
    if (!r.ok) return setMessage(correctionMessage(r.reason));
    setDecisionReason('');
    setMessage(decision === 'approved' ? 'Approved and applied.' : 'Rejected. Nothing changed.');
    await refresh();
  }

  return (
    <>
      <section className="card">
        <h2>Funds</h2>
        <button type="button" className="btn" onClick={refresh}>
          Refresh from server
        </button>
        {message && <p role="status">{message}</p>}
        <ul className="queue-list">
          {funds.map((f) => (
            <li key={f.id} className="queue-item">
              <span>
                {fundLabel(f.code)}
                {f.restricted ? ' (restricted)' : ''}: <strong>{formatInrPaise(f.balancePaise)}</strong>
                {f.openingBalanceSetAt === null ? ' · opening balance not set' : ''}
              </span>
              {canProposeOpening(f, pending, session?.role) &&
                (openingFor === f.code ? (
                  <form className="field-group" onSubmit={(e) => submitOpening(e, f.code)}>
                    <label htmlFor={`open-${f.code}`}>Opening balance (INR)</label>
                    <input
                      id={`open-${f.code}`}
                      inputMode="decimal"
                      className="field-input"
                      value={openingRupees}
                      onChange={(e) => setOpeningRupees(e.target.value)}
                    />
                    <button type="submit" className="btn btn-primary">
                      Send for approval
                    </button>
                  </form>
                ) : (
                  <button type="button" className="btn" onClick={() => setOpeningFor(f.code)}>
                    Set opening balance
                  </button>
                ))}
            </li>
          ))}
        </ul>
      </section>

      {pending.length > 0 && (
        <section className="card">
          <h2>Waiting for the president or a vice president</h2>
          <ul className="queue-list">
            {pending.map((c) => (
              <li key={c.id} className="queue-item">
                <span>
                  {c.kind === 'opening_balance'
                    ? `Opening balance ${formatInrPaise(c.amountPaise ?? 0)} for ${code(c.fundId ?? '')}`
                    : `Reverse an entry in ${code(c.fundId ?? '')}: ${c.reason ?? ''}`}
                </span>
                {canApproveCorrections(session?.role) && (
                  <span className="row-actions row-actions-stack">
                    <label htmlFor={`reason-${c.id}`}>Reason (optional)</label>
                    <input
                      id={`reason-${c.id}`}
                      className="field-input"
                      value={decisionReason}
                      onChange={(e) => setDecisionReason(e.target.value)}
                    />
                    <span className="button-pair">
                      <button type="button" className="btn btn-primary" onClick={() => decide(c.id, 'approved')}>
                        Approve
                      </button>
                      <button type="button" className="btn" onClick={() => decide(c.id, 'rejected')}>
                        Reject
                      </button>
                    </span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <h2>Ledger</h2>
        <ul className="queue-list">
          {entries.map((en) => (
            <li key={en.id} className="queue-item">
              <span>
                {en.businessDate} · {code(en.fundId)} · {entryKindLabel(en.entryKind, locale)} ·{' '}
                {formatInrPaise(en.amountPaise)}
                {en.receiptNumber ? ` · ${en.receiptNumber}` : ''}
                {en.reason ? ` · ${en.reason}` : ''}
              </span>
              {canProposeReversal(en, entries, session?.role) &&
                (reverseFor === en.id ? (
                  <form className="field-group" onSubmit={(e) => submitReverse(e, en)}>
                    {reversalNeedsPresident(en.entryKind) && (
                      <p className="hint">The president or a vice president must approve this.</p>
                    )}
                    <label htmlFor={`rev-${en.id}`}>Reason</label>
                    <input
                      id={`rev-${en.id}`}
                      className="field-input"
                      value={reverseReason}
                      onChange={(e) => setReverseReason(e.target.value)}
                    />
                    <button type="submit" className="btn btn-primary">
                      Reverse
                    </button>
                  </form>
                ) : (
                  <button type="button" className="btn" onClick={() => setReverseFor(en.id)}>
                    Reverse
                  </button>
                ))}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
