import { formatInrPaise, getDirection, type Locale, t } from '@hmsjd/i18n';
import { useEffect, useState } from 'react';
import { decryptWithPin, type EncryptedEnvelope, encryptWithPin } from './offline/pinCrypto.ts';
import { parseRupeesToPaise } from './offline/rupeesToPaise.ts';
import { OfflineQueue, type QueueItem } from './offline/syncQueue.ts';

const STORAGE_KEY = 'hmsjd_staff_offline_queue_v1';
const DEMO_ACCOUNT_UID = 'local-staff-user';
const DEMO_INSTITUTION_ID = '11111111-1111-4111-8111-111111111111';

export function App() {
  const [locale, setLocale] = useState<Locale>('en');
  const [pin, setPin] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [pinError, setPinError] = useState('');
  const [queue, setQueue] = useState<OfflineQueue>(() => new OfflineQueue());
  const [items, setItems] = useState<QueueItem[]>([]);

  // Household form state
  const [lane, setLane] = useState('');
  const [headName, setHeadName] = useState('');
  const [houseOrLandmark, setHouseOrLandmark] = useState('');

  // Chanda form state
  const [fundCode, setFundCode] = useState('general');
  const [rupeesInput, setRupeesInput] = useState('');

  const direction = getDirection(locale);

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
        businessDate: new Date().toISOString().slice(0, 10),
      },
    });
    await persistQueue(queue, pin);
    setRupeesInput('');
  }

  const unsent = queue.getUnsentSummary(DEMO_ACCOUNT_UID, DEMO_INSTITUTION_ID);

  return (
    <main className="app-shell" dir={direction}>
      <header className="app-header">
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
          <section className="card">
            <h2>Sync queue</h2>
            <p>Unsent items: {unsent.count}</p>
            <ul className="queue-list">
              {items.map((item) => (
                <li key={item.id} className="queue-item">
                  <span>
                    {item.kind === 'chanda_record'
                      ? `Chanda ${formatInrPaise(Number(item.payload.amountPaise))}`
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
              <input id="lane-input" className="field-input" value={lane} onChange={(e) => setLane(e.target.value)} />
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
          </section>
        </>
      )}
    </main>
  );
}
