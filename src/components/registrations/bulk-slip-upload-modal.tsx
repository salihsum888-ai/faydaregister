'use client';

import { useState, useRef, useMemo, useCallback, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Layers,
  Upload,
  Loader2,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Trash2,
  RotateCcw,
  Pause,
  Play,
  Building2,
  Save,
  X,
  ZoomIn,
} from 'lucide-react';
import { Registration, RegistrationStatus, UserProfile } from '@/lib/types';
import {
  ExtractedFaydaSlip,
  ACCEPTED_SLIP_IMAGE_TYPES,
  MAX_RAW_SLIP_BYTES,
  prepareSlipImageForOcr,
  formatSlipDetailsNote,
} from '@/lib/fayda-slip';
import { useFirestore, useUser, useDoc, useCollection, useMemoFirebase } from '@/firebase';
import { doc, collection, query, where, limit, setDoc } from 'firebase/firestore';
import { logAuditAction } from '@/lib/audit';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import { useTranslation } from '@/i18n/language-provider';

const MAX_BATCH_FILES = 50;
const SCAN_CONCURRENCY = 2;
const RETRY_DELAY_MS = 2200;

type ScanItemStatus = 'queued' | 'scanning' | 'ready' | 'error' | 'saved';

interface BulkSlipItem {
  localId: string;
  fileName: string;
  previewUrl: string | null;
  status: ScanItemStatus;
  errorMsg?: string;
  selected: boolean;
  applicantName: string;
  rid: string;
  submissionDate: string;
  phone: string;
  officer: string;
  location: string;
  remarks: string;
}

interface BulkSlipUploadModalProps {
  trigger?: React.ReactNode;
  defaultIsSchool?: boolean;
  defaultSchoolName?: string;
  existingSchools?: string[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

function getTodayDateString(): string {
  return new Date().toISOString().split('T')[0];
}

function isPhoneValid(phone: string): boolean {
  const trimmed = phone.trim();
  return /^\+?[\d\s\-()]{6,20}$/.test(trimmed) && trimmed.replace(/\D/g, '').length >= 6;
}

function isRowValid(item: BulkSlipItem, requireInstitution: boolean, institutionName: string): boolean {
  if (item.applicantName.trim().length < 2) return false;
  if (!/^\d{29}$/.test(item.rid.trim())) return false;
  if (!item.submissionDate.trim()) return false;
  if (!isPhoneValid(item.phone)) return false;
  if (!item.location.trim()) return false;
  if (requireInstitution && institutionName.trim().length < 2) return false;
  return true;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function BulkSlipUploadModal({
  trigger,
  defaultIsSchool = false,
  defaultSchoolName = '',
  existingSchools,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
}: BulkSlipUploadModalProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) setInternalOpen(next);
      controlledOnOpenChange?.(next);
    },
    [isControlled, controlledOnOpenChange]
  );

  const db = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();
  const { t } = useTranslation();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cancelQueueRef = useRef(false);
  const activeRunIdRef = useRef(0);
  const itemsRef = useRef<BulkSlipItem[]>([]);

  const [items, setItems] = useState<BulkSlipItem[]>([]);
  const [isDragActive, setIsDragActive] = useState(false);
  const [isScanningBatch, setIsScanningBatch] = useState(false);
  const [isSavingBatch, setIsSavingBatch] = useState(false);
  const [previewZoomItem, setPreviewZoomItem] = useState<BulkSlipItem | null>(null);

  // Batch-level defaults
  const [isSchoolBatch, setIsSchoolBatch] = useState(defaultIsSchool);
  const [batchSchoolName, setBatchSchoolName] = useState(defaultSchoolName);
  const [batchStatus, setBatchStatus] = useState<RegistrationStatus>('Pending Review');
  const [batchOfficer, setBatchOfficer] = useState('');
  const [batchLocation, setBatchLocation] = useState('');

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const userProfileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid]);
  const { data: profile } = useDoc<UserProfile>(userProfileRef);

  // Reset batch defaults when modal opens
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setIsSchoolBatch(Boolean(defaultIsSchool || defaultSchoolName.trim()));
      setBatchSchoolName(defaultSchoolName || '');
      if (profile?.fullName && !batchOfficer) {
        setBatchOfficer(profile.fullName);
      }
    }
    if (!open && wasOpenRef.current) {
      cancelQueueRef.current = true;
      setIsScanningBatch(false);
    }
    wasOpenRef.current = open;
  }, [open, defaultIsSchool, defaultSchoolName, profile?.fullName, batchOfficer]);

  // Existing registrations for live duplicate RID check & school suggestions
  const existingQuery = useMemoFirebase(() => {
    if (!db || !user || !open) return null;
    if (profile?.role === 'admin') {
      return query(collection(db, 'registrations'), limit(5000));
    }
    return query(
      collection(db, 'registrations'),
      where('assignedReviewerId', '==', user.uid),
      limit(5000)
    );
  }, [db, user, open, profile?.role]);
  const { data: existingRegistrations } = useCollection<Registration>(existingQuery);

  const existingRidMap = useMemo(() => {
    const map = new Map<string, Registration>();
    (existingRegistrations || []).forEach((reg) => {
      const cleanId = (reg.id || '').trim();
      if (cleanId) map.set(cleanId, reg);
    });
    return map;
  }, [existingRegistrations]);

  const availableSchools = useMemo(() => {
    const names = new Set<string>();
    (existingSchools || []).forEach((s) => {
      if (s && s.trim()) names.add(s.trim());
    });
    (existingRegistrations || []).forEach((reg) => {
      const inst = (reg.institutionName || reg.schoolName || '').trim();
      if (inst) names.add(inst);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [existingSchools, existingRegistrations]);

  const filteredSchoolSuggestions = useMemo(() => {
    if (availableSchools.length === 0) return [];
    const q = batchSchoolName.trim().toLowerCase();
    if (!q) return availableSchools.slice(0, 6);
    return availableSchools.filter((s) => s.toLowerCase().includes(q)).slice(0, 6);
  }, [availableSchools, batchSchoolName]);

  // Count RID occurrences inside current batch to catch accidental duplicate uploads
  const batchRidCounts = useMemo(() => {
    const counts = new Map<string, number>();
    items.forEach((item) => {
      if (item.status === 'saved') return;
      const clean = item.rid.trim();
      if (clean.length === 29) {
        counts.set(clean, (counts.get(clean) || 0) + 1);
      }
    });
    return counts;
  }, [items]);

  const updateItem = useCallback((localId: string, patch: Partial<BulkSlipItem>) => {
    setItems((prev) => prev.map((it) => (it.localId === localId ? { ...it, ...patch } : it)));
  }, []);

  const callExtractApiWithRetry = useCallback(
    async (imageDataUrl: string, idToken: string): Promise<ExtractedFaydaSlip> => {
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await fetch('/api/extract-fayda', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ imageDataUrl }),
        });

        const payload = await res.json().catch(() => null);
        if (res.ok && payload?.data) {
          return payload.data as ExtractedFaydaSlip;
        }

        // Backoff once on rate limit (429)
        if (res.status === 429 && attempt === 0 && !cancelQueueRef.current) {
          await delay(RETRY_DELAY_MS);
          continue;
        }

        throw new Error(payload?.error || t.registrationModal.scanFailed);
      }
      throw new Error(t.registrationModal.scanFailed);
    },
    [t]
  );

  const runScanQueue = useCallback(
    async (queueItems: Array<{ localId: string; file?: File; dataUrl?: string }>) => {
      if (!user || queueItems.length === 0) return;

      const runId = ++activeRunIdRef.current;
      cancelQueueRef.current = false;
      setIsScanningBatch(true);

      let idToken = '';
      try {
        idToken = await user.getIdToken();
      } catch {
        setIsScanningBatch(false);
        toast({
          variant: 'destructive',
          title: t.registrationModal.scanAuthRequired,
        });
        return;
      }

      let cursor = 0;

      const worker = async () => {
        while (cursor < queueItems.length) {
          if (cancelQueueRef.current || activeRunIdRef.current !== runId) break;
          const idx = cursor++;
          const job = queueItems[idx];
          if (!job) break;

          updateItem(job.localId, { status: 'scanning', errorMsg: undefined });

          try {
            let imageDataUrl = job.dataUrl || null;
            if (!imageDataUrl && job.file) {
              imageDataUrl = await prepareSlipImageForOcr(job.file);
              updateItem(job.localId, { previewUrl: imageDataUrl });
            }
            if (!imageDataUrl) {
              throw new Error(t.registrationModal.scanFailed);
            }

            if (cancelQueueRef.current || activeRunIdRef.current !== runId) break;

            const extracted = await callExtractApiWithRetry(imageDataUrl, idToken);
            if (activeRunIdRef.current !== runId) break;

            const extraNote = formatSlipDetailsNote(extracted);
            const fallbackOfficer = batchOfficer.trim() || profile?.fullName || '';
            const fallbackLocation = batchLocation.trim();

            const nextRid = extracted.registrationNumber || '';
            const isDupExisting = Boolean(nextRid && existingRidMap.has(nextRid));

            updateItem(job.localId, {
              status: 'ready',
              errorMsg: undefined,
              applicantName: extracted.fullNameEnglish || '',
              rid: nextRid,
              submissionDate: extracted.registrationDate || getTodayDateString(),
              phone: extracted.phone || '',
              officer: extracted.regOfficer || fallbackOfficer,
              location: extracted.regCenter || fallbackLocation,
              remarks: extraNote || '',
              selected: !isDupExisting,
            });
          } catch (err) {
            if (activeRunIdRef.current !== runId) break;
            const message = err instanceof Error ? err.message : t.registrationModal.scanFailed;
            updateItem(job.localId, {
              status: 'error',
              errorMsg: message,
              selected: false,
            });
          }
        }
      };

      const workers = Array.from(
        { length: Math.min(SCAN_CONCURRENCY, queueItems.length) },
        () => worker()
      );
      await Promise.all(workers);

      if (activeRunIdRef.current === runId) {
        setIsScanningBatch(false);
      }
    },
    [
      user,
      batchOfficer,
      batchLocation,
      profile?.fullName,
      existingRidMap,
      callExtractApiWithRetry,
      toast,
      t,
      updateItem,
    ]
  );

  const enqueueFiles = useCallback(
    (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const remainingSlots = MAX_BATCH_FILES - itemsRef.current.length;
      if (remainingSlots <= 0) {
        toast({
          variant: 'destructive',
          title: t.registrationModal.bulkLimitReachedTitle,
          description: t.registrationModal.bulkLimitReachedDesc.replace(
            '{max}',
            String(MAX_BATCH_FILES)
          ),
        });
        return;
      }

      const accepted: Array<{ item: BulkSlipItem; file: File }> = [];
      let skippedCount = 0;

      for (const file of files) {
        if (accepted.length >= remainingSlots) {
          skippedCount++;
          continue;
        }
        if (!ACCEPTED_SLIP_IMAGE_TYPES.has(file.type) || file.size > MAX_RAW_SLIP_BYTES) {
          skippedCount++;
          continue;
        }
        const localId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
        accepted.push({
          file,
          item: {
            localId,
            fileName: file.name,
            previewUrl: null,
            status: 'queued',
            selected: false,
            applicantName: '',
            rid: '',
            submissionDate: getTodayDateString(),
            phone: '',
            officer: batchOfficer.trim() || profile?.fullName || '',
            location: batchLocation.trim(),
            remarks: '',
          },
        });
      }

      if (skippedCount > 0) {
        toast({
          variant: 'destructive',
          title: t.registrationModal.bulkSomeSkippedTitle,
          description: t.registrationModal.bulkSomeSkippedDesc.replace(
            '{count}',
            String(skippedCount)
          ),
        });
      }

      if (accepted.length === 0) return;

      setItems((prev) => [...prev, ...accepted.map((a) => a.item)]);
      void runScanQueue(accepted.map((a) => ({ localId: a.item.localId, file: a.file })));
    },
    [batchOfficer, batchLocation, profile?.fullName, runScanQueue, toast, t]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      enqueueFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      enqueueFiles(e.dataTransfer.files);
    }
  };

  const handlePauseScanning = () => {
    cancelQueueRef.current = true;
    setIsScanningBatch(false);
  };

  const handleRetryItem = (item: BulkSlipItem) => {
    if (!item.previewUrl) return;
    void runScanQueue([{ localId: item.localId, dataUrl: item.previewUrl }]);
  };

  const handleRetryAllFailed = () => {
    const failed = items.filter((it) => (it.status === 'error' || it.status === 'queued') && it.previewUrl);
    if (failed.length === 0) return;
    void runScanQueue(failed.map((it) => ({ localId: it.localId, dataUrl: it.previewUrl || undefined })));
  };

  const handleRemoveItem = (localId: string) => {
    setItems((prev) => prev.filter((it) => it.localId !== localId));
  };

  const handleClearFinishedOrAll = () => {
    if (isScanningBatch) {
      handlePauseScanning();
    }
    setItems([]);
  };

  const stats = useMemo(() => {
    let scanned = 0;
    let ready = 0;
    let saved = 0;
    let errors = 0;
    let selectedValid = 0;

    items.forEach((item) => {
      if (item.status === 'ready') {
        scanned++;
        ready++;
        const dupExisting = Boolean(item.rid && existingRidMap.has(item.rid.trim()));
        const dupBatch = Boolean(
          item.rid.trim().length === 29 && (batchRidCounts.get(item.rid.trim()) || 0) > 1
        );
        const valid = isRowValid(item, isSchoolBatch, batchSchoolName);
        if (item.selected && valid && !dupExisting && !dupBatch) {
          selectedValid++;
        }
      } else if (item.status === 'saved') {
        scanned++;
        saved++;
      } else if (item.status === 'error') {
        scanned++;
        errors++;
      }
    });

    return {
      total: items.length,
      scanned,
      ready,
      saved,
      errors,
      selectedValid,
    };
  }, [items, existingRidMap, batchRidCounts, isSchoolBatch, batchSchoolName]);

  const handleSelectAllReady = () => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.status !== 'ready') return item;
        const dupExisting = Boolean(item.rid && existingRidMap.has(item.rid.trim()));
        const dupBatch = Boolean(
          item.rid.trim().length === 29 && (batchRidCounts.get(item.rid.trim()) || 0) > 1
        );
        const valid = isRowValid(item, isSchoolBatch, batchSchoolName);
        return {
          ...item,
          selected: valid && !dupExisting && !dupBatch,
        };
      })
    );
  };

  const handleDeselectAll = () => {
    setItems((prev) => prev.map((item) => (item.status === 'ready' ? { ...item, selected: false } : item)));
  };

  const handleSaveSelected = async () => {
    if (!db || !user) return;

    if (isSchoolBatch && batchSchoolName.trim().length < 2) {
      toast({
        variant: 'destructive',
        title: t.registrationModal.valInstReq,
      });
      return;
    }

    const toSave = items.filter((item) => {
      if (item.status !== 'ready' || !item.selected) return false;
      const cleanRid = item.rid.trim();
      const dupExisting = Boolean(cleanRid && existingRidMap.has(cleanRid));
      const dupBatch = Boolean(cleanRid.length === 29 && (batchRidCounts.get(cleanRid) || 0) > 1);
      return isRowValid(item, isSchoolBatch, batchSchoolName) && !dupExisting && !dupBatch;
    });

    if (toSave.length === 0) {
      toast({
        variant: 'destructive',
        title: t.registrationModal.bulkNoValidSelected,
      });
      return;
    }

    setIsSavingBatch(true);
    const cleanedSchoolName = isSchoolBatch ? batchSchoolName.trim() : '';
    const actorName = profile?.fullName || user.displayName || user.email?.split('@')[0] || 'Official';
    let savedCount = 0;
    let failedCount = 0;

    for (const item of toSave) {
      const normalizedId = item.rid.replace(/\D/g, '').trim();
      const parsedDate = new Date(item.submissionDate);
      const isoDate = !Number.isNaN(parsedDate.getTime())
        ? parsedDate.toISOString()
        : new Date().toISOString();

      const payload = {
        id: normalizedId,
        applicantName: item.applicantName.trim(),
        phone: item.phone.trim(),
        status: batchStatus,
        officer: (item.officer || batchOfficer || actorName).trim(),
        location: (item.location || batchLocation).trim(),
        remarks: item.remarks.trim(),
        isSchoolRegistration: Boolean(cleanedSchoolName),
        schoolName: cleanedSchoolName,
        isInstitutionRegistration: Boolean(cleanedSchoolName),
        institutionName: cleanedSchoolName,
        rejectionReason: '',
        submissionDate: isoDate,
        updatedAt: new Date().toISOString(),
        assignedReviewerId: user.uid,
        requiredFieldsFilled: true,
        attachmentsIncluded: false,
      };

      try {
        await setDoc(doc(db, 'registrations', normalizedId), payload, { merge: true });
        logAuditAction(
          db,
          user,
          actorName,
          'RECORD_CREATED',
          normalizedId,
          `Bulk AI Scan: Created registration for ${payload.applicantName}${cleanedSchoolName ? ` (Institution: ${cleanedSchoolName})` : ''}.`
        );
        updateItem(item.localId, { status: 'saved', selected: false });
        savedCount++;
      } catch {
        failedCount++;
      }
    }

    setIsSavingBatch(false);

    if (savedCount > 0) {
      toast({
        title: t.registrationModal.bulkSavedToastTitle.replace('{count}', String(savedCount)),
        description:
          failedCount > 0
            ? t.registrationModal.bulkSavedPartialDesc.replace('{failed}', String(failedCount))
            : t.registrationModal.bulkSavedToastDesc,
      });
    } else if (failedCount > 0) {
      toast({
        variant: 'destructive',
        title: t.registrationModal.bulkSaveFailedTitle,
      });
    }
  };

  const progressPct = stats.total > 0 ? Math.round((stats.scanned / stats.total) * 100) : 0;
  const hasRetryable = items.some((it) => (it.status === 'error' || it.status === 'queued') && it.previewUrl);

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        {trigger !== undefined ? (
          <DialogTrigger asChild>{trigger}</DialogTrigger>
        ) : !isControlled ? (
          <DialogTrigger asChild>
            <Button
              type="button"
              variant="outline"
              className="border-primary/30 text-primary hover:bg-primary/10 font-bold text-xs h-11 px-4 rounded-xl gap-1.5 bg-background"
            >
              <Layers className="h-4 w-4" />
              {t.registrationModal.bulkOpenBtn}
            </Button>
          </DialogTrigger>
        ) : null}

        <DialogContent className="w-[calc(100%-1rem)] sm:max-w-[1040px] max-h-[92dvh] p-0 flex flex-col overflow-hidden rounded-2xl border border-white/60 dark:border-white/10 shadow-2xl glass-card-surface">
          <DialogHeader className="px-5 py-4 border-b border-white/60 dark:border-white/10 bg-white/40 dark:bg-white/[0.03] shrink-0">
            <DialogTitle className="text-lg font-bold text-foreground flex items-center gap-2.5 pr-6">
              <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Layers className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="truncate">{t.registrationModal.bulkModalTitle}</div>
                <p className="text-[11px] font-normal text-muted-foreground mt-0.5">
                  {t.registrationModal.bulkModalSubtitle.replace('{max}', String(MAX_BATCH_FILES))}
                </p>
              </div>
            </DialogTitle>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {/* Upload Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragActive(true);
              }}
              onDragLeave={() => setIsDragActive(false)}
              onDrop={handleDrop}
              className={cn(
                'rounded-2xl border-2 border-dashed p-5 text-center transition-all bg-primary/[0.03] dark:bg-primary/[0.06]',
                isDragActive
                  ? 'border-primary bg-primary/10'
                  : 'border-primary/30 hover:border-primary/60'
              )}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileChange}
                className="sr-only"
              />
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 text-left">
                  <div className="h-11 w-11 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center shrink-0 shadow-md shadow-primary/20">
                    <Upload className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-foreground">
                      {t.registrationModal.bulkDropTitle}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {t.registrationModal.bulkDropDesc}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {isScanningBatch ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handlePauseScanning}
                      className="h-10 px-4 text-xs font-bold gap-1.5"
                    >
                      <Pause className="h-4 w-4" />
                      {t.registrationModal.bulkPauseBtn}
                    </Button>
                  ) : hasRetryable ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleRetryAllFailed}
                      className="h-10 px-4 text-xs font-bold gap-1.5"
                    >
                      <Play className="h-4 w-4" />
                      {t.registrationModal.bulkRetryFailedBtn}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={items.length >= MAX_BATCH_FILES || isSavingBatch}
                    className="h-10 px-4 text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5"
                  >
                    <Upload className="h-4 w-4" />
                    {t.registrationModal.bulkSelectFilesBtn}
                  </Button>
                </div>
              </div>

              {stats.total > 0 && (
                <div className="mt-4 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold">
                    <span className="text-foreground">
                      {t.registrationModal.bulkProgressLabel
                        .replace('{done}', String(stats.scanned))
                        .replace('{total}', String(stats.total))}
                    </span>
                    <div className="flex items-center gap-3 text-muted-foreground">
                      <span className="text-emerald-600 dark:text-emerald-400">
                        {stats.ready} {t.registrationModal.bulkStatusReady}
                      </span>
                      {stats.saved > 0 && (
                        <span className="text-primary">
                          {stats.saved} {t.registrationModal.bulkStatusSaved}
                        </span>
                      )}
                      {stats.errors > 0 && (
                        <span className="text-destructive">
                          {stats.errors} {t.registrationModal.bulkStatusError}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-200/80 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-primary transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Batch Default Settings */}
            <div className="rounded-2xl glass-subpanel p-4 border border-white/70 dark:border-white/10 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Building2 className="h-4 w-4 text-primary shrink-0" />
                  <div>
                    <Label className="text-xs font-bold text-foreground">
                      {t.registrationModal.institutionToggleLabel}
                    </Label>
                    <p className="text-[11px] text-muted-foreground">
                      {t.registrationModal.bulkInstitutionHint}
                    </p>
                  </div>
                </div>
                <Switch
                  checked={isSchoolBatch}
                  onCheckedChange={(checked) => {
                    setIsSchoolBatch(checked);
                    if (!checked) setBatchSchoolName('');
                  }}
                />
              </div>

              {isSchoolBatch && (
                <div className="space-y-2 pt-2 border-t border-white/60 dark:border-white/10">
                  <Input
                    value={batchSchoolName}
                    onChange={(e) => setBatchSchoolName(e.target.value)}
                    placeholder={t.registrationModal.institutionNamePlaceholder}
                    className="h-10 text-xs bg-background border-primary/30"
                  />
                  {filteredSchoolSuggestions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {filteredSchoolSuggestions.map((school) => (
                        <button
                          key={school}
                          type="button"
                          onClick={() => setBatchSchoolName(school)}
                          className={cn(
                            'px-2.5 py-1 rounded-lg text-[10px] font-semibold transition-all cursor-pointer',
                            batchSchoolName.trim().toLowerCase() === school.toLowerCase()
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-white/70 dark:bg-white/[0.06] text-foreground border border-border hover:bg-primary/10'
                          )}
                        >
                          {school}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-white/60 dark:border-white/10">
                <div className="space-y-1">
                  <Label className="text-[10px] font-bold uppercase text-muted-foreground tracking-wider">
                    {t.registrationModal.statusLabel}
                  </Label>
                  <Select
                    value={batchStatus}
                    onValueChange={(v) => setBatchStatus(v as RegistrationStatus)}
                  >
                    <SelectTrigger className="h-9 text-xs bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Pending Review">{t.common.status['Pending Review']}</SelectItem>
                      <SelectItem value="Processing">{t.common.status.Processing}</SelectItem>
                      <SelectItem value="Processed">{t.common.status.Processed}</SelectItem>
                      <SelectItem value="Rejected">{t.common.status.Rejected}</SelectItem>
                      <SelectItem value="Failed">{t.common.status.Failed}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] font-bold uppercase text-muted-foreground tracking-wider">
                    {t.registrationModal.bulkDefaultOfficer}
                  </Label>
                  <Input
                    value={batchOfficer}
                    onChange={(e) => setBatchOfficer(e.target.value)}
                    placeholder={t.registrationModal.officerPlaceholder}
                    className="h-9 text-xs bg-background"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[10px] font-bold uppercase text-muted-foreground tracking-wider">
                    {t.registrationModal.bulkDefaultLocation}
                  </Label>
                  <Input
                    value={batchLocation}
                    onChange={(e) => setBatchLocation(e.target.value)}
                    placeholder={t.registrationModal.locationPlaceholder}
                    className="h-9 text-xs bg-background"
                  />
                </div>
              </div>
            </div>

            {/* Review Queue */}
            {items.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleSelectAllReady}
                      className="h-8 text-[11px] font-semibold"
                    >
                      {t.registrationModal.bulkSelectReadyBtn}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleDeselectAll}
                      className="h-8 text-[11px] font-semibold text-muted-foreground"
                    >
                      {t.registrationModal.bulkDeselectAllBtn}
                    </Button>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={handleClearFinishedOrAll}
                    disabled={isSavingBatch}
                    className="h-8 text-[11px] font-semibold text-destructive hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5 mr-1" />
                    {t.registrationModal.bulkClearBtn}
                  </Button>
                </div>

                <div className="space-y-2.5">
                  {items.map((item, idx) => {
                    const cleanRid = item.rid.trim();
                    const existingDup = cleanRid ? existingRidMap.get(cleanRid) : undefined;
                    const batchDup = Boolean(
                      item.status !== 'saved' &&
                        cleanRid.length === 29 &&
                        (batchRidCounts.get(cleanRid) || 0) > 1
                    );
                    const rowValid = isRowValid(item, isSchoolBatch, batchSchoolName);
                    const isReady = item.status === 'ready';
                    const canToggle = isReady && !existingDup && !batchDup && rowValid;

                    return (
                      <div
                        key={item.localId}
                        className={cn(
                          'rounded-xl border p-3 transition-all bg-background/85',
                          item.status === 'saved'
                            ? 'border-emerald-500/30 bg-emerald-500/[0.04]'
                            : item.status === 'error'
                            ? 'border-destructive/30 bg-destructive/[0.03]'
                            : existingDup || batchDup
                            ? 'border-amber-500/40 bg-amber-500/[0.04]'
                            : isReady && !rowValid
                            ? 'border-amber-500/30'
                            : 'border-border'
                        )}
                      >
                        <div className="flex items-start gap-3">
                          <div className="flex flex-col items-center gap-2 pt-0.5 shrink-0">
                            <Checkbox
                              checked={item.selected}
                              disabled={!canToggle}
                              onCheckedChange={(checked) =>
                                updateItem(item.localId, { selected: Boolean(checked) })
                              }
                            />
                            <span className="text-[10px] font-bold text-muted-foreground">
                              #{idx + 1}
                            </span>
                          </div>

                          {/* Thumbnail */}
                          <button
                            type="button"
                            onClick={() => item.previewUrl && setPreviewZoomItem(item)}
                            className="relative h-14 w-12 rounded-lg overflow-hidden border border-border bg-white shrink-0 group cursor-pointer"
                            title={item.fileName}
                          >
                            {item.previewUrl ? (
                              <>
                                <img
                                  src={item.previewUrl}
                                  alt={item.fileName}
                                  className="h-full w-full object-cover"
                                />
                                <span className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                                  <ZoomIn className="h-3.5 w-3.5" />
                                </span>
                              </>
                            ) : (
                              <div className="h-full w-full flex items-center justify-center text-muted-foreground">
                                {item.status === 'scanning' ? (
                                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                                ) : (
                                  <Upload className="h-3.5 w-3.5" />
                                )}
                              </div>
                            )}
                          </button>

                          {/* Body */}
                          <div className="flex-1 min-w-0 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-[11px] font-bold text-foreground truncate max-w-[180px]">
                                  {item.fileName}
                                </span>
                                {item.status === 'queued' && (
                                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-white/10 text-muted-foreground">
                                    {t.registrationModal.bulkStatusQueued}
                                  </span>
                                )}
                                {item.status === 'scanning' && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-primary/10 text-primary">
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                    {t.registrationModal.bulkStatusScanning}
                                  </span>
                                )}
                                {item.status === 'ready' && rowValid && !existingDup && !batchDup && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                                    <CheckCircle2 className="h-3 w-3" />
                                    {t.registrationModal.bulkStatusReady}
                                  </span>
                                )}
                                {item.status === 'ready' && (!rowValid || existingDup || batchDup) && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                    <AlertTriangle className="h-3 w-3" />
                                    {existingDup
                                      ? t.registrationModal.bulkStatusDuplicate
                                      : batchDup
                                      ? t.registrationModal.bulkStatusBatchDup
                                      : t.registrationModal.bulkStatusNeedsFix}
                                  </span>
                                )}
                                {item.status === 'saved' && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                                    <CheckCircle2 className="h-3 w-3" />
                                    {t.registrationModal.bulkStatusSaved}
                                  </span>
                                )}
                                {item.status === 'error' && (
                                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-md bg-destructive/15 text-destructive">
                                    <AlertCircle className="h-3 w-3" />
                                    {t.registrationModal.bulkStatusError}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {item.status === 'error' && item.previewUrl && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => handleRetryItem(item)}
                                    disabled={isScanningBatch}
                                    className="h-7 px-2 text-[10px] font-bold text-primary"
                                  >
                                    <RotateCcw className="h-3 w-3 mr-1" />
                                    {t.registrationModal.bulkRetryBtn}
                                  </Button>
                                )}
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleRemoveItem(item.localId)}
                                  disabled={isSavingBatch}
                                  className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                                  aria-label={t.common.delete}
                                >
                                  <X className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </div>

                            {item.status === 'error' && item.errorMsg && (
                              <p className="text-[11px] text-destructive">{item.errorMsg}</p>
                            )}

                            {(item.status === 'ready' || item.status === 'saved') && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
                                <Input
                                  value={item.applicantName}
                                  disabled={item.status === 'saved'}
                                  onChange={(e) =>
                                    updateItem(item.localId, { applicantName: e.target.value })
                                  }
                                  placeholder={t.registrationModal.fullNamePlaceholder}
                                  className="h-8 text-xs lg:col-span-2"
                                />
                                <div className="relative lg:col-span-2">
                                  <Input
                                    value={item.rid}
                                    disabled={item.status === 'saved'}
                                    onChange={(e) =>
                                      updateItem(item.localId, {
                                        rid: e.target.value.replace(/\D/g, '').slice(0, 29),
                                      })
                                    }
                                    placeholder={t.registrationModal.ridPlaceholder}
                                    className={cn(
                                      'h-8 text-[11px] font-mono pr-11',
                                      item.rid.length > 0 && item.rid.length !== 29
                                        ? 'border-amber-500'
                                        : ''
                                    )}
                                  />
                                  <span
                                    className={cn(
                                      'absolute right-2 top-1/2 -translate-y-1/2 text-[9px] font-bold',
                                      item.rid.length === 29
                                        ? 'text-emerald-600'
                                        : 'text-muted-foreground'
                                    )}
                                  >
                                    {item.rid.length}/29
                                  </span>
                                </div>
                                <Input
                                  value={item.phone}
                                  disabled={item.status === 'saved'}
                                  onChange={(e) =>
                                    updateItem(item.localId, { phone: e.target.value })
                                  }
                                  placeholder={t.registrationModal.phonePlaceholder}
                                  className="h-8 text-xs"
                                />
                                <Input
                                  type="date"
                                  value={item.submissionDate}
                                  disabled={item.status === 'saved'}
                                  onChange={(e) =>
                                    updateItem(item.localId, { submissionDate: e.target.value })
                                  }
                                  className="h-8 text-[11px]"
                                />
                                <Input
                                  value={item.location}
                                  disabled={item.status === 'saved'}
                                  onChange={(e) =>
                                    updateItem(item.localId, { location: e.target.value })
                                  }
                                  placeholder={t.registrationModal.locationPlaceholder}
                                  className="h-8 text-xs lg:col-span-2"
                                />
                                <Input
                                  value={item.officer}
                                  disabled={item.status === 'saved'}
                                  onChange={(e) =>
                                    updateItem(item.localId, { officer: e.target.value })
                                  }
                                  placeholder={t.registrationModal.officerPlaceholder}
                                  className="h-8 text-xs"
                                />
                                <Input
                                  value={item.remarks}
                                  disabled={item.status === 'saved'}
                                  onChange={(e) =>
                                    updateItem(item.localId, { remarks: e.target.value })
                                  }
                                  placeholder={t.registrationModal.remarksPlaceholder}
                                  className="h-8 text-xs lg:col-span-3"
                                />
                              </div>
                            )}

                            {existingDup && item.status !== 'saved' && (
                              <p className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                {t.registrationModal.duplicateWarning
                                  .replace('{name}', existingDup.applicantName)
                                  .replace(
                                    '{status}',
                                    t.common.status[existingDup.status] || existingDup.status
                                  )}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Sticky Footer */}
          <div className="px-5 py-3.5 border-t border-white/60 dark:border-white/10 bg-white/50 dark:bg-white/[0.03] flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
            <p className="text-[11px] font-medium text-muted-foreground">
              {stats.selectedValid > 0
                ? t.registrationModal.bulkReadyToSaveCount.replace(
                    '{count}',
                    String(stats.selectedValid)
                  )
                : t.registrationModal.bulkFooterHint}
            </p>
            <div className="flex items-center gap-2.5 w-full sm:w-auto">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
                disabled={isSavingBatch}
                className="flex-1 sm:flex-none h-10 px-5 text-xs font-bold"
              >
                {t.registrationModal.discardBtn}
              </Button>
              <Button
                type="button"
                onClick={handleSaveSelected}
                disabled={isSavingBatch || isScanningBatch || stats.selectedValid === 0}
                className="flex-1 sm:flex-none h-10 px-5 text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5"
              >
                {isSavingBatch ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                {t.registrationModal.bulkSaveSelectedBtn.replace(
                  '{count}',
                  String(stats.selectedValid)
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Slip Zoom Preview Dialog */}
      <Dialog
        open={Boolean(previewZoomItem)}
        onOpenChange={(next) => !next && setPreviewZoomItem(null)}
      >
        <DialogContent className="w-[calc(100%-1.5rem)] sm:max-w-[700px] p-4 rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold truncate pr-6">
              {previewZoomItem?.fileName}
            </DialogTitle>
          </DialogHeader>
          {previewZoomItem?.previewUrl && (
            <div className="max-h-[75dvh] overflow-auto rounded-xl border border-border bg-white p-2 flex items-center justify-center">
              <img
                src={previewZoomItem.previewUrl}
                alt={previewZoomItem.fileName}
                className="max-w-full h-auto object-contain"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
