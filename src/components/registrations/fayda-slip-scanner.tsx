'use client';

import { useState, useRef, useCallback } from 'react';
import {
  ScanLine,
  Upload,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
  ClipboardPaste,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  ExtractedFaydaSlip,
  ACCEPTED_SLIP_IMAGE_TYPES as ACCEPTED_TYPES,
  MAX_RAW_SLIP_BYTES as MAX_RAW_FILE_BYTES,
  prepareSlipImageForOcr as prepareImageForOcr,
} from '@/lib/fayda-slip';
import { useUser } from '@/firebase';
import { useTranslation } from '@/i18n/language-provider';

interface FaydaSlipScannerProps {
  onExtracted: (data: ExtractedFaydaSlip) => void;
  disabled?: boolean;
  className?: string;
}

export function FaydaSlipScanner({ onExtracted, disabled = false, className }: FaydaSlipScannerProps) {
  const { user } = useUser();
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [filledCount, setFilledCount] = useState<number | null>(null);
  const [ridWarning, setRidWarning] = useState(false);

  const processFile = useCallback(
    async (file: File) => {
      setErrorMsg(null);
      setFilledCount(null);
      setRidWarning(false);

      if (!ACCEPTED_TYPES.has(file.type)) {
        setErrorMsg(t.registrationModal.scanInvalidType);
        return;
      }
      if (file.size > MAX_RAW_FILE_BYTES) {
        setErrorMsg(t.registrationModal.scanFileTooLarge);
        return;
      }
      if (!user) {
        setErrorMsg(t.registrationModal.scanAuthRequired);
        return;
      }

      setIsScanning(true);
      try {
        const imageDataUrl = await prepareImageForOcr(file);
        setPreviewUrl(imageDataUrl);

        const idToken = await user.getIdToken();
        const res = await fetch('/api/extract-fayda', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ imageDataUrl }),
        });

        const payload = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(payload?.error || t.registrationModal.scanFailed);
        }

        const extracted = payload?.data as ExtractedFaydaSlip | undefined;
        if (!extracted) {
          throw new Error(t.registrationModal.scanFailed);
        }

        let count = 0;
        if (extracted.registrationNumber) count++;
        if (extracted.fullNameEnglish) count++;
        if (extracted.phone) count++;
        if (extracted.registrationDate) count++;
        if (extracted.regOfficer) count++;
        if (extracted.regCenter) count++;
        if (
          extracted.fullNameAmharic ||
          extracted.dateOfBirth ||
          extracted.gender ||
          extracted.nationality
        ) {
          count++;
        }

        setFilledCount(count);
        setRidWarning(
          Boolean(extracted.registrationNumber && extracted.registrationNumber.length !== 29)
        );
        onExtracted(extracted);
      } catch (err) {
        const message = err instanceof Error ? err.message : t.registrationModal.scanFailed;
        setErrorMsg(message);
      } finally {
        setIsScanning(false);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      }
    },
    [onExtracted, t, user]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragActive(false);
    if (disabled || isScanning) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handlePasteFromClipboard = async () => {
    if (disabled || isScanning) return;
    setErrorMsg(null);
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      setErrorMsg(t.registrationModal.scanPasteUnsupported);
      return;
    }
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((type) => ACCEPTED_TYPES.has(type));
        if (imageType) {
          const blob = await item.getType(imageType);
          const file = new File([blob], 'pasted-slip.png', { type: imageType });
          await processFile(file);
          return;
        }
      }
      setErrorMsg(t.registrationModal.scanNoClipboardImage);
    } catch {
      setErrorMsg(t.registrationModal.scanPasteUnsupported);
    }
  };

  const handleContainerPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (disabled || isScanning) return;
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((item) => item.kind === 'file' && ACCEPTED_TYPES.has(item.type));
    if (imgItem) {
      const file = imgItem.getAsFile();
      if (file) {
        e.preventDefault();
        void processFile(file);
      }
    }
  };

  const clearPreview = () => {
    setPreviewUrl(null);
    setErrorMsg(null);
    setFilledCount(null);
    setRidWarning(false);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled && !isScanning) setIsDragActive(true);
      }}
      onDragLeave={() => setIsDragActive(false)}
      onDrop={handleDrop}
      onPaste={handleContainerPaste}
      className={cn(
        'rounded-2xl border border-dashed p-3.5 transition-all duration-200 bg-primary/[0.03] dark:bg-primary/[0.06]',
        isDragActive
          ? 'border-primary bg-primary/10 ring-2 ring-primary/20'
          : 'border-primary/35 hover:border-primary/60',
        className
      )}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleFileChange}
        className="sr-only"
        disabled={disabled || isScanning}
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {previewUrl ? (
            <div className="relative h-12 w-12 rounded-xl overflow-hidden border border-border bg-white shrink-0">
              <img
                src={previewUrl}
                alt={t.registrationModal.scanPreviewAlt}
                className="h-full w-full object-cover"
              />
              {!isScanning && (
                <button
                  type="button"
                  onClick={clearPreview}
                  aria-label={t.common.close}
                  className="absolute top-0.5 right-0.5 h-4 w-4 rounded-full bg-slate-900/80 text-white flex items-center justify-center hover:bg-slate-900 cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
          ) : (
            <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              {isScanning ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <ScanLine className="h-5 w-5" />
              )}
            </div>
          )}

          <div className="min-w-0">
            <p className="text-xs font-bold text-foreground truncate">
              {isScanning
                ? t.registrationModal.scanInProgressTitle
                : t.registrationModal.scanTitle}
            </p>
            <p className="text-[11px] text-muted-foreground leading-snug">
              {isScanning
                ? t.registrationModal.scanInProgressDesc
                : t.registrationModal.scanDesc}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || isScanning}
            onClick={handlePasteFromClipboard}
            className="h-9 px-2.5 text-[11px] font-semibold gap-1.5 border-border bg-background/80"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t.registrationModal.scanPasteBtn}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={disabled || isScanning}
            onClick={() => fileInputRef.current?.click()}
            className="h-9 px-3 text-[11px] font-bold gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            {isScanning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            <span>{t.registrationModal.scanUploadBtn}</span>
          </Button>
        </div>
      </div>

      {filledCount !== null && !errorMsg && (
        <div
          className={cn(
            'mt-2.5 flex items-start gap-2 rounded-xl px-3 py-2 text-[11px] font-medium border',
            ridWarning
              ? 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
          )}
        >
          {ridWarning ? (
            <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          )}
          <span>
            {t.registrationModal.scanSuccessSummary.replace('{count}', String(filledCount))}
            {ridWarning ? ` ${t.registrationModal.scanRidCheckWarning}` : ''}
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="mt-2.5 flex items-start gap-2 rounded-xl px-3 py-2 text-[11px] font-medium bg-destructive/10 border border-destructive/30 text-destructive">
          <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
}
