import { formatInrPaise, getDirection, type Locale, t } from '@hmsjd/i18n';
import { useEffect, useState } from 'react';
import { A4ReportPrintView, type PrintableFundRow } from './components/A4ReportPrintView.tsx';
import { buildCashCountPayload, type CashSourceKind, DENOMINATIONS_PAISE, totalPaise } from './offline/cashCount.ts';
import { API_BASE_URL, getIdToken } from './config.ts';
import { createApiSender } from './offline/apiSender.ts';
import { decryptWithPin, type EncryptedEnvelope, encryptWithPin } from './offline/pinCrypto.ts';
import { buildShareableReceiptText } from './offline/receiptAndHijri.ts';
import { parseRupeesToPaise } from './offline/rupeesToPaise.ts';
import { OfflineQueue, type QueueItem } from './offline/syncQueue.ts';

const STORAGE_KEY = 'hmsjd_staff_offline_queue_v1';
const DEMO_ACCOUNT_UID = 'local-staff-user';
const DEMO_INSTITUTION_ID = '11111111-1111-4111-8111-111111111111';

type ActiveTab = 'chanda' | 'cash' | 'vouchers' | 'report';

const CASH_ERRORS = {
  WITNESSES_REQUIRED: 'Enter the recorder and both witnesses.',
  WITNESSES_NOT_DISTINCT: 'Recorder and the two witnesses must be three different people.',
  INVALID_COUNT: 'Counts must be whole numbers, zero or more.',
  NO_CASH: 'Enter at least one note or coin count.',
} as const;

export function App() {
  const [locale, setLocale] = useState<Locale>('en');
  const [activeTab, setActiveTab] = useState<ActiveTab>('chanda');
  const [pin, setPin] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [pinError, setPinError] = useState('');
  const [queue, setQueue] = useState<OfflineQueue>(() => new OfflineQueue());
  const [items, setItems] = useState<QueueItem[]>([]);
  const [receiptPreview, setReceiptPreview] = useState('');

  // Household form state
  const [lane, setLane] = useState('');
  const [headName, setHeadName] = useState('');
  const [houseOrLandmark, setHouseOrLandmark] = useState('');

  // Chanda form state
  const [fundCode, setFundCode] = useState('general');
  const [rupeesInput, setRupeesInput] = useState('');

  // Voucher form state (P2-4)
  const [voucherPurpose, setVoucherPurpose] = useState('');
  const [voucherRupees, setVoucherRupees] = useState('');
  const [voucherPaid, setVoucherPaid] = useState(false);

  // Cash count form state (P2-1)
  const [cashSource, setCashSource] = useState<CashSourceKind>('jummah');
  const [cashFund, setCashFund] = useState('general');
  const [cashCounts, setCashCounts] = useState<Record<number, number>>({});
  const [recorderName, setRecorderName] = useState('');
  const [witness1Name, setWitness1Name] = useState('');
  const [witness2Name, setWitness2Name] = useState('');
  const [cashError, setCashError] = useState('');

  const [syncMessage, setSyncMessage] = useState('');

  const direction = getDirection(locale);
  const todayIso = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = direction;
    if (navigator.storage?.persist) {
      navigator.storage.persist().catch(() => undefined);
    }
  }, [locale, direction]);

  async function persistQueue(nextQueue: OfflineQueue, activePin: string) {
    const allItems = nextQueue.listForAccount(DEMO_ACCOUNT_UID, DEMO_INSTITUTION_ID);
    const envelope = await encryptWithPin(activePin, allItems);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(envelope));
    setItems(allItems);
  }

  async function handleUnlock(event: React.FormEvent) {
    event.preventDefault();
    setPinError('');
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const envelope = JSON.parse(raw) as EncryptedEnvelope;
        const restored = await decryptWithPin<QueueItem[]>(pin, envelope);
        const restoredQueue = new OfflineQueue(restored);
        setQueue(restoredQueue);
        setItems(restoredQueue.listForAccount(DEMO_ACCOUNT_UID, DEMO_INSTITUTION_ID));
      } else {
        await persistQueue(queue, pin);
      }
      setUnlocked(true);
    } catch {
      setPinError('Invalid PIN or minimum 4 characters required');
    }
  }

  async function handleAddHousehold(event: React.FormEvent) {
    event.preventDefault();
    if (!headName.trim() || !lane.trim() || !houseOrLandmark.trim()) return;
    queue.enqueue({
      accountUid: DEMO_ACCOUNT_UID,
      institutionId: DEMO_INSTITUTION_ID,
      kind: 'household_create',
      payload: {
        headName: headName.trim(),
        lane: lane.trim(),
        houseOrLandmark: houseOrLandmark.trim(),
      },
    });
    await persistQueue(queue, pin);
    setHeadName('');
    setHouseOrLandmark('');
  }

  async function handleRecordChanda(event: React.FormEvent) {
    event.preventDefault();
    const paise = parseRupeesToPaise(rupeesInput);
    if (!paise) return;
    queue.enqueue({
      accountUid: DEMO_ACCOUNT_UID,
      institutionId: DEMO_INSTITUTION_ID,
      kind: 'chanda_record',
      payload: {
        fundCode,
        entryKind: 'chanda',
        amountPaise: paise,
        businessDate: todayIso,
      },
    });
    await persistQueue(queue, pin);
    setReceiptPreview(
      buildShareableReceiptText({
        mosqueName: 'Masjid Noor (Demo)',
        householdHead: headName.trim() || 'Household',
        amountPaise: paise,
        fundCode,
        businessDate: todayIso,
        receiptNumber: null,
        locale,
      }),
    );
    setRupeesInput('');
  }

  async function handleSaveCashCount(event: React.FormEvent) {
    event.preventDefault();
    const result = buildCashCountPayload({
      fundCode: cashFund,
      sourceKind: cashSource,
      recorderName,
      witness1Name,
      witness2Name,
      businessDate: todayIso,
      counts: cashCounts,
    });
    if (!result.ok) {
      setCashError(CASH_ERRORS[result.code]);
      return;
    }
    setCashError('');
    queue.enqueue({
      accountUid: DEMO_ACCOUNT_UID,
      institutionId: DEMO_INSTITUTION_ID,
      kind: 'cash_count',
      payload: result.payload,
    });
    await persistQueue(queue, pin);
    setCashCounts({});
    setRecorderName('');
    setWitness1Name('');
    setWitness2Name('');
  }

  async function handleSyncNow() {
    if (!(await getIdToken())) {
      setSyncMessage('Not signed in yet: items stay saved on this phone and will send once sign-in is set up.');
      return;
    }
    const result = await queue.syncPending(
      DEMO_ACCOUNT_UID,
      DEMO_INSTITUTION_ID,
      createApiSender({ baseUrl: API_BASE_URL, getToken: getIdToken }),
    );
    await persistQueue(queue, pin);
    const left = result.filter((i) => i.status !== 'synced').length;
    setSyncMessage(left === 0 ? 'All items sent.' : `${left} item(s) not sent yet. They are kept safely.`);
  }

  const unsent = queue.getUnsentSummary(DEMO_ACCOUNT_UID, DEMO_INSTITUTION_ID);
  const sampleReportRows: PrintableFundRow[] = [
    {
      fundCode: 'general',
      openingPaise: 1_000_000,
      totalInPaise: 500_000,
      totalOutPaise: 200_000,
      closingPaise: 1_300_000,
    },
    {
      fundCode: 'zakat',
      openingPaise: 2_500_000,
      totalInPaise: 1_000_000,
      totalOutPaise: 600_000,
      closingPaise: 2_900_000,
    },
  ];

  return (
    <main className="app-shell" dir={direction}>
      <header className="app-header no-print">
        <h1>{t(locale, 'app.staffTitle')}</h1>
        <button type="button" className="btn" onClick={() => setLocale((prev) => (prev === 'en' ? 'ur' : 'en'))}>
          {locale === 'en' ? t('ur', 'lang.urdu') : t('en', 'lang.english')}
        </button>
      </header>

      {!unlocked ? (
        <section className="card">
          <h2>Offline PIN</h2>
          <form onSubmit={handleUnlock} className="field-group">
            <label htmlFor="pin-input">App PIN (4+ digits)</label>
            <input
              id="pin-input"
              type="password"
              inputMode="numeric"
              className="field-input"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
            {pinError && <p role="alert">{pinError}</p>}
            <button type="submit" className="btn btn-primary">
              Unlock
            </button>
          </form>
        </section>
      ) : (
        <>
          <nav className="tab-bar no-print" aria-label="Staff sections">
            <button
              type="button"
              className={activeTab === 'chanda' ? 'btn btn-primary' : 'btn'}
              onClick={() => setActiveTab('chanda')}
            >
              {locale === 'ur' ? 'گھرانے اور چندہ' : 'Households & Chanda'}
            </button>
            <button
              type="button"
              className={activeTab === 'cash' ? 'btn btn-primary' : 'btn'}
              onClick={() => setActiveTab('cash')}
            >
              {locale === 'ur' ? 'نقد گنتی' : 'Cash count'}
            </button>
            <button
              type="button"
              className={activeTab === 'vouchers' ? 'btn btn-primary' : 'btn'}
              onClick={() => setActiveTab('vouchers')}
            >
              {locale === 'ur' ? 'واؤچرز' : 'Vouchers'}
            </button>
            <button
              type="button"
              className={activeTab === 'report' ? 'btn btn-primary' : 'btn'}
              onClick={() => setActiveTab('report')}
            >
              {locale === 'ur' ? 'A4 رپورٹ' : 'A4 Report'}
            </button>
          </nav>

          {activeTab === 'chanda' && (
            <>
              <section className="card">
                <h2>Sync queue</h2>
                <p>Unsent items: {unsent.count}</p>
                <button type="button" className="btn" onClick={handleSyncNow} disabled={unsent.count === 0}>
                  Send now
                </button>
                {syncMessage && <p role="status">{syncMessage}</p>}
                <ul className="queue-list">
                  {items.map((item) => (
                    <li key={item.id} className="queue-item">
                      <span>
                        {item.kind === 'chanda_record'
                          ? `Chanda ${formatInrPaise(Number(item.payload.amountPaise))}`
                          : item.kind === 'cash_count'
                            ? `Cash count (${String(item.payload.sourceKind)})`
                            : `Household: ${String(item.payload.headName)}`}
                      </span>
                      <span className="status-pill">
                        {item.status === 'waiting'
                          ? t(locale, 'sync.waiting')
                          : item.status === 'synced'
                            ? t(locale, 'sync.synced')
                            : t(locale, 'sync.needsAttention')}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="card">
                <h2>Add household</h2>
                <form onSubmit={handleAddHousehold} className="field-group">
                  <label htmlFor="lane-input">Lane</label>
                  <input
                    id="lane-input"
                    className="field-input"
                    value={lane}
                    onChange={(e) => setLane(e.target.value)}
                  />
                  <label htmlFor="head-input">Head of family</label>
                  <input
                    id="head-input"
                    className="field-input"
                    value={headName}
                    onChange={(e) => setHeadName(e.target.value)}
                  />
                  <label htmlFor="house-input">House or landmark</label>
                  <input
                    id="house-input"
                    className="field-input"
                    value={houseOrLandmark}
                    onChange={(e) => setHouseOrLandmark(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary">
                    Save offline
                  </button>
                </form>
              </section>

              <section className="card">
                <h2>Record chanda</h2>
                <form onSubmit={handleRecordChanda} className="field-group">
                  <label htmlFor="fund-select">Fund</label>
                  <select
                    id="fund-select"
                    className="field-input"
                    value={fundCode}
                    onChange={(e) => setFundCode(e.target.value)}
                  >
                    <option value="general">General</option>
                    <option value="zakat">Zakat</option>
                    <option value="sadaqat">Sadaqat</option>
                    <option value="fitr">Fitr</option>
                    <option value="imdad">Imdad</option>
                  </select>
                  <label htmlFor="amount-input">Amount (INR)</label>
                  <input
                    id="amount-input"
                    inputMode="decimal"
                    className="field-input"
                    value={rupeesInput}
                    onChange={(e) => setRupeesInput(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary">
                    Save chanda offline
                  </button>
                </form>
                {receiptPreview && <pre className="receipt-preview">{receiptPreview}</pre>}
              </section>
            </>
          )}

          {activeTab === 'cash' && (
            <section className="card">
              <h2>{locale === 'ur' ? 'نقد گنتی' : 'Cash count'}</h2>
              <form onSubmit={handleSaveCashCount} className="field-group">
                <label htmlFor="cash-source">Source</label>
                <select
                  id="cash-source"
                  className="field-input"
                  value={cashSource}
                  onChange={(e) => setCashSource(e.target.value as CashSourceKind)}
                >
                  <option value="jummah">Jummah</option>
                  <option value="golak">Golak</option>
                </select>
                <label htmlFor="cash-fund">Fund</label>
                <select
                  id="cash-fund"
                  className="field-input"
                  value={cashFund}
                  onChange={(e) => setCashFund(e.target.value)}
                >
                  <option value="general">General</option>
                  <option value="zakat">Zakat</option>
                  <option value="sadaqat">Sadaqat</option>
                  <option value="fitr">Fitr</option>
                  <option value="imdad">Imdad</option>
                </select>
                {DENOMINATIONS_PAISE.map((denom) => (
                  <div key={denom} className="denomination-row">
                    <label htmlFor={`denom-${denom}`}>{formatInrPaise(denom)} ×</label>
                    <input
                      id={`denom-${denom}`}
                      inputMode="numeric"
                      className="field-input"
                      value={cashCounts[denom] ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value.trim();
                        setCashCounts((prev) => ({ ...prev, [denom]: raw === '' ? 0 : Number(raw) }));
                      }}
                    />
                  </div>
                ))}
                <p>
                  <strong>Total: {formatInrPaise(totalPaise(cashCounts))}</strong>
                </p>
                <label htmlFor="cash-recorder">Recorder</label>
                <input
                  id="cash-recorder"
                  className="field-input"
                  value={recorderName}
                  onChange={(e) => setRecorderName(e.target.value)}
                />
                <label htmlFor="cash-w1">Witness 1</label>
                <input
                  id="cash-w1"
                  className="field-input"
                  value={witness1Name}
                  onChange={(e) => setWitness1Name(e.target.value)}
                />
                <label htmlFor="cash-w2">Witness 2</label>
                <input
                  id="cash-w2"
                  className="field-input"
                  value={witness2Name}
                  onChange={(e) => setWitness2Name(e.target.value)}
                />
                {cashError && <p role="alert">{cashError}</p>}
                <button type="submit" className="btn btn-primary">
                  Save cash count offline
                </button>
              </form>
            </section>
          )}

          {activeTab === 'vouchers' && (
            <section className="card">
              <h2>New voucher (P2-4)</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                }}
                className="field-group"
              >
                <label htmlFor="voucher-purpose">Purpose</label>
                <input
                  id="voucher-purpose"
                  className="field-input"
                  value={voucherPurpose}
                  onChange={(e) => setVoucherPurpose(e.target.value)}
                />
                <label htmlFor="voucher-amount">Amount (INR)</label>
                <input
                  id="voucher-amount"
                  inputMode="decimal"
                  className="field-input"
                  value={voucherRupees}
                  onChange={(e) => setVoucherRupees(e.target.value)}
                />
                <label>
                  <input type="checkbox" checked={voucherPaid} onChange={(e) => setVoucherPaid(e.target.checked)} />{' '}
                  Already paid
                </label>
                <button type="submit" className="btn btn-primary">
                  Save voucher draft
                </button>
              </form>
            </section>
          )}

          {activeTab === 'report' && (
            <A4ReportPrintView
              locale={locale}
              mosqueName={locale === 'ur' ? 'مسجد نور (ڈیمو)' : 'Masjid Noor (Demo)'}
              yearMonth={todayIso.slice(0, 7)}
              revision={1}
              generatedDate={todayIso}
              rows={sampleReportRows}
            />
          )}
        </>
      )}
    </main>
  );
}
