import { DailyReport, Registration } from '@/lib/types';
import { safeFormatDate } from '@/lib/utils';

export type EthiopianCarrier = 'ethio' | 'safaricom' | 'unknown';

export interface NormalizedPhoneInfo {
  raw: string;
  canonical: string; // e.g. "911223344" or "711223344" when Ethiopian mobile
  display: string;   // e.g. "0911223344" or original trimmed
  carrier: EthiopianCarrier;
  isValidMobile: boolean;
}

export interface AnalyzedRegistrationItem {
  id: string;
  applicantName: string;
  phone: NormalizedPhoneInfo;
  dateKey: string;
  isInstitution: boolean;
  institutionName: string;
  isSameDayDuplicate: boolean;
  isRepeatPhone: boolean;
  earlierDate?: string;
  earlierApplicant?: string;
}

export type DateSyncStatus = 'missing' | 'outdated' | 'synced';

export interface DateReportSyncRow {
  date: string;
  status: DateSyncStatus;
  rawRecordCount: number;
  includedCount: number;
  ethioCount: number;
  safaricomCount: number;
  unknownPhoneCount: number;
  sameDayDuplicateCount: number;
  repeatPhoneCount: number;
  institutionCount: number;
  individualCount: number;
  primaryInstitution: string;
  existingReportIds: string[];
  existingPrimaryReportId: string | null;
  existingTotal: number;
  existingEthio: number;
  existingSafaricom: number;
  deltaTotal: number;
  items: AnalyzedRegistrationItem[];
  flaggedItems: AnalyzedRegistrationItem[];
}

export interface DailyReportSyncOptions {
  excludeSameDayDuplicates: boolean;
  excludeRepeatPhones: boolean;
  unknownCarrierTarget: 'ethio' | 'safaricom';
}

export interface DailyReportSyncAnalysis {
  totalRecordsScanned: number;
  recordsWithoutDate: number;
  totalMissingDates: number;
  totalOutdatedDates: number;
  totalSyncedDates: number;
  totalRepeatPhones: number;
  totalSameDayDuplicates: number;
  totalUnknownPhones: number;
  rows: DateReportSyncRow[];
}

/**
 * Normalizes an Ethiopian phone number and detects its telecom carrier.
 * - Ethio Telecom: starts with 09 / +2519 / 2519 / 9
 * - Safaricom Ethiopia: starts with 07 / +2517 / 2517 / 7
 */
export function classifyEthiopianPhone(raw?: string | null): NormalizedPhoneInfo {
  const trimmed = String(raw || '').trim();
  const digitsOnly = trimmed.replace(/\D/g, '');

  if (!digitsOnly) {
    return {
      raw: trimmed,
      canonical: '',
      display: '—',
      carrier: 'unknown',
      isValidMobile: false,
    };
  }

  let national = digitsOnly;
  if (national.startsWith('00251')) {
    national = national.slice(5);
  } else if (national.startsWith('251')) {
    national = national.slice(3);
  }
  if (national.startsWith('0')) {
    national = national.slice(1);
  }

  // Standard Ethiopian mobile number is 9 digits after dropping country code / leading 0
  if (national.length === 9 && national.startsWith('7')) {
    return {
      raw: trimmed,
      canonical: national,
      display: `0${national}`,
      carrier: 'safaricom',
      isValidMobile: true,
    };
  }

  if (national.length === 9 && national.startsWith('9')) {
    return {
      raw: trimmed,
      canonical: national,
      display: `0${national}`,
      carrier: 'ethio',
      isValidMobile: true,
    };
  }

  // Partial or non-standard length that still clearly starts with 7 or 9
  if (national.length >= 8 && national.length <= 10) {
    if (national.startsWith('7')) {
      return {
        raw: trimmed,
        canonical: national,
        display: `0${national}`,
        carrier: 'safaricom',
        isValidMobile: false,
      };
    }
    if (national.startsWith('9')) {
      return {
        raw: trimmed,
        canonical: national,
        display: `0${national}`,
        carrier: 'ethio',
        isValidMobile: false,
      };
    }
  }

  return {
    raw: trimmed,
    canonical: digitsOnly,
    display: trimmed,
    carrier: 'unknown',
    isValidMobile: false,
  };
}

/**
 * Extracts a timezone-safe YYYY-MM-DD key from a submission date value.
 * Prevents UTC midnight date strings like "2026-12-19" from shifting backwards in negative offsets.
 */
export function extractDateKey(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const isoPrefix = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoPrefix) return `${isoPrefix[1]}-${isoPrefix[2]}-${isoPrefix[3]}`;
    const dmy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
    if (dmy) {
      const day = Number(dmy[1]);
      const month = Number(dmy[2]);
      const year = Number(dmy[3]);
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
    }
  }
  return safeFormatDate(value, 'yyyy-MM-dd', '');
}

/**
 * Checks all registration records by date and phone number against existing daily reports.
 * Identifies missing dates (not added yet), outdated dates (count mismatch), and already-synced dates.
 */
export function analyzeDailyReportsFromRecords(
  registrations: Registration[],
  existingReports: DailyReport[],
  options: DailyReportSyncOptions
): DailyReportSyncAnalysis {
  const datedItems: AnalyzedRegistrationItem[] = [];
  let recordsWithoutDate = 0;

  for (const reg of registrations) {
    const dateKey = extractDateKey(reg.submissionDate);
    if (!dateKey) {
      recordsWithoutDate += 1;
      continue;
    }
    const instName = (reg.institutionName || reg.schoolName || '').trim();
    const isInstitution = Boolean(
      reg.isInstitutionRegistration || reg.isSchoolRegistration || instName.length > 0
    );
    datedItems.push({
      id: reg.id,
      applicantName: (reg.applicantName || '').trim() || 'Unknown',
      phone: classifyEthiopianPhone(reg.phone),
      dateKey,
      isInstitution,
      institutionName: instName,
      isSameDayDuplicate: false,
      isRepeatPhone: false,
    });
  }

  // Sort oldest-first so earlier records establish the first seen phone number
  datedItems.sort((a, b) => {
    if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey);
    return a.id.localeCompare(b.id);
  });

  const firstSeenByPhone = new Map<string, { dateKey: string; applicantName: string }>();
  const byDate = new Map<string, AnalyzedRegistrationItem[]>();

  let totalRepeatPhones = 0;
  let totalSameDayDuplicates = 0;
  let totalUnknownPhones = 0;

  for (const item of datedItems) {
    if (item.phone.carrier === 'unknown') {
      totalUnknownPhones += 1;
    }

    if (item.phone.canonical) {
      const seen = firstSeenByPhone.get(item.phone.canonical);
      if (seen) {
        if (seen.dateKey === item.dateKey) {
          item.isSameDayDuplicate = true;
          item.earlierDate = seen.dateKey;
          item.earlierApplicant = seen.applicantName;
          totalSameDayDuplicates += 1;
        } else {
          item.isRepeatPhone = true;
          item.earlierDate = seen.dateKey;
          item.earlierApplicant = seen.applicantName;
          totalRepeatPhones += 1;
        }
      } else {
        firstSeenByPhone.set(item.phone.canonical, {
          dateKey: item.dateKey,
          applicantName: item.applicantName,
        });
      }
    }

    const list = byDate.get(item.dateKey);
    if (list) list.push(item);
    else byDate.set(item.dateKey, [item]);
  }

  // Group existing daily_reports by normalized date key
  const reportsByDate = new Map<string, DailyReport[]>();
  for (const rep of existingReports) {
    const dKey = extractDateKey(rep.date);
    if (!dKey) continue;
    const list = reportsByDate.get(dKey);
    if (list) list.push(rep);
    else reportsByDate.set(dKey, [rep]);
  }

  const rows: DateReportSyncRow[] = [];
  let totalMissingDates = 0;
  let totalOutdatedDates = 0;
  let totalSyncedDates = 0;

  for (const [dateKey, items] of byDate.entries()) {
    let ethioCount = 0;
    let safaricomCount = 0;
    let unknownPhoneCount = 0;
    let sameDayDuplicateCount = 0;
    let repeatPhoneCount = 0;
    let institutionCount = 0;
    let individualCount = 0;
    const instFreq = new Map<string, number>();

    for (const item of items) {
      if (item.isSameDayDuplicate) sameDayDuplicateCount += 1;
      if (item.isRepeatPhone) repeatPhoneCount += 1;
      if (item.phone.carrier === 'unknown') unknownPhoneCount += 1;

      const skipSameDay = options.excludeSameDayDuplicates && item.isSameDayDuplicate;
      const skipRepeat = options.excludeRepeatPhones && item.isRepeatPhone;
      if (skipSameDay || skipRepeat) continue;

      if (item.phone.carrier === 'safaricom') {
        safaricomCount += 1;
      } else if (item.phone.carrier === 'ethio') {
        ethioCount += 1;
      } else {
        if (options.unknownCarrierTarget === 'safaricom') safaricomCount += 1;
        else ethioCount += 1;
      }

      if (item.isInstitution) {
        institutionCount += 1;
        if (item.institutionName) {
          instFreq.set(item.institutionName, (instFreq.get(item.institutionName) || 0) + 1);
        }
      } else {
        individualCount += 1;
      }
    }

    const includedCount = ethioCount + safaricomCount;
    let primaryInstitution = '';
    let maxFreq = 0;
    for (const [name, freq] of instFreq.entries()) {
      if (freq > maxFreq) {
        maxFreq = freq;
        primaryInstitution = name;
      }
    }

    const existingForDate = reportsByDate.get(dateKey) || [];
    const existingEthio = existingForDate.reduce((sum, r) => sum + (Number(r.ethioCount) || 0), 0);
    const existingSafaricom = existingForDate.reduce(
      (sum, r) => sum + (Number(r.safaricomCount) || 0),
      0
    );
    const existingTotal = existingForDate.reduce((sum, r) => sum + (Number(r.total) || 0), 0);

    let status: DateSyncStatus = 'missing';
    if (existingForDate.length === 0) {
      status = 'missing';
      totalMissingDates += 1;
    } else if (
      existingTotal === includedCount &&
      existingEthio === ethioCount &&
      existingSafaricom === safaricomCount
    ) {
      status = 'synced';
      totalSyncedDates += 1;
    } else {
      status = 'outdated';
      totalOutdatedDates += 1;
    }

    const flaggedItems = items.filter(
      (i) => i.isSameDayDuplicate || i.isRepeatPhone || i.phone.carrier === 'unknown'
    );

    rows.push({
      date: dateKey,
      status,
      rawRecordCount: items.length,
      includedCount,
      ethioCount,
      safaricomCount,
      unknownPhoneCount,
      sameDayDuplicateCount,
      repeatPhoneCount,
      institutionCount,
      individualCount,
      primaryInstitution,
      existingReportIds: existingForDate.map((r) => r.id),
      existingPrimaryReportId: existingForDate[0]?.id || null,
      existingTotal,
      existingEthio,
      existingSafaricom,
      deltaTotal: includedCount - existingTotal,
      items,
      flaggedItems,
    });
  }

  // Sort newest date first for review table
  rows.sort((a, b) => b.date.localeCompare(a.date));

  return {
    totalRecordsScanned: registrations.length,
    recordsWithoutDate,
    totalMissingDates,
    totalOutdatedDates,
    totalSyncedDates,
    totalRepeatPhones,
    totalSameDayDuplicates,
    totalUnknownPhones,
    rows,
  };
}

/**
 * Builds an anonymized, PII-free summary prompt for optional AI review via /api/ai-assistant.
 * Never includes applicant names, phone numbers, or 29-digit RIDs.
 */
export function buildAnonymizedSyncAuditPrompt(analysis: DailyReportSyncAnalysis): string {
  const missingPreview = analysis.rows
    .filter((r) => r.status === 'missing')
    .slice(0, 12)
    .map(
      (r) =>
        `${r.date}: ${r.includedCount} total (${r.ethioCount} Ethio, ${r.safaricomCount} Safaricom, ${r.institutionCount} inst, ${r.repeatPhoneCount} repeat, ${r.sameDayDuplicateCount} same-day dup, ${r.unknownPhoneCount} unknown)`
    );

  const outdatedPreview = analysis.rows
    .filter((r) => r.status === 'outdated')
    .slice(0, 8)
    .map(
      (r) =>
        `${r.date}: report=${r.existingTotal} vs records=${r.includedCount} (delta ${r.deltaTotal >= 0 ? '+' : ''}${r.deltaTotal})`
    );

  return [
    'Review this anonymized daily report sync check (no personal data is included) and give 3–4 short practical bullets on what to add, double-check, or watch out for before saving:',
    `Scanned: ${analysis.totalRecordsScanned} records | Missing dates: ${analysis.totalMissingDates} | Outdated dates: ${analysis.totalOutdatedDates} | Already synced: ${analysis.totalSyncedDates} | Same-day duplicate phones: ${analysis.totalSameDayDuplicates} | Repeat phones across earlier dates: ${analysis.totalRepeatPhones} | Unknown carrier phones: ${analysis.totalUnknownPhones}`,
    missingPreview.length > 0 ? `Missing dates:\n- ${missingPreview.join('\n- ')}` : 'Missing dates: none',
    outdatedPreview.length > 0
      ? `Outdated dates:\n- ${outdatedPreview.join('\n- ')}`
      : 'Outdated dates: none',
  ].join('\n\n');
}
