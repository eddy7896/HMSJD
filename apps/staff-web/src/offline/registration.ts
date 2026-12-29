/**
 * Register a masjid and submit it for verification (ADR-0023). Online-only: nothing here is queued, and no file or
 * document image is ever written to localStorage, IndexedDB or the offline queue. Identity documents are sensitive:
 * a chosen file lives in memory until it is uploaded, and nothing in this file logs it.
 */
import type { Locale } from '@hmsjd/i18n';
import type { Tone } from '../components/tone.ts';
import type { Session } from './session.ts';
import { authedCall, type VoucherCallResult } from './voucher.ts';

export type VerificationStatus = 'pending' | 'verified' | 'rejected';
/** Must match the API's accepted document kinds. */
export const DOCUMENT_KINDS = ['registration_certificate', 'president_id', 'other'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
/** Must match the API's accepted file types and its 5 MiB limit (checked again by the API). */
export const DOCUMENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

export interface VerificationDocument {
  id: string;
  kind: DocumentKind;
  contentType: string;
  byteSize: number;
  createdAt: string;
}
export interface VerificationView {
  status: VerificationStatus;
  statusReason: string | null;
  submitted: boolean;
  submittedAt: string | null;
  documents: VerificationDocument[];
}

const ur = (locale: Locale) => (locale === 'ur' ? 1 : 0);

/**
 * Only the president handles verification; vice president and everyone else never see it (design spec
 * 2026-12-15-signin-registration: a vice president never manages verification). Kept president-only on purpose,
 * not derived from manage_members.
 */
export function canSeeVerification(role: string | undefined): boolean {
  return role === 'president';
}

export function verificationLabel(
  status: VerificationStatus,
  locale: Locale,
  reason?: string | null,
): { tone: Tone; text: string } {
  if (status === 'verified') return { tone: 'ok', text: ['Verified', 'تصدیق شدہ'][ur(locale)] };
  if (status === 'rejected') {
    const base = ['Rejected', 'مسترد'][ur(locale)];
    return { tone: 'bad', text: reason ? `${base}: ${reason}` : base };
  }
  return { tone: 'wait', text: ['Pending', 'زیرِ جائزہ'][ur(locale)] };
}

const MESSAGES: Record<string, [string, string]> = {
  ALREADY_MEMBER: [
    'This number already belongs to a masjid. Sign out and sign in again.',
    'یہ نمبر پہلے سے کسی مسجد سے وابستہ ہے۔ سائن آؤٹ کر کے دوبارہ سائن اِن کریں۔',
  ],
  INVITE_PENDING: [
    'This number has an invitation waiting. Sign out and sign in again to accept it.',
    'اس نمبر کے لیے دعوت موجود ہے۔ سائن آؤٹ کر کے دوبارہ سائن اِن کریں تاکہ قبول ہو جائے۔',
  ],
  INVALID_NAME: ['The masjid name must be 3 to 80 letters.', 'مسجد کا نام 3 سے 80 حروف کا ہونا چاہیے۔'],
  INVALID_TOWN: ['The town must be 2 to 60 letters.', 'شہر کا نام 2 سے 60 حروف کا ہونا چاہیے۔'],
  NETWORK: [
    'No internet. Registering and verification need the internet; try again when online.',
    'انٹرنیٹ نہیں ہے۔ رجسٹریشن اور تصدیق کے لیے انٹرنیٹ چاہیے؛ جڑنے پر دوبارہ کوشش کریں۔',
  ],
  NO_DOCUMENTS: ['Upload at least one document first.', 'پہلے کم از کم ایک دستاویز اپ لوڈ کریں۔'],
  ALREADY_VERIFIED: ['This masjid is already verified.', 'یہ مسجد پہلے ہی تصدیق شدہ ہے۔'],
  FILE_TOO_LARGE: ['That file is larger than 5 MB.', 'یہ فائل 5 ایم بی سے بڑی ہے۔'],
  UNSUPPORTED_MEDIA_TYPE: [
    'Only JPEG, PNG, WebP or PDF files are accepted.',
    'صرف JPEG، PNG، WebP یا PDF فائل قبول ہے۔',
  ],
  VALIDATION_FAILED: ['That file could not be used. Choose another.', 'یہ فائل استعمال نہیں ہو سکی۔ دوسری منتخب کریں۔'],
};

function words(code: string, locale: Locale): string {
  const m = MESSAGES[code];
  if (m) return m[ur(locale)];
  return locale === 'ur' ? `یہ مرحلہ مکمل نہیں ہو سکا (${code})۔` : `Could not complete this step (${code}).`;
}
export const registrationMessage = words;
export const verificationMessage = words;

export async function registerMasjid(
  baseUrl: string,
  session: Session,
  input: { name: string; town: string },
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ institution: { id: string; name: string; status: string } }>> {
  let response: Response;
  try {
    // No mosque header: this person has no mosque yet (the API skips the mosque check on this route).
    response = await fetchImpl(`${baseUrl}/api/v1/institutions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: `Bearer ${session.token}` },
      body: JSON.stringify({ name: input.name.trim(), town: input.town.trim() }),
    });
  } catch {
    return { ok: false, reason: 'NETWORK' };
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await response.json()) as Record<string, unknown>;
  } catch {
    // keep empty body
  }
  if (!response.ok) return { ok: false, reason: typeof body.code === 'string' ? body.code : `HTTP_${response.status}` };
  return { ok: true, institution: body.institution as { id: string; name: string; status: string } };
}

export async function fetchVerification(
  baseUrl: string,
  session: Session,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ verification: VerificationView }>> {
  const r = await authedCall(baseUrl, session, '/api/v1/verification', { method: 'GET' }, fetchImpl);
  return r.ok ? { ok: true, verification: r.body as unknown as VerificationView } : r;
}

/**
 * Uploads one document as raw bytes. The same `idempotencyKey` on a retry makes the API return the stored document
 * instead of storing a second one. The file is only held in memory by the caller; it is not kept anywhere here.
 */
export async function uploadVerificationDocument(
  baseUrl: string,
  session: Session,
  kind: DocumentKind,
  file: Blob,
  fetchImpl: typeof fetch = fetch,
  idempotencyKey: string = crypto.randomUUID(),
): Promise<VoucherCallResult<{ document: VerificationDocument }>> {
  if (!(DOCUMENT_KINDS as readonly string[]).includes(kind) || file.size === 0) {
    return { ok: false, reason: 'VALIDATION_FAILED' };
  }
  if (file.size > MAX_DOCUMENT_BYTES) return { ok: false, reason: 'FILE_TOO_LARGE' };
  if (!(DOCUMENT_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, reason: 'UNSUPPORTED_MEDIA_TYPE' };
  }
  const r = await authedCall(
    baseUrl,
    session,
    `/api/v1/verification/documents?kind=${encodeURIComponent(kind)}`,
    { method: 'POST', body: file, headers: { 'content-type': file.type, 'idempotency-key': idempotencyKey } },
    fetchImpl,
  );
  return r.ok ? { ok: true, document: r.body.document as VerificationDocument } : r;
}

export async function submitVerification(
  baseUrl: string,
  session: Session,
  fetchImpl: typeof fetch = fetch,
): Promise<VoucherCallResult<{ submittedAt: string }>> {
  const r = await authedCall(
    baseUrl,
    session,
    '/api/v1/verification/submit',
    { method: 'POST', body: '{}' },
    fetchImpl,
  );
  return r.ok ? { ok: true, submittedAt: String(r.body.submittedAt ?? '') } : r;
}

/** The masjid status when known; null while it is not (never guessed as pending). */
export function resolveVerificationStatus(
  fetched: string | undefined,
  fromSession: string | undefined,
): VerificationStatus | null {
  for (const s of [fetched, fromSession]) {
    if (s === 'pending' || s === 'verified' || s === 'rejected') return s;
  }
  return null;
}

/**
 * Submit needs at least one uploaded document, and nothing in flight. A masjid already waiting for review does
 * not submit again.
 */
export function canSubmitForReview(input: { documentCount: number; busy: boolean; waiting: boolean }): boolean {
  return input.documentCount > 0 && !input.busy && !input.waiting;
}

export const checkingStatusText = (locale: Locale): string => ['Checking status…', 'حالت دیکھی جا رہی ہے…'][ur(locale)];

/** The public page stays on hold until the masjid is verified. */
export function publicPageOnHold(status: VerificationStatus | null): boolean {
  return status === 'pending' || status === 'rejected';
}

/**
 * One Idempotency-Key per (kind, file): the same pair keeps its key across retries, so a retried upload is not
 * stored twice; a different kind or file gets a new key.
 */
export class UploadKey {
  private kind: string | null = null;
  private file: Blob | null = null;
  private key = '';
  private readonly make: () => string;
  constructor(make: () => string = () => crypto.randomUUID()) {
    this.make = make;
  }
  keyFor(kind: DocumentKind, file: Blob): string {
    if (this.kind !== kind || this.file !== file || !this.key) {
      this.kind = kind;
      this.file = file;
      this.key = this.make();
    }
    return this.key;
  }
  reset(): void {
    this.kind = null;
    this.file = null;
    this.key = '';
  }
}
