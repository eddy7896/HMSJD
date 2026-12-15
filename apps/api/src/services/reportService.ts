import { addPaise, type Paise, toPaise } from '../domain/money.ts';
import type { LedgerStore } from '../repositories/ledgerRepository.ts';
import type { PublicFundTotal, PublishedReportSnapshot, ReportStore } from '../repositories/reportRepository.ts';
import type { InstitutionStatus } from '../repositories/memberRepository.ts';
import { ServiceError } from './memberService.ts';

const YEAR_MONTH_RE = /^\d{4}-\d{2}$/;

export interface PublicReportOutput {
  institutionId: string;
  institutionName: string;
  yearMonth: string;
  revision: number;
  publishedAt: string;
  funds: PublicLine[];
}

/** The welfare funds (SSOT R-6, ADR-0011): they are shown as one line in public, so a small neighbourhood cannot tell who was helped. */
/** One public line: a fund, or the combined welfare line. */
export type PublicLine = Omit<PublicFundTotal, 'fundCode'> & { fundCode: PublicFundTotal['fundCode'] | 'welfare' };

const WELFARE_FUND_CODES: readonly string[] = ['zakat', 'sadaqat', 'fitr', 'imdad'];
export const PUBLIC_WELFARE_CODE = 'welfare';

function combineWelfareLines(funds: PublicFundTotal[]): PublicLine[] {
  const lines: PublicLine[] = [];
  let welfare: PublicLine | null = null;
  for (const f of funds) {
    if (WELFARE_FUND_CODES.includes(f.fundCode)) {
      welfare = welfare
        ? {
            fundCode: PUBLIC_WELFARE_CODE,
            openingPaise: addPaise(welfare.openingPaise, f.openingPaise),
            totalInPaise: addPaise(welfare.totalInPaise, f.totalInPaise),
            totalOutPaise: addPaise(welfare.totalOutPaise, f.totalOutPaise),
            closingPaise: addPaise(welfare.closingPaise, f.closingPaise),
          }
        : { ...f, fundCode: PUBLIC_WELFARE_CODE };
    } else {
      lines.push({
        fundCode: f.fundCode,
        openingPaise: f.openingPaise,
        totalInPaise: f.totalInPaise,
        totalOutPaise: f.totalOutPaise,
        closingPaise: f.closingPaise,
      });
    }
  }
  if (welfare) lines.push(welfare);
  return lines;
}

/**
 * Strips any non-public fields so public responses hold only listed total fields (E-REP).
 */
export function toPublicReportOutput(snapshot: PublishedReportSnapshot): PublicReportOutput {
  return {
    institutionId: snapshot.institutionId,
    institutionName: snapshot.institutionName,
    yearMonth: snapshot.yearMonth,
    revision: snapshot.revision,
    publishedAt: snapshot.publishedAt,
    funds: combineWelfareLines(snapshot.funds),
  };
}

/**
 * Computes monthly per-fund totals from opening balances and ledger entries.
 */
export async function computeMonthlyFundTotals(
  ledgerStore: LedgerStore,
  institutionId: string,
  yearMonth: string,
): Promise<PublicFundTotal[]> {
  if (!YEAR_MONTH_RE.test(yearMonth)) {
    throw new ServiceError('VALIDATION_FAILED', 400, 'yearMonth must be YYYY-MM');
  }

  const funds = await ledgerStore.ensureFunds(institutionId);
  const entries = await ledgerStore.listLedgerEntries(institutionId);

  return funds.map((fund) => {
    let priorNet = fund.openingBalancePaise ?? toPaise(0);
    let totalIn = toPaise(0);
    let totalOut = toPaise(0);

    for (const entry of entries) {
      if (entry.fundId !== fund.id) continue;
      const entryMonth = entry.businessDate.slice(0, 7);
      if (entryMonth < yearMonth) {
        priorNet = addPaise(priorNet, entry.amountPaise);
      } else if (entryMonth === yearMonth) {
        if (entry.amountPaise > 0) {
          totalIn = addPaise(totalIn, entry.amountPaise);
        } else {
          totalOut = addPaise(totalOut, toPaise(-entry.amountPaise));
        }
      }
    }

    const closingPaise: Paise = addPaise(priorNet, toPaise(totalIn - totalOut));
    return {
      fundCode: fund.code,
      openingPaise: priorNet,
      totalInPaise: totalIn,
      totalOutPaise: totalOut,
      closingPaise,
    };
  });
}

/**
 * Approves and publishes an immutable monthly report snapshot (president only, ADR-0007).
 */
export async function publishMonthlyReport(
  reportStore: ReportStore,
  ledgerStore: LedgerStore,
  input: {
    institutionId: string;
    institutionName: string;
    actorUserId: string;
    yearMonth: string;
    institutionStatus: InstitutionStatus;
    hasAwaitingVouchers?: boolean;
  },
): Promise<PublishedReportSnapshot> {
  if (input.institutionStatus !== 'verified') {
    throw new ServiceError('INSTITUTION_NOT_VERIFIED', 409, 'This masjid is not verified yet');
  }
  if (!YEAR_MONTH_RE.test(input.yearMonth)) {
    throw new ServiceError('VALIDATION_FAILED', 400, 'yearMonth must be YYYY-MM');
  }
  if (input.hasAwaitingVouchers) {
    throw new ServiceError('VOUCHERS_AWAITING_APPROVAL', 409, 'Cannot publish month while a voucher awaits approval');
  }

  const funds = await computeMonthlyFundTotals(ledgerStore, input.institutionId, input.yearMonth);
  const existing = await reportStore.listSnapshots(input.institutionId, input.yearMonth);
  const nextRevision = existing.length + 1;

  const snapshot = await reportStore.insertSnapshot({
    institutionId: input.institutionId,
    institutionName: input.institutionName.trim() || 'Mosque',
    yearMonth: input.yearMonth,
    revision: nextRevision,
    funds,
    publishedByUserId: input.actorUserId,
  });

  await reportStore.appendAudit({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    action: 'report.publish',
    entityType: 'published_report',
    entityId: snapshot.id,
    metadata: { yearMonth: input.yearMonth, revision: nextRevision },
  });

  return snapshot;
}
