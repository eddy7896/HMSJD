import { formatInrPaise, getDirection, type Locale, t } from '@hmsjd/i18n';
import { hasRight } from '@hmsjd/permissions';
import { useEffect, useMemo, useState } from 'react';
import {
  AppHero,
  BottomNav,
  type Group,
  Section,
  Segmented,
  ServiceTile,
  StatusChip,
} from './components/AppChrome.tsx';
import { ActionCards, AmountField, HouseholdPicker, Toast } from './components/CollectParts.tsx';
import { FundsPanel } from './components/FundsPanel.tsx';
import { MembersPanel } from './components/MembersPanel.tsx';
import { Icon } from './components/Icon.tsx';
import { RECAPTCHA_CONTAINER_ID, SignIn } from './components/SignIn.tsx';
import { CashCountHistory, SettingsCard, SignaturePad, VoucherDetailPanel } from './components/PhaseTwoPanels.tsx';
import { RegisterMasjid } from './components/RegisterMasjid.tsx';
import { canManageMembers } from './offline/members.ts';
import { VerificationCard } from './components/VerificationCard.tsx';
import { ReportPanel } from './components/ReportPanel.tsx';
import { toneForStatus } from './components/tone.ts';
import { API_BASE_URL, APP_URL, FIREBASE_CONFIG, PUBLIC_WEB_BASE_URL } from './config.ts';
import { createApiSender } from './offline/apiSender.ts';
import {
  buildCashCountPayload,
  type CashCountView,
  type CashSourceKind,
  DENOMINATIONS_PAISE,
  listCashCounts,
  totalPaise,
  type WitnessSignatures,
} from './offline/cashCount.ts';
import { createFirebasePhoneAuth } from './offline/firebaseAuth.ts';
import { fundLabel } from './offline/funds.ts';
import { buildActionCards, fetchTodo, type Todo, whatCanApprove } from './offline/todo.ts';
import {
  chandaHouseholdFields,
  fetchHouseholds,
  type HouseholdOption,
  loadHouseholdCache,
  saveHouseholdCache,
} from './offline/households.ts';
import { createIndexedDbVault, validatePhoto } from './offline/photoVault.ts';
import { decryptWithPin, type EncryptedEnvelope, encryptWithPin } from './offline/pinCrypto.ts';
import { buildShareableReceiptText, formatDateWithHijri } from './offline/receiptAndHijri.ts';
import { parseRupeesToPaise } from './offline/rupeesToPaise.ts';
import {
  canShowWork,
  claimInvites,
  createDevSession,
  endSession,
  listMyMemberships,
  type Session,
  sessionIsStale,
} from './offline/session.ts';
import {
  canChangeSettings,
  DEFAULT_SETTINGS,
  fetchSettings,
  type MosqueSettings,
  saveSettings,
} from './offline/settings.ts';
import type { SignInError } from './offline/signInText.ts';
import { OfflineQueue, type QueueItem } from './offline/syncQueue.ts';
import {
  buildTransferPayload,
  createTransfer,
  DESTINATION_FUNDS,
  decideTransfer,
  FUND_OPTIONS,
  listTransfers,
  SOURCE_FUNDS,
  type TransferView,
  transferMessage,
  transferStatusLabel,
} from './offline/transfer.ts';
import {
  buildVoucherPayload,
  canDecideVouchers,
  canRecordMoneyReturned,
  canReviseVoucher,
  decideVoucher,
  decisionMessage,
  fetchBillPhoto,
  getVoucherDetail,
  listVouchers,
  recordMoneyReturned,
  reviseVoucher,
  statusLabel,
  type VoucherDetail,
  type VoucherView,
  WELFARE_PURPOSES,
} from './offline/voucher.ts';

const STORAGE_KEY = 'hmsjd_staff_offline_queue_v1';
const DEMO_ACCOUNT_UID = 'local-staff-user';
const DEMO_INSTITUTION_ID = '11111111-1111-4111-8111-111111111111';

type ActiveTab = 'home' | 'chanda' | 'cash' | 'vouchers' | 'transfers' | 'funds' | 'report' | 'members';

/** Which bottom item a view belongs to, and the views inside each item. */
const GROUP_OF: Record<ActiveTab, Group> = {
  home: 'home',
  chanda: 'collect',
  cash: 'collect',
  vouchers: 'spend',
  transfers: 'spend',
  funds: 'funds',
  report: 'funds',
  members: 'funds',
};
const VIEWS: Record<Group, ActiveTab[]> = {
  home: ['home'],
  collect: ['chanda', 'cash'],
  spend: ['vouchers', 'transfers'],
  funds: ['funds', 'report'],
};

/** Members sits beside Balances and the A4 report for the president only. */
function viewsFor(group: Group, role: string | undefined): ActiveTab[] {
  return group === 'funds' && canManageMembers(role) ? [...VIEWS.funds, 'members'] : VIEWS[group];
}

const CASH_ERRORS = {
  WITNESSES_REQUIRED: 'Enter the recorder and both witnesses.',
  WITNESSES_NOT_DISTINCT: 'Recorder and the two witnesses must be three different people.',
  INVALID_COUNT: 'Counts must be whole numbers, zero or more.',
  NO_CASH: 'Enter at least one note or coin count.',
} as const;

const SESSION_KEY = 'hmsjd_staff_session_v1';

function loadSession(): Session | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

const PHOTO_ERRORS = {
  UNSUPPORTED_MEDIA_TYPE: 'Choose a JPEG, PNG or WebP photo.',
  FILE_TOO_LARGE: 'The photo is too large (5 MB at most). Take it again at lower quality.',
} as const;

const VOUCHER_ERRORS = {
  INVALID_MONEY: 'Enter the amount in rupees, for example 1200 or 1200.50.',
  PURPOSE_REQUIRED: 'Enter what the money is for.',
  BILL_PHOTO_REQUIRED: 'Take a photo of the bill, or enter its number.',
  INVALID_WELFARE_PURPOSE: 'Welfare vouchers must use one of the listed purposes.',
} as const;

function viewLabel(id: ActiveTab, locale: Locale): string {
  const names: Record<ActiveTab, [string, string]> = {
    home: ['Home', 'ہوم'],
    chanda: ['Chanda', 'چندہ'],
    cash: ['Cash count', 'نقد گنتی'],
    vouchers: ['Vouchers', 'واؤچرز'],
    transfers: ['Transfers', 'منتقلی'],
    funds: ['Balances', 'بیلنس'],
    report: ['A4 report', 'A4 رپورٹ'],
    members: ['Members', 'اراکین'],
  };
  return names[id][locale === 'ur' ? 1 : 0];
}

export function App() {
  const [session, setSession] = useState<Session | null>(loadSession);
  const [devPhone, setDevPhone] = useState('');
  const [signInMessage, setSignInMessage] = useState('');
  // Real phone-code sign-in exists only when the Firebase settings are present; otherwise development builds
  // keep the dev sign-in form (the demo relies on it).
  const phoneAuth = useMemo(
    () => (FIREBASE_CONFIG ? createFirebasePhoneAuth(FIREBASE_CONFIG, RECAPTCHA_CONTAINER_ID) : null),
    [],
  );
  // Without a sign-in the app stays in offline demo mode with the sample account.
  // With real sign-in there is no sample account: without a session or masjid the work tabs never show (rule 6).
  const accountUid = phoneAuth ? (session?.uid ?? '') : (session?.uid ?? DEMO_ACCOUNT_UID);
  const institutionId = phoneAuth ? (session?.institutionId ?? '') : (session?.institutionId ?? DEMO_INSTITUTION_ID);
  const showWork = canShowWork(Boolean(phoneAuth), session);

  const [locale, setLocale] = useState<Locale>('en');
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [pin, setPin] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [pinError, setPinError] = useState('');
  const [queue, setQueue] = useState<OfflineQueue>(() => new OfflineQueue());
  const [items, setItems] = useState<QueueItem[]>([]);
  const [receiptPreview, setReceiptPreview] = useState('');
  const [settings, setSettings] = useState<MosqueSettings>(DEFAULT_SETTINGS);
  const [cashHistory, setCashHistory] = useState<CashCountView[]>([]);
  const [cashHistoryMsg, setCashHistoryMsg] = useState('');
  const [witnessSigs, setWitnessSigs] = useState<WitnessSignatures>({ witness1: null, witness2: null });
  const [padKey, setPadKey] = useState(0);
  const [voucherDetail, setVoucherDetail] = useState<VoucherDetail | null>(null);

  // Household form state
  const [lane, setLane] = useState('');
  const [headName, setHeadName] = useState('');
  const [houseOrLandmark, setHouseOrLandmark] = useState('');

  // Chanda form state
  const [households, setHouseholds] = useState<HouseholdOption[]>([]);
  const [chandaHouseholdId, setChandaHouseholdId] = useState('');
  const [fundCode, setFundCode] = useState('general');
  const [rupeesInput, setRupeesInput] = useState('');
  const [showNewHousehold, setShowNewHousehold] = useState(false);
  const [toast, setToast] = useState('');
  const [todo, setTodo] = useState<Todo | null>(null);

  // Voucher form state (P2-4)
  const [voucherPurpose, setVoucherPurpose] = useState('');
  const [voucherRupees, setVoucherRupees] = useState('');
  const [voucherPaid, setVoucherPaid] = useState(false);
  const [voucherFund, setVoucherFund] = useState('general');
  const [voucherWelfare, setVoucherWelfare] = useState(false);
  const [voucherBeneficiary, setVoucherBeneficiary] = useState('');
  const [voucherBillRef, setVoucherBillRef] = useState('');
  const [voucherError, setVoucherError] = useState('');
  const [vouchers, setVouchers] = useState<VoucherView[]>([]);
  const [voucherListMessage, setVoucherListMessage] = useState('');
  const [voucherPhotoId, setVoucherPhotoId] = useState('');
  const [voucherPhotoName, setVoucherPhotoName] = useState('');
  const [billImageUrl, setBillImageUrl] = useState('');
  const photoVault = useMemo(() => createIndexedDbVault(), []);

  // Fund transfer state (P2-5)
  const [transferFrom, setTransferFrom] = useState('general');
  const [transferTo, setTransferTo] = useState('property_income');
  const [transferRupees, setTransferRupees] = useState('');
  const [transferReason, setTransferReason] = useState('');
  const [transfers, setTransfers] = useState<TransferView[]>([]);
  const [transferMsg, setTransferMsg] = useState('');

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

  // biome-ignore lint/correctness/useExhaustiveDependencies: load once for a restored session
  useEffect(() => {
    if (session) {
      // A restored session's token may have expired while the page was closed: refresh it first.
      void withFreshToken(session).then((fresh) => {
        if (fresh !== session) keepSession(fresh);
        void loadSettings(fresh);
      });
    }
  }, []);

  // A stored app session whose Firebase user is gone (finished restoring, no user) is dropped: show sign-in.
  // Unknown (offline, SDK not loaded) keeps the session so offline work continues.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once for a restored session
  useEffect(() => {
    if (!phoneAuth || !session) return;
    void phoneAuth.currentUid().then((uid) => {
      if (sessionIsStale(session.uid, uid)) {
        sessionStorage.removeItem(SESSION_KEY);
        window.location.reload();
      }
    });
  }, []);

  // Firebase ID tokens last about an hour. Renew the stored token now, every 45 minutes, and when the phone comes
  // back online or the app is shown again, so calls that read session.token stay valid. The sync queue asks for a
  // fresh token for each send (see handleSyncNow), so queued items sent after a long offline spell still go through.
  // biome-ignore lint/correctness/useExhaustiveDependencies: depends on who is signed in, not on the token itself
  useEffect(() => {
    if (!phoneAuth || !session) return;
    const uid = session.uid;
    const renew = () => {
      void phoneAuth.getToken(uid).then((token) => {
        if (!token) return;
        setSession((prev) => {
          if (!prev || prev.uid !== uid || prev.token === token) return prev;
          const next = { ...prev, token };
          sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
          return next;
        });
      });
    };
    renew();
    const timer = setInterval(renew, 45 * 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') renew();
    };
    window.addEventListener('online', renew);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', renew);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [phoneAuth, session?.uid]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = direction;
    if (navigator.storage?.persist) {
      navigator.storage.persist().catch(() => undefined);
    }
  }, [locale, direction]);

  // The screen's list follows who is signed in and which masjid, not only the moments the queue is saved.
  useEffect(() => {
    setItems(queue.listForAccount(accountUid, institutionId));
  }, [queue, accountUid, institutionId]);

  async function persistQueue(nextQueue: OfflineQueue, activePin: string) {
    // Store everyone's items (rule 6): another person's waiting items are never overwritten. Only the screen and
    // the sync are limited to the signed-in person and mosque.
    const envelope = await encryptWithPin(activePin, nextQueue.listAll());
    localStorage.setItem(STORAGE_KEY, JSON.stringify(envelope));
    setItems(nextQueue.listForAccount(accountUid, institutionId));
  }

  function keepSession(next: Session) {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
    setSession(next);
  }

  async function withFreshToken(s: Session): Promise<Session> {
    const token = phoneAuth ? await phoneAuth.getToken(s.uid) : null;
    return token && token !== s.token ? { ...s, token } : s;
  }

  /** After the phone code is accepted: bind any pending invite, then load the memberships (ADR-0023). */
  async function handlePhoneSignedIn(fresh: Session): Promise<SignInError | undefined> {
    const claimed = await claimInvites(API_BASE_URL, fresh);
    if (!claimed.ok && claimed.reason !== 'NO_INVITE') {
      // Back to the number step with the error shown inside the card.
      await phoneAuth?.signOut();
      return 'NETWORK';
    }
    // No membership: the session is kept with no mosque, and the "no masjid yet" card shows below.
    const next: Session = claimed.ok
      ? {
          ...fresh,
          institutionId: claimed.institutionId,
          role: claimed.role,
          canApproveVouchers: claimed.canApproveVouchers,
          institutionName: claimed.institutionName,
          institutionStatus: claimed.institutionStatus,
        }
      : fresh;
    keepSession(next);
    if (next.institutionId) {
      void loadSettings(next);
      void loadHouseholds(next, pin);
    }
    return undefined;
  }

  // Signing out clears the Firebase user and the app session only. The offline queue and photos stay on the phone
  // (encrypted, kept per person and mosque), so waiting items send after the same person signs in again.
  async function handleSignOut() {
    const waiting = queue.getUnsentSummary(accountUid, institutionId).count;
    if (waiting > 0) {
      const ok = window.confirm(
        locale === 'ur'
          ? `${waiting} آئٹم بھیجنے کے منتظر ہیں۔ وہ اس فون پر محفوظ رہیں گے اور اسی شخص کے اگلے سائن اِن پر بھیجے جائیں گے۔ سائن آؤٹ کریں؟`
          : `${waiting} item(s) are waiting to send. They stay safely on this phone and will send the next time the same person signs in. Sign out?`,
      );
      if (!ok) return;
    }
    await endSession({
      signOut: async () => phoneAuth?.signOut(),
      removeSession: () => sessionStorage.removeItem(SESSION_KEY),
      reload: () => window.location.reload(),
    });
  }

  async function handleDevSignIn(event: React.FormEvent) {
    event.preventDefault();
    setSignInMessage('');
    const phone = devPhone.trim();
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
      setSignInMessage('Enter the phone number with country code, for example +91…');
      return;
    }
    const dev = createDevSession({ uid: `dev-${phone}`, phoneE164: phone, isDev: import.meta.env.DEV });
    const claimed = await claimInvites(API_BASE_URL, dev);
    if (!claimed.ok && claimed.reason === 'NO_INVITE') {
      // No masjid yet: the register card shows (ADR-0023).
      keepSession(dev);
      return;
    }
    if (!claimed.ok) {
      setSignInMessage(`Sign-in failed: ${claimed.reason}`);
      return;
    }
    const next = {
      ...dev,
      institutionId: claimed.institutionId,
      role: claimed.role,
      canApproveVouchers: claimed.canApproveVouchers,
      institutionName: claimed.institutionName,
      institutionStatus: claimed.institutionStatus,
    };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
    setSession(next);
    setSignInMessage(`Signed in as ${claimed.role}.`);
    void loadSettings(next);
    void loadHouseholds(next, pin);
  }

  /** After registering: read the memberships again so the new president enters the app. */
  async function handleRegistered(): Promise<boolean> {
    if (!session) return false;
    const mine = await listMyMemberships(API_BASE_URL, session);
    if (!mine.ok) return false;
    const next: Session = {
      ...session,
      institutionId: mine.institutionId,
      role: mine.role,
      canApproveVouchers: mine.canApproveVouchers,
      institutionName: mine.institutionName,
      institutionStatus: mine.institutionStatus,
    };
    keepSession(next);
    void loadSettings(next);
    void loadHouseholds(next, pin);
    return true;
  }

  async function loadSettings(s: Session) {
    const r = await fetchSettings(API_BASE_URL, s);
    if (r.ok) setSettings(r.settings);
  }

  async function loadHouseholds(s: Session, activePin: string) {
    if (s.institutionId) {
      const cached = await loadHouseholdCache(localStorage, activePin, s.institutionId);
      if (cached.length > 0) setHouseholds((current) => (current.length > 0 ? current : cached));
    }
    const r = await fetchHouseholds(API_BASE_URL, s);
    if (!r.ok) return;
    setHouseholds(r.households);
    if (s.institutionId) await saveHouseholdCache(localStorage, activePin, s.institutionId, r.households);
  }

  async function handleSaveSettings(next: MosqueSettings): Promise<string> {
    if (!session) return 'Sign in first.';
    const r = await saveSettings(API_BASE_URL, session, next);
    if (!r.ok) return decisionMessage(r.reason);
    setSettings(r.settings);
    return 'Saved.';
  }

  async function handleRefreshCashHistory() {
    if (!session) {
      setCashHistoryMsg('Sign in to see saved counts.');
      return;
    }
    const r = await listCashCounts(API_BASE_URL, session);
    if (!r.ok) {
      setCashHistoryMsg(decisionMessage(r.reason));
      return;
    }
    setCashHistory(r.cashCounts);
    setCashHistoryMsg('');
  }

  async function handleOpenVoucher(id: string) {
    if (!session) return;
    const r = await getVoucherDetail(API_BASE_URL, session, id);
    if (!r.ok) {
      setVoucherListMessage(decisionMessage(r.reason));
      return;
    }
    setVoucherDetail(r.detail);
  }

  async function handleReviseVoucher(changes: Record<string, unknown>): Promise<string> {
    if (!session || !voucherDetail) return 'Sign in first.';
    const r = await reviseVoucher(API_BASE_URL, session, voucherDetail.voucher.id, changes);
    if (!r.ok) return decisionMessage(r.reason);
    await handleOpenVoucher(voucherDetail.voucher.id);
    await handleRefreshVouchers();
    return 'Saved. Earlier approvals were cancelled.';
  }

  async function handleMoneyReturned(): Promise<string> {
    if (!session || !voucherDetail) return 'Sign in first.';
    const r = await recordMoneyReturned(API_BASE_URL, session, voucherDetail.voucher.id, todayIso);
    if (!r.ok) return decisionMessage(r.reason);
    await handleOpenVoucher(voucherDetail.voucher.id);
    await handleRefreshVouchers();
    return 'Recorded. The money is back in the fund.';
  }

  function showReceipt(item: QueueItem) {
    setReceiptPreview(
      buildShareableReceiptText({
        mosqueName: session?.institutionName || 'Masjid Noor (Demo)',
        householdHead: String(item.payload.localReceiptHeadName ?? 'Household'),
        amountPaise: Number(item.payload.amountPaise),
        fundCode: fundLabel(String(item.payload.fundCode)),
        businessDate: String(item.payload.businessDate),
        receiptNumber: item.receiptNumber ?? null,
        hijriAdjustDays: settings.hijriAdjustDays,
        locale,
      }),
    );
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
        setItems(restoredQueue.listForAccount(accountUid, institutionId));
      } else {
        await persistQueue(queue, pin);
      }
      setUnlocked(true);
      if (session) void loadHouseholds(session, pin);
    } catch {
      setPinError('Invalid PIN or minimum 4 characters required');
    }
  }

  useEffect(() => {
    if (!unlocked || activeTab !== 'home' || !session?.institutionId) return;
    let cancelled = false;
    void fetchTodo(API_BASE_URL, session, whatCanApprove(session)).then((r) => {
      if (!cancelled) setTodo(r);
    });
    return () => {
      cancelled = true;
    };
  }, [unlocked, activeTab, session]);

  async function handleShareReceipt() {
    if (!receiptPreview) return;
    try {
      if (navigator.share) await navigator.share({ text: receiptPreview });
      else {
        await navigator.clipboard.writeText(receiptPreview);
        setToast(locale === 'ur' ? 'رسید کاپی ہو گئی' : 'Receipt copied');
      }
    } catch {
      /* the person closed the share sheet */
    }
  }

  async function handleAddHousehold(event: React.FormEvent) {
    event.preventDefault();
    if (!headName.trim() || !lane.trim() || !houseOrLandmark.trim()) return;
    queue.enqueue({
      accountUid: accountUid,
      institutionId: institutionId,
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
    setLane('');
    setShowNewHousehold(false);
    setToast(locale === 'ur' ? 'گھرانہ محفوظ ہو گیا، بھیجنے کا منتظر' : 'Household saved offline');
  }

  async function handleRecordChanda(event: React.FormEvent) {
    event.preventDefault();
    const paise = parseRupeesToPaise(rupeesInput);
    if (!paise) return;
    queue.enqueue({
      accountUid: accountUid,
      institutionId: institutionId,
      kind: 'chanda_record',
      payload: {
        fundCode,
        entryKind: 'chanda',
        amountPaise: paise,
        businessDate: todayIso,
        ...chandaHouseholdFields(households, chandaHouseholdId),
      },
    });
    await persistQueue(queue, pin);
    setReceiptPreview(
      buildShareableReceiptText({
        mosqueName: session?.institutionName || 'Masjid Noor (Demo)',
        householdHead: chandaHouseholdFields(households, chandaHouseholdId).localReceiptHeadName,
        amountPaise: paise,
        fundCode: fundLabel(fundCode),
        businessDate: todayIso,
        receiptNumber: null,
        hijriAdjustDays: settings.hijriAdjustDays,
        locale,
      }),
    );
    setRupeesInput('');
    setChandaHouseholdId('');
    setToast(
      locale === 'ur' ? 'چندہ محفوظ ہو گیا، بھیجنے کا منتظر' : 'Saved offline. It will send when you are online.',
    );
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
      witnessSignatures: witnessSigs,
    });
    if (!result.ok) {
      setCashError(CASH_ERRORS[result.code]);
      return;
    }
    setCashError('');
    queue.enqueue({
      accountUid: accountUid,
      institutionId: institutionId,
      kind: 'cash_count',
      payload: result.payload,
    });
    await persistQueue(queue, pin);
    setCashCounts({});
    setRecorderName('');
    setWitness1Name('');
    setWitness2Name('');
    setWitnessSigs({ witness1: null, witness2: null });
    setPadKey((k) => k + 1);
  }

  async function handlePickPhoto(file: File | undefined) {
    if (!file) return;
    const check = validatePhoto(file.type, file.size);
    if (!check.ok) {
      setVoucherError(PHOTO_ERRORS[check.code]);
      return;
    }
    try {
      const id = globalThis.crypto.randomUUID();
      await photoVault.put(id, pin, new Uint8Array(await file.arrayBuffer()), file.type);
      if (voucherPhotoId) await photoVault.remove(voucherPhotoId);
      setVoucherPhotoId(id);
      setVoucherPhotoName(file.name);
      setVoucherError('');
    } catch {
      setVoucherError('Could not keep the photo on this phone. Check free space and try again.');
    }
  }

  async function handleViewBill(ref: string) {
    if (!session) return;
    const r = await fetchBillPhoto(API_BASE_URL, session, ref);
    if (!r.ok) {
      setVoucherListMessage(decisionMessage(r.reason));
      return;
    }
    if (billImageUrl) URL.revokeObjectURL(billImageUrl);
    setBillImageUrl(URL.createObjectURL(r.blob));
  }

  async function handleSaveVoucher(event: React.FormEvent) {
    event.preventDefault();
    const result = buildVoucherPayload({
      fundCode: voucherFund,
      rupees: voucherRupees,
      purpose: voucherPurpose,
      isWelfare: voucherWelfare,
      beneficiaryName: voucherBeneficiary,
      billPhotoRef: voucherBillRef,
      billPhotoLocalId: voucherPhotoId,
      paid: voucherPaid,
      businessDate: todayIso,
    });
    if (!result.ok) {
      setVoucherError(VOUCHER_ERRORS[result.code]);
      return;
    }
    setVoucherError('');
    queue.enqueue({ accountUid, institutionId, kind: 'voucher_create', payload: result.payload });
    await persistQueue(queue, pin);
    setVoucherPurpose('');
    setVoucherRupees('');
    setVoucherPaid(false);
    setVoucherWelfare(false);
    setVoucherBeneficiary('');
    setVoucherBillRef('');
    setVoucherPhotoId('');
    setVoucherPhotoName('');
  }

  async function handleRefreshVouchers() {
    if (!session) {
      setVoucherListMessage('Sign in to see vouchers from the server.');
      return;
    }
    const r = await listVouchers(API_BASE_URL, session);
    if (!r.ok) {
      setVoucherListMessage(decisionMessage(r.reason));
      return;
    }
    setVouchers(r.vouchers);
    setVoucherListMessage(r.vouchers.length === 0 ? 'No vouchers yet.' : '');
  }

  async function handleDecide(voucherId: string, decision: 'approved' | 'rejected') {
    if (!session) return;
    const r = await decideVoucher(API_BASE_URL, session, voucherId, decision, undefined);
    if (!r.ok) {
      setVoucherListMessage(decisionMessage(r.reason));
      return;
    }
    setVoucherListMessage('');
    await handleRefreshVouchers();
  }

  async function handleRefreshTransfers() {
    if (!session) {
      setTransferMsg(transferMessage('SIGNED_OUT'));
      return;
    }
    const r = await listTransfers(API_BASE_URL, session);
    if (!r.ok) {
      setTransferMsg(transferMessage(r.reason));
      return;
    }
    setTransfers(r.transfers);
    setTransferMsg(r.transfers.length === 0 ? 'No transfers yet.' : '');
  }

  async function handleCreateTransfer(event: React.FormEvent) {
    event.preventDefault();
    const built = buildTransferPayload({
      fromFundCode: transferFrom,
      toFundCode: transferTo,
      rupees: transferRupees,
      reason: transferReason,
      businessDate: todayIso,
    });
    if (!built.ok) {
      setTransferMsg(transferMessage(built.code));
      return;
    }
    if (!session) {
      setTransferMsg(transferMessage('SIGNED_OUT'));
      return;
    }
    const r = await createTransfer(API_BASE_URL, session, built.payload);
    if (!r.ok) {
      setTransferMsg(transferMessage(r.reason));
      return;
    }
    setTransferRupees('');
    setTransferReason('');
    await handleRefreshTransfers();
    setTransferMsg('Transfer created. It needs two approvals from other people.');
  }

  async function handleDecideTransfer(id: string, decision: 'approved' | 'rejected') {
    if (!session) return;
    const r = await decideTransfer(API_BASE_URL, session, id, decision);
    if (!r.ok) {
      setTransferMsg(transferMessage(r.reason));
      return;
    }
    await handleRefreshTransfers();
  }

  async function handleSyncNow() {
    if (!session?.institutionId) {
      setSyncMessage('Not signed in to a mosque yet: items stay saved on this phone and will send after sign-in.');
      return;
    }
    const result = await queue.syncPending(
      accountUid,
      institutionId,
      createApiSender({
        baseUrl: API_BASE_URL,
        // A fresh ID token for every send; offline or signed-in-by-dev falls back to the stored one, and a stale
        // token only makes the server answer 401, which the sender treats as retry (the item is never dropped).
        getToken: async () =>
          (phoneAuth && session ? await phoneAuth.getToken(session.uid) : null) ?? session?.token ?? null,
        vault: photoVault,
        getPin: () => pin,
      }),
    );
    await persistQueue(queue, pin);
    if (session) void loadHouseholds(session, pin);
    const left = result.filter((i) => i.status !== 'synced').length;
    setSyncMessage(left === 0 ? 'All items sent.' : `${left} item(s) not sent yet. They are kept safely.`);
  }

  const unsent = queue.getUnsentSummary(accountUid, institutionId);
  const lastSynced = items.filter((i) => i.status === 'synced').length;
  return (
    <main className="app-shell" dir={direction}>
      <AppHero
        title={session?.institutionName || t(locale, 'app.staffTitle')}
        subtitle={locale === 'ur' ? 'عملے کا ایپ' : 'Staff app'}
        greeting={locale === 'ur' ? 'السلام علیکم' : 'Assalamu Alaikum'}
        waiting={unsent.count}
        waitingLabel={locale === 'ur' ? `${unsent.count} بھیجنے کے منتظر` : `${unsent.count} waiting to send`}
        languageLabel={locale === 'en' ? t('ur', 'lang.urdu') : t('en', 'lang.english')}
        onLanguage={() => setLocale((prev) => (prev === 'en' ? 'ur' : 'en'))}
        onBell={() => setActiveTab('home')}
        compact={unlocked || Boolean(session && !session.institutionId)}
      />

      {phoneAuth && !session && <SignIn locale={locale} auth={phoneAuth} onSignedIn={handlePhoneSignedIn} />}

      {/* A signed-in person with no masjid can register one (online only), or wait to be invited. */}
      {session && !session.institutionId && (
        <RegisterMasjid
          locale={locale}
          baseUrl={API_BASE_URL}
          session={session}
          onRegistered={handleRegistered}
          onSignOut={() => void handleSignOut()}
        />
      )}

      {!phoneAuth && !unlocked && import.meta.env.DEV && (
        <section className="card">
          <h2>Sign in (development only)</h2>
          {session ? (
            <p role="status">
              {session.institutionId
                ? 'Signed in. Items will send to the API.'
                : 'Signed in, no masjid yet. Register one above, or ask a president to invite this number.'}
            </p>
          ) : (
            <form onSubmit={handleDevSignIn} className="field-group">
              <label htmlFor="dev-phone">Invited phone number</label>
              <input
                id="dev-phone"
                inputMode="tel"
                className="field-input"
                value={devPhone}
                onChange={(e) => setDevPhone(e.target.value)}
              />
              <button type="submit" className="btn btn-primary">
                Sign in
              </button>
            </form>
          )}
          {signInMessage && <p role="status">{signInMessage}</p>}
        </section>
      )}

      {showWork && !unlocked ? (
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
      ) : showWork ? (
        <>
          {viewsFor(GROUP_OF[activeTab], session?.role).length > 1 && (
            <Segmented
              label={locale === 'ur' ? 'منظر' : 'View'}
              value={activeTab}
              onChange={setActiveTab}
              options={viewsFor(GROUP_OF[activeTab], session?.role).map((id) => ({ id, label: viewLabel(id, locale) }))}
            />
          )}

          {activeTab === 'home' && (
            <>
              <section className="card card-hero">
                <p className="eyebrow">{locale === 'ur' ? 'آج' : 'Today'}</p>
                <p className="big-figure">{formatDateWithHijri(todayIso, locale, settings.hijriAdjustDays)}</p>
                {syncMessage && <p role="status">{syncMessage}</p>}
              </section>

              {session && (
                <VerificationCard
                  locale={locale}
                  baseUrl={API_BASE_URL}
                  session={session}
                  status={session.institutionStatus}
                />
              )}

              <ActionCards
                cards={buildActionCards({
                  todo,
                  unsent: unsent.count,
                  attention: items.filter((i) => i.status === 'needs_attention').length,
                  can: whatCanApprove(session),
                })}
                locale={locale}
                onGo={(c) => (c.tab === 'home' ? void handleSyncNow() : setActiveTab(c.tab))}
              />

              <Section title={locale === 'ur' ? 'خدمات' : 'Services'}>
                <div className="tiles">
                  <ServiceTile
                    icon="household"
                    label={locale === 'ur' ? 'چندہ درج کریں' : 'Record chanda'}
                    onClick={() => setActiveTab('chanda')}
                  />
                  <ServiceTile
                    icon="cash"
                    label={locale === 'ur' ? 'نقد گنتی' : 'Cash count'}
                    onClick={() => setActiveTab('cash')}
                  />
                  <ServiceTile
                    icon="voucher"
                    label={locale === 'ur' ? 'واؤچر' : 'Voucher'}
                    onClick={() => setActiveTab('vouchers')}
                  />
                  <ServiceTile
                    icon="transfer"
                    label={locale === 'ur' ? 'فنڈ منتقلی' : 'Transfer'}
                    onClick={() => setActiveTab('transfers')}
                  />
                  <ServiceTile
                    icon="funds"
                    label={locale === 'ur' ? 'فنڈز' : 'Funds'}
                    onClick={() => setActiveTab('funds')}
                  />
                  <ServiceTile
                    icon="report"
                    label={locale === 'ur' ? 'ماہانہ رپورٹ' : 'Monthly report'}
                    onClick={() => setActiveTab('report')}
                  />
                </div>
              </Section>

              {phoneAuth && session?.institutionId && (
                <section className="card">
                  <h2>{locale === 'ur' ? 'اکاؤنٹ' : 'Account'}</h2>
                  <button type="button" className="btn btn-quiet" onClick={() => void handleSignOut()}>
                    {locale === 'ur' ? 'سائن آؤٹ' : 'Sign out'}
                  </button>
                </section>
              )}
              {session && (
                <SettingsCard
                  key={`${settings.hijriAdjustDays}-${settings.voucherThresholdPaise}`}
                  locale={locale}
                  settings={settings}
                  canChange={canChangeSettings(session.role)}
                  onSave={handleSaveSettings}
                />
              )}
              <section className="card">
                <h2>{locale === 'ur' ? 'بھیجنے کی قطار' : 'Sent and waiting'}</h2>
                <p className="hint">
                  {lastSynced} {locale === 'ur' ? 'بھیجے جا چکے' : 'sent'}
                </p>
                <ul className="queue-list">
                  {items.map((item) => (
                    <li key={item.id} className="queue-item">
                      <span>
                        {item.kind === 'chanda_record'
                          ? `Chanda ${formatInrPaise(Number(item.payload.amountPaise))}`
                          : item.kind === 'voucher_create'
                            ? `Voucher ${formatInrPaise(Number(item.payload.amountPaise))}`
                            : item.kind === 'cash_count'
                              ? `Cash count (${String(item.payload.sourceKind)})`
                              : `Household: ${String(item.payload.headName)}`}
                        {item.receiptNumber ? ` · ${item.receiptNumber}` : ''}
                      </span>
                      {item.kind === 'chanda_record' && item.status === 'synced' && (
                        <button type="button" className="btn" onClick={() => showReceipt(item)}>
                          Receipt
                        </button>
                      )}
                      <StatusChip tone={toneForStatus(item.status)}>
                        {item.status === 'waiting'
                          ? t(locale, 'sync.waiting')
                          : item.status === 'synced'
                            ? t(locale, 'sync.synced')
                            : t(locale, 'sync.needsAttention')}
                      </StatusChip>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}

          {activeTab === 'chanda' && (
            <>
              <section className="card">
                <h2>{locale === 'ur' ? 'چندہ درج کریں' : 'Record chanda'}</h2>
                <form onSubmit={handleRecordChanda} className="field-group">
                  <HouseholdPicker
                    households={households}
                    selectedId={chandaHouseholdId}
                    onSelect={setChandaHouseholdId}
                    locale={locale}
                  />
                  <AmountField value={rupeesInput} onChange={setRupeesInput} locale={locale} />
                  <label htmlFor="fund-select">{locale === 'ur' ? 'فنڈ' : 'Fund'}</label>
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
                  <button
                    type="submit"
                    className="btn btn-primary btn-wide"
                    disabled={!chandaHouseholdId || !parseRupeesToPaise(rupeesInput)}
                  >
                    {locale === 'ur' ? 'چندہ محفوظ کریں' : 'Save chanda offline'}
                  </button>
                </form>
                {receiptPreview && (
                  <>
                    <pre className="receipt-preview">{receiptPreview}</pre>
                    <button type="button" className="btn btn-pill" onClick={handleShareReceipt}>
                      <Icon name="send" />
                      {locale === 'ur' ? 'رسید شیئر کریں' : 'Share receipt'}
                    </button>
                  </>
                )}
              </section>

              <section className="card">
                {showNewHousehold ? (
                  <>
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
                      <p className="hint">A household you just added shows in the list after the next send.</p>
                    </form>
                  </>
                ) : (
                  <button type="button" className="btn btn-pill" onClick={() => setShowNewHousehold(true)}>
                    <Icon name="household" />
                    {locale === 'ur' ? '+ نیا گھرانہ' : '+ New household'}
                  </button>
                )}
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
                <SignaturePad
                  key={`w1-${padKey}`}
                  label="Witness 1 signature"
                  onChange={(s) => setWitnessSigs((prev) => ({ ...prev, witness1: s }))}
                />
                <SignaturePad
                  key={`w2-${padKey}`}
                  label="Witness 2 signature"
                  onChange={(s) => setWitnessSigs((prev) => ({ ...prev, witness2: s }))}
                />
                {cashError && <p role="alert">{cashError}</p>}
                <button type="submit" className="btn btn-primary">
                  Save cash count offline
                </button>
              </form>
              {hasRight(session?.role ?? '', 'read_beneficiary_names') && (
                <>
                  <h3>Saved counts</h3>
                  <button type="button" className="btn" onClick={handleRefreshCashHistory}>
                    Refresh from server
                  </button>
                  {cashHistoryMsg && <p role="status">{cashHistoryMsg}</p>}
                  <CashCountHistory counts={cashHistory} />
                </>
              )}
            </section>
          )}

          {activeTab === 'vouchers' && (
            <>
              <section className="card">
                <h2>{locale === 'ur' ? 'نیا واؤچر' : 'New voucher'}</h2>
                <form onSubmit={handleSaveVoucher} className="field-group">
                  <label htmlFor="voucher-fund">Fund</label>
                  <select
                    id="voucher-fund"
                    className="field-input"
                    value={voucherFund}
                    onChange={(e) => setVoucherFund(e.target.value)}
                  >
                    <option value="general">General</option>
                    <option value="zakat">Zakat</option>
                    <option value="sadaqat">Sadaqat</option>
                    <option value="fitr">Fitr</option>
                    <option value="imdad">Imdad</option>
                  </select>
                  <label htmlFor="voucher-amount">Amount (INR)</label>
                  <input
                    id="voucher-amount"
                    inputMode="decimal"
                    className="field-input"
                    value={voucherRupees}
                    onChange={(e) => setVoucherRupees(e.target.value)}
                  />
                  <label>
                    <input
                      type="checkbox"
                      checked={voucherWelfare}
                      onChange={(e) => setVoucherWelfare(e.target.checked)}
                    />{' '}
                    Welfare payment
                  </label>
                  <label htmlFor="voucher-purpose">Purpose</label>
                  {voucherWelfare ? (
                    <select
                      id="voucher-purpose"
                      className="field-input"
                      value={voucherPurpose}
                      onChange={(e) => setVoucherPurpose(e.target.value)}
                    >
                      <option value="">Choose…</option>
                      {WELFARE_PURPOSES.map((p) => (
                        <option key={p} value={p}>
                          {p.replace('_', ' ')}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="voucher-purpose"
                      className="field-input"
                      value={voucherPurpose}
                      onChange={(e) => setVoucherPurpose(e.target.value)}
                    />
                  )}
                  <label htmlFor="voucher-beneficiary">Paid to (name)</label>
                  <input
                    id="voucher-beneficiary"
                    className="field-input"
                    value={voucherBeneficiary}
                    onChange={(e) => setVoucherBeneficiary(e.target.value)}
                  />
                  <label htmlFor="voucher-photo">Bill photo</label>
                  <input
                    id="voucher-photo"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    className="field-input"
                    onChange={(e) => handlePickPhoto(e.target.files?.[0])}
                  />
                  {voucherPhotoName && <p className="hint">Photo kept on this phone: {voucherPhotoName}</p>}
                  <label htmlFor="voucher-bill">Or bill number</label>
                  <input
                    id="voucher-bill"
                    className="field-input"
                    value={voucherBillRef}
                    onChange={(e) => setVoucherBillRef(e.target.value)}
                  />
                  <label>
                    <input type="checkbox" checked={voucherPaid} onChange={(e) => setVoucherPaid(e.target.checked)} />{' '}
                    Already paid
                  </label>
                  {voucherError && <p role="alert">{voucherError}</p>}
                  <button type="submit" className="btn btn-primary">
                    Save voucher offline
                  </button>
                </form>
              </section>

              {voucherDetail && (
                <VoucherDetailPanel
                  key={`${voucherDetail.voucher.id}-${voucherDetail.voucher.status}-${voucherDetail.approvedCount}-${voucherDetail.voucher.amountPaise}`}
                  detail={voucherDetail}
                  canRevise={canReviseVoucher(voucherDetail.voucher, session?.role)}
                  canReturn={canRecordMoneyReturned(voucherDetail.voucher, session?.role)}
                  onRevise={handleReviseVoucher}
                  onReturned={handleMoneyReturned}
                  onClose={() => setVoucherDetail(null)}
                />
              )}

              <section className="card">
                <h2>{locale === 'ur' ? 'منظوری' : 'Approvals'}</h2>
                <button type="button" className="btn" onClick={handleRefreshVouchers}>
                  Refresh from server
                </button>
                {voucherListMessage && <p role="status">{voucherListMessage}</p>}
                {billImageUrl && <img src={billImageUrl} alt="Bill" className="bill-image" />}
                <ul className="queue-list">
                  {vouchers.map((v) => (
                    <li key={v.id} className="queue-item">
                      <span>
                        {formatInrPaise(v.amountPaise)} · {v.purpose}
                        {v.beneficiaryName ? ` · ${v.beneficiaryName}` : ''}
                        {v.status === 'awaiting_approval' ? ` · needs ${v.requiredApprovals} approval(s)` : ''}
                      </span>
                      <StatusChip tone={toneForStatus(v.status)}>{statusLabel(v.status)}</StatusChip>
                      {v.billPhotoRef && hasRight(session?.role ?? '', 'read_beneficiary_names') && (
                        <button type="button" className="btn" onClick={() => handleViewBill(v.billPhotoRef as string)}>
                          View bill
                        </button>
                      )}
                      <button type="button" className="btn" onClick={() => handleOpenVoucher(v.id)}>
                        Details
                      </button>
                      {v.status === 'awaiting_approval' &&
                        canDecideVouchers(session?.role, session?.canApproveVouchers) && (
                          <span>
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={() => handleDecide(v.id, 'approved')}
                            >
                              Approve
                            </button>{' '}
                            <button type="button" className="btn" onClick={() => handleDecide(v.id, 'rejected')}>
                              Reject
                            </button>
                          </span>
                        )}
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}

          {activeTab === 'transfers' && (
            <>
              {hasRight(session?.role ?? '', 'record_money_create_vouchers') && (
                <section className="card">
                  <h2>{locale === 'ur' ? 'فنڈ منتقلی' : 'Move money between funds'}</h2>
                  <p className="hint">
                    Money moves only between General and Property income, and needs two approvals from other people.
                    Restricted funds (Zakat, Sadaqat, Fitr, Imdad, Capital) neither send nor receive it. Needs the
                    internet.
                  </p>
                  <form onSubmit={handleCreateTransfer} className="field-group">
                    <label htmlFor="transfer-from">From</label>
                    <select
                      id="transfer-from"
                      className="field-input"
                      value={transferFrom}
                      onChange={(e) => setTransferFrom(e.target.value)}
                    >
                      {FUND_OPTIONS.filter((f) => SOURCE_FUNDS.includes(f.code)).map((f) => (
                        <option key={f.code} value={f.code}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                    <label htmlFor="transfer-to">To</label>
                    <select
                      id="transfer-to"
                      className="field-input"
                      value={transferTo}
                      onChange={(e) => setTransferTo(e.target.value)}
                    >
                      {FUND_OPTIONS.filter((f) => DESTINATION_FUNDS.includes(f.code)).map((f) => (
                        <option key={f.code} value={f.code}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                    <label htmlFor="transfer-amount">Amount (INR)</label>
                    <input
                      id="transfer-amount"
                      inputMode="decimal"
                      className="field-input"
                      value={transferRupees}
                      onChange={(e) => setTransferRupees(e.target.value)}
                    />
                    <label htmlFor="transfer-reason">Reason</label>
                    <input
                      id="transfer-reason"
                      className="field-input"
                      value={transferReason}
                      onChange={(e) => setTransferReason(e.target.value)}
                    />
                    <button type="submit" className="btn btn-primary">
                      Create transfer
                    </button>
                  </form>
                </section>
              )}

              <section className="card">
                <h2>{locale === 'ur' ? 'منظوری' : 'Transfer approvals'}</h2>
                <button type="button" className="btn" onClick={handleRefreshTransfers}>
                  Refresh from server
                </button>
                {transferMsg && <p role="status">{transferMsg}</p>}
                <ul className="queue-list">
                  {transfers.map((t) => (
                    <li key={t.id} className="queue-item">
                      <span>
                        {formatInrPaise(t.amountPaise)} · {t.fromFundCode} → {t.toFundCode} · {t.reason}
                      </span>
                      <span className="status-pill">
                        {transferStatusLabel(t.status, t.approvedCount, t.requiredApprovals)}
                      </span>
                      {t.status === 'awaiting_approval' &&
                        canDecideVouchers(session?.role, session?.canApproveVouchers) && (
                          <span>
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={() => handleDecideTransfer(t.id, 'approved')}
                            >
                              Approve
                            </button>{' '}
                            <button
                              type="button"
                              className="btn"
                              onClick={() => handleDecideTransfer(t.id, 'rejected')}
                            >
                              Reject
                            </button>
                          </span>
                        )}
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}

          {activeTab === 'funds' && (
            <FundsPanel session={session} baseUrl={API_BASE_URL} today={todayIso} locale={locale} />
          )}

          {activeTab === 'members' && session && canManageMembers(session.role) && (
            <MembersPanel locale={locale} baseUrl={API_BASE_URL} session={session} appUrl={APP_URL} />
          )}

          {activeTab === 'report' && (
            <ReportPanel
              session={session}
              baseUrl={API_BASE_URL}
              locale={locale}
              today={todayIso}
              publicBase={PUBLIC_WEB_BASE_URL}
            />
          )}

          <Toast message={toast} onDone={() => setToast('')} />
          <BottomNav active={GROUP_OF[activeTab]} locale={locale} onSelect={(g) => setActiveTab(VIEWS[g][0])} />
        </>
      ) : null}
    </main>
  );
}
