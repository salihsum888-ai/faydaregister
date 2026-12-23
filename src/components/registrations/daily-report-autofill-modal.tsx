'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import {
  AlertTriangle,
  Building2,
  CalendarCheck2,
  CalendarPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Phone,
  RefreshCw,
  Smartphone,
  Sparkles,
  User,
  Wand2,
} from 'lucide-react';
import { collection, doc, serverTimestamp } from 'firebase/firestore';
import { useFirestore, useUser } from '@/firebase';
import { DailyReport, Registration } from '@/lib/types';
import {
  analyzeDailyReportsFromRecords,
  buildAnonymizedSyncAuditPrompt,
  DateReportSyncRow,
} from '@/lib/daily-report-sync';
import { cn, commitBatchOperations } from '@/lib/utils';
import { logAuditAction } from '@/lib/audit';
import { useToast } from '@/hooks/use-toast';
import { useTranslation } from '@/i18n/language-provider';

interface DailyReportAutofillModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  registrations: Registration[];
  existingReports: DailyReport[];
  actorName: string;
  onCompleted?: (summary: { created: number; updated: number; totalPeople: number }) => void;
}

type SyncFilter = 'missing' | 'outdated' | 'all' | 'synced';

export function DailyReportAutofillModal({
  open,
  onOpenChange,
  registrations,
  existingReports,
  actorName,
  onCompleted,
}: DailyReportAutofillModalProps) {
  const { t, locale, formatDate, formatNumber } = useTranslation();
  const db = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();

  const [excludeSameDayDuplicates, setExcludeSameDayDuplicates] = useState(true);
  const [excludeRepeatPhones, setExcludeRepeatPhones] = useState(false);
  const [unknownCarrierTarget, setUnknownCarrierTarget] = useState<'ethio' | 'safaricom'>('ethio');
  const [filter, setFilter] = useState<SyncFilter>('missing');
  const [selectedDates, setSelectedDates] = useState<Set<string>>(new Set());
  const [expandedDate, setExpandedDate] = useState<string | null>(null);
  const [isApplying, setIsApplying] = useState(false);

  const [aiNote, setAiNote] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [isCheckingAi, setIsCheckingAi] = useState(false);

  const analysis = useMemo(
    () =>
      open
        ? analyzeDailyReportsFromRecords(registrations, existingReports, {
            excludeSameDayDuplicates,
            excludeRepeatPhones,
            unknownCarrierTarget,
          })
        : {
            totalRecordsScanned: 0,
            recordsWithoutDate: 0,
            totalMissingDates: 0,
            totalOutdatedDates: 0,
            totalSyncedDates: 0,
            totalRepeatPhones: 0,
            totalSameDayDuplicates: 0,
            totalUnknownPhones: 0,
            rows: [],
          },
    [open, registrations, existingReports, excludeSameDayDuplicates, excludeRepeatPhones, unknownCarrierTarget]
  );

  // Auto-select all missing dates whenever the modal opens or analysis resets
  useEffect(() => {
    if (!open) return;
    const missing = new Set(
      analysis.rows.filter((r) => r.status === 'missing' && r.includedCount > 0).map((r) => r.date)
    );
    setSelectedDates(missing);
    setFilter(missing.size > 0 ? 'missing' : analysis.totalOutdatedDates > 0 ? 'outdated' : 'all');
    setExpandedDate(null);
    setAiNote(null);
    setAiError(null);
    // Intentionally only re-seed selection when modal opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const visibleRows = useMemo(() => {
    if (filter === 'all') return analysis.rows;
    return analysis.rows.filter((r) => r.status === filter);
  }, [analysis.rows, filter]);

  const canSelectRow = (row: DateReportSyncRow) => {
    if (row.status === 'missing') return row.includedCount > 0;
    if (row.status === 'outdated') return row.existingReportIds.length === 1 && row.includedCount > 0;
    return false;
  };

  const selectedRows = useMemo(
    () => analysis.rows.filter((r) => selectedDates.has(r.date) && canSelectRow(r)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [analysis.rows, selectedDates]
  );

  const selectionSummary = useMemo(() => {
    return selectedRows.reduce(
      (acc, r) => {
        if (r.status === 'missing') acc.createCount += 1;
        else if (r.status === 'outdated') acc.updateCount += 1;
        acc.totalPeople += r.includedCount;
        acc.ethio += r.ethioCount;
        acc.safaricom += r.safaricomCount;
        return acc;
      },
      { createCount: 0, updateCount: 0, totalPeople: 0, ethio: 0, safaricom: 0 }
    );
  }, [selectedRows]);

  const toggleDate = (date: string) => {
    setSelectedDates((prev) => {
      const next = new Set(prev);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
  };

  const selectAllVisible = () => {
    const selectable = visibleRows.filter(canSelectRow).map((r) => r.date);
    setSelectedDates((prev) => {
      const next = new Set(prev);
      selectable.forEach((d) => next.add(d));
      return next;
    });
  };

  const clearSelection = () => setSelectedDates(new Set());

  const handleAiReview = async () => {
    if (!user) return;
    setIsCheckingAi(true);
    setAiError(null);
    try {
      const token = await user.getIdToken();
      const prompt = buildAnonymizedSyncAuditPrompt(analysis);
      const res = await fetch('/api/ai-assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          locale,
          messages: [{ role: 'user', content: prompt }],
          context: {
            route: '/daily-registrations',
            totalRegistrations: analysis.totalRecordsScanned,
          },
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setAiError(data?.error || t.dailyReport.autofillAiError);
        return;
      }
      setAiNote(typeof data?.reply === 'string' ? data.reply.trim() : null);
    } catch {
      setAiError(t.dailyReport.autofillAiError);
    } finally {
      setIsCheckingAi(false);
    }
  };

  const handleApplySync = async () => {
    if (!db || !user || selectedRows.length === 0) return;
    setIsApplying(true);

    try {
      const ops: Array<(batch: import('firebase/firestore').WriteBatch) => void> = [];
      let created = 0;
      let updated = 0;
      let totalPeople = 0;

      for (const row of selectedRows) {
        const hasInstitution = row.institutionCount > 0 && row.primaryInstitution.trim().length > 0;
        const students = hasInstitution ? Math.min(row.includedCount, row.institutionCount) : 0;
        const nonStudents = Math.max(0, row.includedCount - students);

        const noteParts: string[] = [
          `Auto-filled from ${row.includedCount} records (phone check: ${row.ethioCount} Ethio, ${row.safaricomCount} Safaricom)`,
        ];
        if (row.repeatPhoneCount > 0) {
          noteParts.push(
            excludeRepeatPhones
              ? `${row.repeatPhoneCount} repeat phone(s) skipped`
              : `${row.repeatPhoneCount} repeat phone(s) included`
          );
        }
        if (row.sameDayDuplicateCount > 0 && excludeSameDayDuplicates) {
          noteParts.push(`${row.sameDayDuplicateCount} same-day dup skipped`);
        }

        const payload = {
          date: row.date,
          ethioCount: row.ethioCount,
          safaricomCount: row.safaricomCount,
          total: row.includedCount,
          isSchoolRegistration: hasInstitution,
          schoolName: hasInstitution ? row.primaryInstitution : '',
          isInstitutionRegistration: hasInstitution,
          institutionName: hasInstitution ? row.primaryInstitution : '',
          studentCount: students,
          nonStudentCount: nonStudents,
          remarks: noteParts.join(' · '),
          officerId: user.uid,
          timestamp: serverTimestamp(),
        };

        if (row.status === 'missing') {
          const newRef = doc(collection(db, 'daily_reports'));
          ops.push((batch) => batch.set(newRef, payload));
          created += 1;
          totalPeople += row.includedCount;
        } else if (row.status === 'outdated' && row.existingPrimaryReportId) {
          const targetRef = doc(db, 'daily_reports', row.existingPrimaryReportId);
          ops.push((batch) => batch.set(targetRef, payload, { merge: true }));
          updated += 1;
          totalPeople += row.includedCount;
        }
      }

      if (ops.length === 0) {
        setIsApplying(false);
        return;
      }

      await commitBatchOperations(db, ops);

      logAuditAction(
        db,
        user,
        actorName,
        'RECORD_CREATED',
        'daily_report_autofill',
        `Auto-filled daily reports from registration phone check: ${created} added, ${updated} updated (${totalPeople} total people).`
      );

      toast({
        title: t.dailyReport.autofillSuccessTitle,
        description: t.dailyReport.autofillSuccessDesc
          .replace('{created}', formatNumber(created))
          .replace('{updated}', formatNumber(updated))
          .replace('{total}', formatNumber(totalPeople)),
      });

      onCompleted?.({ created, updated, totalPeople });
      onOpenChange(false);
    } catch {
      toast({
        variant: 'destructive',
        title: t.dailyReport.toastSyncFailureTitle,
        description: t.dailyReport.toastSyncFailureDesc,
      });
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !isApplying && onOpenChange(next)}>
      <DialogContent className="w-[96vw] max-w-4xl max-h-[90vh] flex flex-col p-0 gap-0 overflow-hidden rounded-3xl border border-border bg-card">
        <DialogHeader className="p-5 sm:p-6 pb-4 border-b border-border bg-muted/20 shrink-0">
          <div className="flex flex-wrap items-start justify-between gap-3 pr-6">
            <div className="space-y-1">
              <DialogTitle className="text-lg sm:text-xl font-bold text-foreground flex items-center gap-2">
                <span className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Wand2 className="h-4 w-4" />
                </span>
                <span>{t.dailyReport.autofillTitle}</span>
              </DialogTitle>
              <DialogDescription className="text-xs sm:text-sm text-muted-foreground">
                {t.dailyReport.autofillDesc}
              </DialogDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleAiReview}
              disabled={isCheckingAi || analysis.rows.length === 0}
              className="rounded-xl h-9 px-3 text-xs font-semibold border-primary/25 text-primary hover:bg-primary/5"
            >
              {isCheckingAi ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="mr-1.5 h-3.5 w-3.5" />
              )}
              {isCheckingAi ? t.dailyReport.autofillAiChecking : t.dailyReport.autofillAiBtn}
            </Button>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-2xl border border-border bg-background/70 p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                {t.dailyReport.autofillKpiScanned}
              </p>
              <p className="text-2xl font-black text-foreground tabular-nums mt-0.5">
                {formatNumber(analysis.totalRecordsScanned)}
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                {t.dailyReport.autofillKpiMissing}
              </p>
              <p className="text-2xl font-black text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                {formatNumber(analysis.totalMissingDates)}
              </p>
            </div>
            <div className="rounded-2xl border border-border bg-background/70 p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                {t.dailyReport.autofillKpiSynced}
              </p>
              <p className="text-2xl font-black text-foreground tabular-nums mt-0.5">
                {formatNumber(analysis.totalSyncedDates)}
              </p>
            </div>
            <div className="rounded-2xl border border-amber-500/25 bg-amber-500/5 p-3.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                {t.dailyReport.autofillKpiFlagged}
              </p>
              <p className="text-2xl font-black text-amber-700 dark:text-amber-400 tabular-nums mt-0.5">
                {formatNumber(
                  analysis.totalRepeatPhones +
                    analysis.totalSameDayDuplicates +
                    analysis.totalUnknownPhones
                )}
              </p>
            </div>
          </div>

          {/* Optional AI Review Card (anonymized counts only) */}
          {(aiNote || aiError) && (
            <div
              className={cn(
                'rounded-2xl border p-3.5 text-xs leading-relaxed space-y-1.5',
                aiError
                  ? 'border-destructive/30 bg-destructive/5 text-destructive'
                  : 'border-primary/25 bg-primary/5 text-foreground'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  {t.dailyReport.autofillAiSummaryTitle}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setAiNote(null);
                    setAiError(null);
                  }}
                  className="text-[10px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  {t.dailyReport.abortDeleteBtn}
                </button>
              </div>
              {aiError ? (
                <p>{aiError}</p>
              ) : (
                <div className="space-y-1 whitespace-pre-line">{aiNote}</div>
              )}
            </div>
          )}

          {/* Phone-check Rules Bar */}
          <div className="rounded-2xl border border-border bg-muted/25 p-3.5 grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="flex items-center justify-between gap-2.5 cursor-pointer">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground leading-tight">
                  {t.dailyReport.autofillSkipSameDay}
                </p>
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {formatNumber(analysis.totalSameDayDuplicates)} found
                </p>
              </div>
              <Switch
                checked={excludeSameDayDuplicates}
                onCheckedChange={setExcludeSameDayDuplicates}
              />
            </label>

            <label className="flex items-center justify-between gap-2.5 cursor-pointer md:border-l md:border-border md:pl-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground leading-tight">
                  {t.dailyReport.autofillSkipRepeat}
                </p>
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {formatNumber(analysis.totalRepeatPhones)} found
                </p>
              </div>
              <Switch
                checked={excludeRepeatPhones}
                onCheckedChange={setExcludeRepeatPhones}
              />
            </label>

            <div className="flex items-center justify-between gap-2.5 md:border-l md:border-border md:pl-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground leading-tight">
                  {t.dailyReport.autofillUnknownAs}
                </p>
                <p className="text-[11px] text-muted-foreground tabular-nums">
                  {formatNumber(analysis.totalUnknownPhones)} unknown
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-border bg-background p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setUnknownCarrierTarget('ethio')}
                  className={cn(
                    'px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer',
                    unknownCarrierTarget === 'ethio'
                      ? 'bg-emerald-600 text-white'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  09
                </button>
                <button
                  type="button"
                  onClick={() => setUnknownCarrierTarget('safaricom')}
                  className={cn(
                    'px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer',
                    unknownCarrierTarget === 'safaricom'
                      ? 'bg-orange-500 text-white'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  07
                </button>
              </div>
            </div>
          </div>

          {/* Filter Pills & Bulk Selection */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/30 p-1">
              {(
                [
                  { id: 'missing', label: t.dailyReport.autofillTabMissing, count: analysis.totalMissingDates },
                  { id: 'outdated', label: t.dailyReport.autofillTabOutdated, count: analysis.totalOutdatedDates },
                  { id: 'synced', label: t.dailyReport.autofillTabSynced, count: analysis.totalSyncedDates },
                  { id: 'all', label: t.dailyReport.filterAll, count: analysis.rows.length },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={cn(
                    'px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer tabular-nums',
                    filter === tab.id
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {tab.label} ({formatNumber(tab.count)})
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={selectAllVisible}
                className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
              >
                {t.dailyReport.autofillSelectAll}
              </button>
              <span className="text-border">|</span>
              <button
                type="button"
                onClick={clearSelection}
                className="text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {t.dailyReport.autofillClearAll}
              </button>
            </div>
          </div>

          {/* Date-by-Date Sync List */}
          {visibleRows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border py-12 px-6 text-center space-y-2">
              <CalendarCheck2 className="h-9 w-9 text-emerald-500 mx-auto" />
              <p className="text-sm font-bold text-foreground">
                {t.dailyReport.autofillEmptyTitle}
              </p>
              <p className="text-xs text-muted-foreground">
                {t.dailyReport.autofillEmptyDesc}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleRows.map((row) => {
                const selectable = canSelectRow(row);
                const checked = selectable && selectedDates.has(row.date);
                const isExpanded = expandedDate === row.date;
                const hasMultiExisting =
                  row.status === 'outdated' && row.existingReportIds.length > 1;

                return (
                  <div
                    key={row.date}
                    className={cn(
                      'rounded-2xl border transition-colors overflow-hidden',
                      checked
                        ? 'border-primary/40 bg-primary/[0.03]'
                        : 'border-border bg-background/70'
                    )}
                  >
                    <div className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start sm:items-center gap-3 min-w-0">
                        <Checkbox
                          checked={checked}
                          disabled={!selectable}
                          onCheckedChange={() => toggleDate(row.date)}
                          className="mt-0.5 sm:mt-0"
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-foreground tabular-nums">
                              {formatDate(row.date, {
                                weekday: 'short',
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })}
                            </span>

                            {row.status === 'missing' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[10px] font-bold">
                                <CalendarPlus className="h-3 w-3" />
                                {t.dailyReport.autofillStatusMissing}
                              </span>
                            )}
                            {row.status === 'outdated' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[10px] font-bold tabular-nums">
                                <RefreshCw className="h-3 w-3" />
                                {t.dailyReport.autofillStatusOutdated} (
                                {row.deltaTotal >= 0 ? `+${row.deltaTotal}` : row.deltaTotal})
                              </span>
                            )}
                            {row.status === 'synced' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted text-muted-foreground text-[10px] font-bold">
                                <CheckCircle2 className="h-3 w-3" />
                                {t.dailyReport.autofillStatusSynced}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground tabular-nums">
                            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                              <Phone className="h-3 w-3" />
                              {formatNumber(row.ethioCount)} Ethio
                            </span>
                            <span className="inline-flex items-center gap-1 text-orange-600 dark:text-orange-400 font-semibold">
                              <Smartphone className="h-3 w-3" />
                              {formatNumber(row.safaricomCount)} Safaricom
                            </span>
                            {row.institutionCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-primary font-medium">
                                <Building2 className="h-3 w-3" />
                                {formatNumber(row.institutionCount)}
                                {row.primaryInstitution ? ` (${row.primaryInstitution})` : ''}
                              </span>
                            )}
                            {row.individualCount > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <User className="h-3 w-3" />
                                {formatNumber(row.individualCount)}
                              </span>
                            )}
                            {row.status === 'outdated' && (
                              <span className="text-amber-700 dark:text-amber-400 font-medium">
                                {t.dailyReport.autofillExistingVsRecords
                                  .replace('{existing}', formatNumber(row.existingTotal))
                                  .replace('{records}', formatNumber(row.includedCount))}
                              </span>
                            )}
                            {hasMultiExisting && (
                              <span className="text-amber-700 dark:text-amber-400">
                                ({row.existingReportIds.length} reports exist — edit manually)
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2.5 pl-7 sm:pl-0 shrink-0">
                        {row.flaggedItems.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setExpandedDate(isExpanded ? null : row.date)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 text-[11px] font-semibold hover:bg-amber-500/15 cursor-pointer tabular-nums"
                          >
                            <AlertTriangle className="h-3 w-3" />
                            {formatNumber(row.flaggedItems.length)} flagged
                            {isExpanded ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                          </button>
                        )}
                        <div className="text-right tabular-nums">
                          <p className="text-lg font-black text-foreground leading-none">
                            {formatNumber(row.includedCount)}
                          </p>
                          <p className="text-[10px] font-semibold text-muted-foreground uppercase">
                            {t.dailyReport.colAggregate}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Expandable Flagged Phone Numbers Detail */}
                    {isExpanded && row.flaggedItems.length > 0 && (
                      <div className="border-t border-border bg-muted/25 px-4 py-3 space-y-2">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                          {t.dailyReport.autofillFlaggedDetailsTitle}
                        </p>
                        <div className="space-y-1.5 max-h-48 overflow-y-auto">
                          {row.flaggedItems.map((item) => (
                            <div
                              key={item.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-background border border-border px-3 py-2 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="font-semibold text-foreground">
                                  {item.applicantName}
                                </span>
                                <span className="mx-2 text-muted-foreground">·</span>
                                <span className="font-mono text-[11px] text-muted-foreground">
                                  {item.phone.display}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {item.isSameDayDuplicate && (
                                  <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-400 text-[10px] font-bold">
                                    Same-day duplicate
                                  </span>
                                )}
                                {item.isRepeatPhone && (
                                  <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[10px] font-bold">
                                    Seen before ({item.earlierDate})
                                  </span>
                                )}
                                {item.phone.carrier === 'unknown' && (
                                  <span className="px-2 py-0.5 rounded bg-muted text-muted-foreground text-[10px] font-bold">
                                    Unknown prefix → {unknownCarrierTarget === 'ethio' ? '09' : '07'}
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {analysis.recordsWithoutDate > 0 && (
            <p className="text-[11px] text-muted-foreground text-center tabular-nums">
              {formatNumber(analysis.recordsWithoutDate)} record(s) skipped because no submission date was set.
            </p>
          )}
        </div>

        <DialogFooter className="p-4 sm:p-5 border-t border-border bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-muted-foreground tabular-nums">
            {selectedRows.length > 0 ? (
              <span>
                <strong className="text-foreground">
                  {formatNumber(selectionSummary.totalPeople)}
                </strong>{' '}
                people · {formatNumber(selectionSummary.ethio)} Ethio ·{' '}
                {formatNumber(selectionSummary.safaricom)} Safaricom (
                {formatNumber(selectionSummary.createCount)} new,{' '}
                {formatNumber(selectionSummary.updateCount)} update)
              </span>
            ) : (
              <span>{t.dailyReport.autofillNoneSelected}</span>
            )}
          </div>
          <div className="flex items-center gap-2 justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isApplying}
              className="rounded-xl h-10 px-4 font-semibold text-xs"
            >
              {t.dailyReport.abortDeleteBtn}
            </Button>
            <Button
              type="button"
              onClick={handleApplySync}
              disabled={isApplying || selectedRows.length === 0}
              className="rounded-xl h-10 px-5 font-bold text-xs bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              {isApplying ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <CalendarPlus className="mr-1.5 h-3.5 w-3.5" />
              )}
              {t.dailyReport.autofillApplyBtn.replace('{count}', formatNumber(selectedRows.length))}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
