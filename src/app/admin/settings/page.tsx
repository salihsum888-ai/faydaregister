'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import Image from 'next/image';
import { doc, collection, query, limit, serverTimestamp } from 'firebase/firestore';
import * as XLSX from 'xlsx';
import { format } from 'date-fns';
import {
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Database,
  Eye,
  Gauge,
  Globe,
  Image as ImageIcon,
  Languages,
  Layout,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Megaphone,
  Palette,
  Phone,
  Play,
  Plus,
  RefreshCcw,
  RotateCcw,
  Save,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Unlock,
  Upload,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ToastVariant } from '@/components/ui/toast';
import { useToast } from '@/hooks/use-toast';
import {
  useCollection,
  useDoc,
  useFirestore,
  useMemoFirebase,
  useUser,
} from '@/firebase';
import { setDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import {
  AnnouncementTone,
  BorderRadiusScale,
  DailyReport,
  LogoShape,
  MobileDockStyle,
  MonthlySummary,
  NavStyle,
  Registration,
  SurfaceStyle,
  TabBarStyle,
  ToastPosition,
  ToastStyle,
  UiDensity,
  UserProfile,
} from '@/lib/types';
import {
  BrandingConfig,
  DEFAULT_BRANDING_CONFIG,
  DEFAULT_LOGO,
  THEME_PRESETS,
  compressLogoFileToDataUrl,
  getLogoInnerShapeClass,
  getLogoShapeClass,
  normalizeHex,
  resolveSafeLogoUrl,
} from '@/lib/branding';
import { useBranding } from '@/components/branding/branding-provider';
import { BrandingLivePreview } from '@/components/branding/branding-live-preview';
import { MaintenanceScreen } from '@/components/branding/maintenance-screen';
import { logAuditAction } from '@/lib/audit';
import { cn } from '@/lib/utils';
import { useTranslation } from '@/i18n/language-provider';

const NAV_STYLE_OPTIONS: {
  id: NavStyle;
  label: string;
  desc: string;
}[] = [
  {
    id: 'floating-glass',
    label: 'Floating Pill',
    desc: 'Detached translucent pill bar with rounded nav items',
  },
  {
    id: 'clay-3d',
    label: 'Clay 3D',
    desc: 'Soft sculpted 3D floating bar with recessed track',
  },
  {
    id: 'docked-bar',
    label: 'Docked Bar',
    desc: 'Full-width institutional header bar flush to top',
  },
  {
    id: 'minimal-line',
    label: 'Minimal Line',
    desc: 'Clean editorial top bar with bottom active indicators',
  },
];

const TAB_BAR_STYLE_OPTIONS: {
  id: TabBarStyle;
  label: string;
  desc: string;
}[] = [
  {
    id: 'clay-3d',
    label: 'Clay 3D Pill',
    desc: 'Tactile sculpted track with raised active tab',
  },
  {
    id: 'glass-pill',
    label: 'Glassmorphic',
    desc: 'Frosted translucent bar with luminous active pill',
  },
  {
    id: 'underline',
    label: 'Minimal Underline',
    desc: 'Flat hairline bar with crisp primary underline',
  },
  {
    id: 'segmented-solid',
    label: 'Segmented Solid',
    desc: 'High-contrast solid filled active tab segment',
  },
];

const MOBILE_DOCK_OPTIONS: {
  id: MobileDockStyle;
  label: string;
  desc: string;
}[] = [
  {
    id: 'clay-dock',
    label: 'Clay 3D Dock',
    desc: 'Floating dock with elevated active tab badge',
  },
  {
    id: 'floating-pill',
    label: 'Floating Glass Pill',
    desc: 'Sleek translucent capsule dock with solid active pill',
  },
  {
    id: 'edge-bar',
    label: 'Edge-to-Edge Bar',
    desc: 'Native-style anchored bottom bar with top line',
  },
];

const TOAST_STYLE_OPTIONS: {
  id: ToastStyle;
  label: string;
  desc: string;
}[] = [
  {
    id: 'striped-bar',
    label: 'Striped Countdown',
    desc: 'Crisp card with animated striped 100%→0% bar underneath',
  },
  {
    id: 'frosted-glass',
    label: 'Frosted Glass',
    desc: 'Translucent blur card with embedded countdown strip',
  },
  {
    id: 'solid-banner',
    label: 'Solid Status Banner',
    desc: 'Full-color status banner with high visibility contrast',
  },
  {
    id: 'minimal-clean',
    label: 'Minimal Clean',
    desc: 'Compact editorial card with thin top accent progress line',
  },
];

const TOAST_POSITIONS: { id: ToastPosition; label: string }[] = [
  { id: 'top-center', label: 'Top Center' },
  { id: 'top-right', label: 'Top Right' },
  { id: 'bottom-center', label: 'Bottom Center' },
  { id: 'bottom-right', label: 'Bottom Right' },
];

const TOAST_DURATIONS = [
  { ms: 3000, label: '3.0s' },
  { ms: 4500, label: '4.5s' },
  { ms: 6000, label: '6.0s' },
  { ms: 8000, label: '8.0s' },
];

const SURFACE_OPTIONS: { id: SurfaceStyle; label: string; desc: string }[] = [
  {
    id: 'glass',
    label: 'Glassmorphic',
    desc: 'Frosted translucent cards with subtle depth',
  },
  {
    id: 'clay',
    label: 'Clay 3D',
    desc: 'Softly inflated sculpted cards with inner highlights',
  },
  {
    id: 'flat',
    label: 'Clean Flat',
    desc: 'Solid high-contrast cards with crisp 1px borders',
  },
];

const RADIUS_OPTIONS: { id: BorderRadiusScale; label: string; sample: string }[] = [
  { id: 'sharp', label: 'Sharp', sample: 'rounded-md' },
  { id: 'balanced', label: 'Balanced', sample: 'rounded-xl' },
  { id: 'rounded', label: 'Rounded', sample: 'rounded-2xl' },
  { id: 'pill', label: 'Soft Pill', sample: 'rounded-[22px]' },
];

const LOGO_SHAPE_OPTIONS: { id: LogoShape; label: string; cls: string }[] = [
  { id: 'rounded', label: 'Rounded', cls: 'rounded-xl' },
  { id: 'square', label: 'Square', cls: 'rounded-md' },
  { id: 'circle', label: 'Circle', cls: 'rounded-full' },
];

const RIBBON_TONES: { id: AnnouncementTone; label: string; swatch: string }[] = [
  { id: 'info', label: 'Info', swatch: 'bg-primary' },
  { id: 'success', label: 'Success', swatch: 'bg-emerald-600' },
  { id: 'warning', label: 'Warning', swatch: 'bg-amber-500' },
  { id: 'urgent', label: 'Urgent', swatch: 'bg-rose-600' },
];

const MAINTENANCE_PRESETS = [
  {
    id: 'upgrade',
    label: 'Scheduled Upgrade',
    title: 'Scheduled System Upgrade',
    message:
      'We are upgrading registration processing servers to improve performance. Service will resume automatically once the window concludes.',
  },
  {
    id: 'sync',
    label: 'Database Sync',
    title: 'Registry Audit & Sync in Progress',
    message:
      'The institutional registry is undergoing scheduled synchronization and data verification. Field submissions are temporarily paused.',
  },
  {
    id: 'emergency',
    label: 'Emergency Patch',
    title: 'Emergency Security Maintenance',
    message:
      'Critical security updates are being applied across the portal. Please check back shortly or contact headquarters for urgent assistance.',
  },
];

function toDatetimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function AdminSettingsPage() {
  const { t } = useTranslation();
  const { user } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  const { publishedBranding, isLoading, setDraftOverride } = useBranding();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [draft, setDraft] = useState<BrandingConfig>(DEFAULT_BRANDING_CONFIG);
  const [hasInitialized, setHasInitialized] = useState(false);
  const [liveAppPreview, setLiveAppPreview] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isDraggingLogo, setIsDraggingLogo] = useState(false);
  const [isAssetValidating, setIsAssetValidating] = useState(false);
  const [assetStatus, setAssetStatus] = useState<'idle' | 'valid' | 'invalid'>('idle');
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [showMaintenancePreview, setShowMaintenancePreview] = useState(false);
  const [whitelistEmailInput, setWhitelistEmailInput] = useState('');

  const userProfileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid]);
  const { data: profile } = useDoc<UserProfile>(userProfileRef);

  // Sync draft initially from Firestore published branding
  useEffect(() => {
    if (!isLoading && !hasInitialized) {
      setDraft(publishedBranding);
      setHasInitialized(true);
    }
  }, [isLoading, hasInitialized, publishedBranding]);

  // Apply live preview across the entire app chrome when enabled, and clean up on unmount
  useEffect(() => {
    if (!hasInitialized) return;
    if (liveAppPreview) {
      setDraftOverride(draft);
    } else {
      setDraftOverride(null);
    }
  }, [draft, liveAppPreview, hasInitialized, setDraftOverride]);

  useEffect(() => {
    return () => {
      setDraftOverride(null);
    };
  }, [setDraftOverride]);

  const isDirty = useMemo(() => {
    if (!hasInitialized) return false;
    return JSON.stringify(draft) !== JSON.stringify(publishedBranding);
  }, [draft, publishedBranding, hasInitialized]);

  // Full Bureau Multi-Sheet Excel Backup queries (preserved)
  const backupRegsQuery = useMemoFirebase(
    () => (db && user ? query(collection(db, 'registrations'), limit(10000)) : null),
    [db, user]
  );
  const backupDailyQuery = useMemoFirebase(
    () => (db && user ? query(collection(db, 'daily_reports'), limit(10000)) : null),
    [db, user]
  );
  const backupMonthlyQuery = useMemoFirebase(
    () => (db && user ? query(collection(db, 'monthly_summaries'), limit(5000)) : null),
    [db, user]
  );
  const backupUsersQuery = useMemoFirebase(
    () => (db && user ? query(collection(db, 'users'), limit(2000)) : null),
    [db, user]
  );

  const { data: allRegsBackup } = useCollection<Registration>(backupRegsQuery);
  const { data: allDailyBackup } = useCollection<DailyReport>(backupDailyQuery);
  const { data: allMonthlyBackup } = useCollection<MonthlySummary>(backupMonthlyQuery);
  const { data: allUsersBackup } = useCollection<UserProfile>(backupUsersQuery);

  const updateField = <K extends keyof BrandingConfig>(
    key: K,
    value: BrandingConfig[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    if (key === 'logoUrl') setAssetStatus('idle');
  };

  const handleSetMaintenanceWindowMinutes = (minutes: number) => {
    const target = new Date(Date.now() + minutes * 60_000);
    updateField('maintenanceEndTime', target.toISOString());
  };

  const handleAddWhitelistEmail = () => {
    const cleaned = whitelistEmailInput.trim().toLowerCase();
    if (!cleaned || !cleaned.includes('@') || !cleaned.includes('.')) {
      toast({
        variant: 'warning',
        title: 'Invalid Email Address',
        description: 'Enter a valid officer email address to grant maintenance bypass.',
      });
      return;
    }
    if (draft.maintenanceAllowedEmails.includes(cleaned)) {
      setWhitelistEmailInput('');
      return;
    }
    updateField('maintenanceAllowedEmails', [
      ...draft.maintenanceAllowedEmails,
      cleaned,
    ]);
    setWhitelistEmailInput('');
  };

  const handleRemoveWhitelistEmail = (emailToRemove: string) => {
    updateField(
      'maintenanceAllowedEmails',
      draft.maintenanceAllowedEmails.filter((e) => e !== emailToRemove)
    );
  };

  const handleSelectThemePreset = (presetId: (typeof THEME_PRESETS)[number]['id']) => {
    const preset = THEME_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setDraft((prev) => ({
      ...prev,
      themePreset: preset.id,
      primaryColorHex: preset.primaryHex,
      accentColorHex: preset.accentHex,
    }));
  };

  const handleLogoFileProcess = async (file?: File | null) => {
    if (!file) return;
    setIsUploadingLogo(true);
    setAssetStatus('idle');
    try {
      const compressedDataUrl = await compressLogoFileToDataUrl(file);
      setDraft((prev) => ({ ...prev, logoUrl: compressedDataUrl }));
      setAssetStatus('valid');
      const kb = Math.round((compressedDataUrl.length * 3) / 4 / 1024);
      toast({
        variant: 'success',
        title: 'Logo Ready for Publish',
        description: `Compressed cleanly to ${kb} KB. Click Publish Live to sync globally.`,
      });
    } catch (err) {
      setAssetStatus('invalid');
      toast({
        variant: 'destructive',
        title: 'Logo Upload Failed',
        description:
          err instanceof Error ? err.message : 'Unable to process image file.',
      });
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const validateAssetUrl = async () => {
    const url = draft.logoUrl.trim();
    if (!url) return;
    setIsAssetValidating(true);
    setAssetStatus('idle');
    try {
      const safe = resolveSafeLogoUrl(url);
      if (url.startsWith('http') && safe === DEFAULT_LOGO) {
        setAssetStatus('invalid');
        toast({
          variant: 'warning',
          title: 'Unverified External Host',
          description:
            'Use direct file upload or an allowed HTTPS image host for fast loading.',
        });
        return;
      }
      const img = new window.Image();
      img.src = safe;
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });
      setAssetStatus('valid');
      toast({
        variant: 'success',
        title: t.adminSettings.toastAssetValidTitle,
        description: t.adminSettings.toastAssetValidDesc,
      });
    } catch {
      setAssetStatus('invalid');
      toast({
        variant: 'destructive',
        title: t.adminSettings.toastAssetInvalidTitle,
        description: t.adminSettings.toastAssetInvalidDesc,
      });
    } finally {
      setIsAssetValidating(false);
    }
  };

  const handleFireTestToast = (variant: ToastVariant) => {
    // Ensure draft toast settings are active even if liveAppPreview is off
    if (!liveAppPreview) {
      setDraftOverride((prev) => ({
        ...(prev || {}),
        toastStyle: draft.toastStyle,
        toastPosition: draft.toastPosition,
        toastDurationMs: draft.toastDurationMs,
        toastShowProgress: draft.toastShowProgress,
      }));
    }

    const sampleCopy: Record<
      ToastVariant,
      { title: string; description: string }
    > = {
      default: {
        title: 'Operation Completed',
        description: `Style: ${draft.toastStyle} · Position: ${draft.toastPosition}`,
      },
      success: {
        title: 'Registration Approved',
        description: `Live toast preview (${draft.toastStyle}) at ${draft.toastPosition}.`,
      },
      info: {
        title: 'Sync Status Updated',
        description: 'Firestore live branding configuration verified.',
      },
      warning: {
        title: 'SLA Threshold Notice',
        description: `Current institutional SLA benchmark is set to ${draft.slaTargetPct}%.`,
      },
      destructive: {
        title: 'Verification Denied',
        description: 'Sample critical alert preview with active countdown bar.',
      },
    };

    const copy = sampleCopy[variant] || sampleCopy.success;
    toast({
      variant,
      title: copy.title,
      description: copy.description,
    });
  };

  const handlePublishSettings = async () => {
    if (!db || !user) {
      toast({
        variant: 'destructive',
        title: t.adminSettings.toastSaveFailedTitle,
        description: t.adminSettings.toastSaveFailedDesc,
      });
      return;
    }

    const actorName =
      profile?.fullName ||
      user.displayName ||
      user.email?.split('@')[0] ||
      'Administrator';

    const sanitized: BrandingConfig = {
      ...draft,
      bureauName: draft.bureauName.trim() || 'FaydaTrack',
      bureauTagline: draft.bureauTagline.trim(),
      logoUrl: resolveSafeLogoUrl(draft.logoUrl),
      contactEmail: draft.contactEmail.trim(),
      contactPhone: draft.contactPhone.trim(),
      officeAddress: draft.officeAddress.trim(),
      operationalHours: draft.operationalHours.trim(),
      systemProtocol: draft.systemProtocol.trim() || 'Protocol v4.2',
      dateFormat: draft.dateFormat.trim() || 'MMM dd, yyyy',
      maintenanceTitle:
        draft.maintenanceTitle.trim() ||
        DEFAULT_BRANDING_CONFIG.maintenanceTitle,
      maintenanceMessage:
        draft.maintenanceMessage.trim() ||
        DEFAULT_BRANDING_CONFIG.maintenanceMessage,
      maintenanceEndTime: draft.maintenanceEndTime || '',
      maintenanceAllowedEmails: Array.from(
        new Set(
          draft.maintenanceAllowedEmails
            .map((e) => e.trim().toLowerCase())
            .filter(Boolean)
        )
      ),
      announcementText: draft.announcementText.trim(),
      primaryColorHex: normalizeHex(
        draft.primaryColorHex,
        DEFAULT_BRANDING_CONFIG.primaryColorHex
      ),
      accentColorHex: normalizeHex(
        draft.accentColorHex,
        DEFAULT_BRANDING_CONFIG.accentColorHex
      ),
      slaTargetPct: Math.min(99, Math.max(50, Math.round(draft.slaTargetPct))),
    };

    setIsSaving(true);
    try {
      await setDocumentNonBlocking(
        doc(db, 'system_settings', 'branding'),
        {
          ...sanitized,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      logAuditAction(
        db,
        user,
        actorName,
        'BRANDING_UPDATE',
        'branding',
        `Published Branding Studio: nav=${sanitized.navStyle}, tabs=${sanitized.tabBarStyle}, toast=${sanitized.toastStyle}@${sanitized.toastPosition}, surface=${sanitized.surfaceStyle}, SLA=${sanitized.slaTargetPct}%, maintenance=${sanitized.maintenanceMode ? 'ON' : 'OFF'}.`
      );

      setDraft(sanitized);
      toast({
        variant: 'success',
        title: 'Branding Published Live',
        description:
          'All officers and visitors now see your updated theme, navigation, and toast settings.',
      });
    } catch {
      toast({
        variant: 'destructive',
        title: t.adminSettings.toastSaveFailedTitle,
        description: t.adminSettings.toastSaveFailedDesc,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDiscardChanges = () => {
    setDraft(publishedBranding);
    setAssetStatus('idle');
    toast({
      variant: 'info',
      title: 'Draft Reverted',
      description: 'Restored to the currently published live configuration.',
    });
  };

  const handleResetDefaults = () => {
    setDraft({ ...DEFAULT_BRANDING_CONFIG });
    setAssetStatus('idle');
    toast({
      variant: 'info',
      title: t.adminSettings.toastDefaultsTitle,
      description: 'Defaults loaded into draft. Click Publish Live to apply globally.',
    });
  };

  const handleExportFullBureauBackup = () => {
    setIsExportingBackup(true);
    try {
      const wb = XLSX.utils.book_new();

      const regRows = (allRegsBackup || []).map((r, i) => ({
        'No.': i + 1,
        '29-Digit RID': r.id,
        'Applicant Name': r.applicantName,
        Phone: r.phone || '',
        Status: r.status,
        'Rejection / Failure Reason': r.rejectionReason || '',
        Institution: r.institutionName || r.schoolName || '',
        Location: r.location || '',
        'Submission Date': r.submissionDate || '',
        Officer: r.officer || '',
      }));
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          regRows.length ? regRows : [{ Info: 'No registrations' }]
        ),
        'Registrations'
      );

      const dailyRows = (allDailyBackup || []).map((d, i) => ({
        'No.': i + 1,
        Date: d.date,
        'Officer ID': d.officerId,
        'Ethio Count': d.ethioCount,
        'Safaricom Count': d.safaricomCount,
        Total: d.total,
        Institution: d.institutionName || d.schoolName || '',
        Remarks: d.remarks || '',
      }));
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          dailyRows.length ? dailyRows : [{ Info: 'No daily reports' }]
        ),
        'Daily_Reports'
      );

      const monthlyRows = (allMonthlyBackup || []).map((m, i) => ({
        'No.': i + 1,
        Month: m.month,
        Year: m.year,
        'Officer ID': m.officerId,
        'Ethio Total': m.ethio,
        'Safaricom Total': m.safaricom,
        'Grand Total': m.total,
        Processed: m.processed,
      }));
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          monthlyRows.length ? monthlyRows : [{ Info: 'No monthly summaries' }]
        ),
        'Monthly_Summaries'
      );

      const userRows = (allUsersBackup || []).map((u, i) => ({
        'No.': i + 1,
        'Full Name': u.fullName,
        Email: u.email,
        Role: u.role,
        Region: u.region || '',
        Cluster: u.cluster || '',
      }));
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          userRows.length ? userRows : [{ Info: 'No personnel' }]
        ),
        'Personnel'
      );

      const filename = `Fayda_Full_Bureau_Backup_${format(new Date(), 'yyyyMMdd_HHmm')}.xlsx`;
      XLSX.writeFile(wb, filename);

      if (db && user) {
        const actorName =
          profile?.fullName ||
          user.displayName ||
          user.email?.split('@')[0] ||
          'Administrator';
        logAuditAction(
          db,
          user,
          actorName,
          'PERFORMANCE_REVIEW',
          'bureau_backup',
          `Exported Full Bureau Multi-Sheet Excel Backup (${regRows.length} registrations, ${dailyRows.length} daily logs, ${monthlyRows.length} monthly archives, ${userRows.length} personnel).`
        );
      }

      toast({
        variant: 'success',
        title: t.adminSettings.toastBackupTitle,
        description: t.adminSettings.toastBackupDesc.replace('{filename}', filename),
      });
    } finally {
      setTimeout(() => setIsExportingBackup(false), 500);
    }
  };

  if (isLoading && !hasInitialized) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-7 w-7 animate-spin text-primary" />
          <p className="text-xs font-semibold text-muted-foreground">
            {t.adminSettings.loadingText}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-20 animate-in fade-in duration-500">
      {/* Studio Command Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-2 border-b border-border/70">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
              Branding &amp; Appearance Studio
            </h1>
            {isDirty && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-[11px] font-bold text-amber-700 dark:text-amber-300 whitespace-nowrap">
                Unsaved Draft
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Configure logo, navigation bars, tab styles, notification toasts, color palette, and global announcements live for all users.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <label className="inline-flex items-center gap-2 h-10 px-3 rounded-xl border border-border bg-card text-xs font-semibold text-foreground cursor-pointer select-none whitespace-nowrap shrink-0">
            <Eye className="h-3.5 w-3.5 text-primary shrink-0" />
            <span>Live App Preview</span>
            <Switch
              checked={liveAppPreview}
              onCheckedChange={setLiveAppPreview}
            />
          </label>

          <Button
            type="button"
            variant="outline"
            onClick={handleExportFullBureauBackup}
            disabled={isExportingBackup}
            className="h-10 px-3.5 rounded-xl border-emerald-500/30 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 text-xs font-bold whitespace-nowrap shrink-0"
          >
            {isExportingBackup ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Database className="mr-1.5 h-3.5 w-3.5" />
            )}
            Full Backup
          </Button>

          {isDirty && (
            <Button
              type="button"
              variant="outline"
              onClick={handleDiscardChanges}
              className="h-10 px-3.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0"
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              Discard
            </Button>
          )}

          <Button
            type="button"
            onClick={handlePublishSettings}
            disabled={isSaving}
            className="h-10 px-5 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold shadow-md whitespace-nowrap shrink-0"
          >
            {isSaving ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="mr-1.5 h-3.5 w-3.5" />
            )}
            Publish Live
          </Button>
        </div>
      </div>

      {/* Main 12-Column Split Studio */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: 5-Tab Controls */}
        <div className="xl:col-span-7 space-y-6 min-w-0">
          <Tabs defaultValue="identity" className="w-full space-y-5">
            <div className="overflow-x-auto pb-1 -mx-1 px-1">
              <TabsList className="w-full sm:w-auto inline-flex h-auto p-1 gap-1">
                <TabsTrigger value="identity" className="text-xs px-3 py-2 gap-1.5 whitespace-nowrap shrink-0">
                  <ImageIcon className="h-3.5 w-3.5" />
                  Identity &amp; Logo
                </TabsTrigger>
                <TabsTrigger value="navigation" className="text-xs px-3 py-2 gap-1.5 whitespace-nowrap shrink-0">
                  <Layout className="h-3.5 w-3.5" />
                  Navigation &amp; Tabs
                </TabsTrigger>
                <TabsTrigger value="toasts" className="text-xs px-3 py-2 gap-1.5 whitespace-nowrap shrink-0">
                  <Bell className="h-3.5 w-3.5" />
                  Toast Studio
                </TabsTrigger>
                <TabsTrigger value="theme" className="text-xs px-3 py-2 gap-1.5 whitespace-nowrap shrink-0">
                  <Palette className="h-3.5 w-3.5" />
                  Theme &amp; Surfaces
                </TabsTrigger>
                <TabsTrigger value="operations" className="text-xs px-3 py-2 gap-1.5 whitespace-nowrap shrink-0">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Operations &amp; Ribbon
                </TabsTrigger>
              </TabsList>
            </div>

            {/* TAB 1: IDENTITY & LOGO */}
            <TabsContent value="identity" className="space-y-5 mt-0">
              <Card className="glass-card-surface rounded-3xl overflow-hidden">
                <CardHeader className="pb-4 border-b border-border/60">
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <Upload className="h-4 w-4 text-primary" />
                    Bureau Logo &amp; Frame Shape
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Upload a PNG, JPG, or WebP emblem directly (auto-compressed for instant loading) or specify a safe asset path.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-5 sm:p-6 space-y-5">
                  {/* Drag-and-drop Upload Zone */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingLogo(true);
                    }}
                    onDragLeave={() => setIsDraggingLogo(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingLogo(false);
                      void handleLogoFileProcess(e.dataTransfer.files?.[0]);
                    }}
                    className={cn(
                      'rounded-2xl border-2 border-dashed p-5 transition-all flex flex-col sm:flex-row items-center gap-5',
                      isDraggingLogo
                        ? 'border-primary bg-primary/5'
                        : 'border-border bg-muted/25 hover:border-primary/40'
                    )}
                  >
                    <div
                      className={cn(
                        'relative h-20 w-20 overflow-hidden border border-border bg-white dark:bg-slate-900 p-2 shadow-sm shrink-0',
                        getLogoShapeClass(draft.logoShape)
                      )}
                    >
                      <div
                        className={cn(
                          'relative h-full w-full overflow-hidden',
                          getLogoInnerShapeClass(draft.logoShape)
                        )}
                      >
                        <Image
                          src={resolveSafeLogoUrl(draft.logoUrl)}
                          alt={draft.bureauName}
                          fill
                          sizes="80px"
                          className="object-contain"
                          referrerPolicy="no-referrer"
                        />
                      </div>
                    </div>

                    <div className="flex-1 text-center sm:text-left space-y-2 min-w-0">
                      <p className="text-sm font-bold text-foreground">
                        Drop your official bureau logo here
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Resized automatically to 240×240px and stored safely in Firestore for every officer.
                      </p>
                      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          className="hidden"
                          onChange={(e) => {
                            void handleLogoFileProcess(e.target.files?.[0]);
                            e.target.value = '';
                          }}
                        />
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={isUploadingLogo}
                          className="h-9 px-3.5 rounded-xl text-xs font-bold whitespace-nowrap"
                        >
                          {isUploadingLogo ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Upload className="mr-1.5 h-3.5 w-3.5" />
                          )}
                          Upload Logo Image
                        </Button>
                        {draft.logoUrl !== DEFAULT_LOGO && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => updateField('logoUrl', DEFAULT_LOGO)}
                            className="h-9 px-3 rounded-xl text-xs font-semibold whitespace-nowrap"
                          >
                            Restore Official Crest
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* URL Entry + Verify */}
                  <div className="space-y-2">
                    <Label className="text-xs font-bold text-foreground">
                      Logo Asset Path or HTTPS URL
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        value={
                          draft.logoUrl.startsWith('data:image/')
                            ? 'Uploaded Custom Logo (Embedded Data URI)'
                            : draft.logoUrl
                        }
                        readOnly={draft.logoUrl.startsWith('data:image/')}
                        onChange={(e) => updateField('logoUrl', e.target.value)}
                        placeholder="/fayda-logo.png"
                        className="h-10 rounded-xl text-xs font-mono"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        onClick={validateAssetUrl}
                        disabled={isAssetValidating}
                        className={cn(
                          'h-10 px-4 rounded-xl text-xs font-bold whitespace-nowrap shrink-0',
                          assetStatus === 'valid' &&
                            'border-emerald-500/50 text-emerald-600 bg-emerald-500/5',
                          assetStatus === 'invalid' &&
                            'border-rose-500/50 text-rose-600 bg-rose-500/5'
                        )}
                      >
                        {isAssetValidating ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : assetStatus === 'valid' ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : assetStatus === 'invalid' ? (
                          <XCircle className="h-3.5 w-3.5" />
                        ) : (
                          'Verify'
                        )}
                      </Button>
                    </div>
                  </div>

                  {/* Logo Frame Shape */}
                  <div className="space-y-2">
                    <Label className="text-xs font-bold text-foreground">
                      Logo Frame Shape
                    </Label>
                    <div className="grid grid-cols-3 gap-3">
                      {LOGO_SHAPE_OPTIONS.map((opt) => {
                        const selected = draft.logoShape === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => updateField('logoShape', opt.id)}
                            className={cn(
                              'p-3 rounded-2xl border text-left transition-all flex items-center gap-3 cursor-pointer',
                              selected
                                ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                                : 'border-border bg-background/60 hover:border-primary/40'
                            )}
                          >
                            <div
                              className={cn(
                                'h-8 w-8 border-2 border-primary/40 bg-primary/10 shrink-0',
                                opt.cls
                              )}
                            />
                            <span className="text-xs font-bold truncate">
                              {opt.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Institutional Name & Contact Info */}
              <Card className="glass-card-surface rounded-3xl overflow-hidden">
                <CardHeader className="pb-4 border-b border-border/60">
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <Shield className="h-4 w-4 text-primary" />
                    Institutional Identity &amp; Contact Matrix
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-5 sm:p-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold">Bureau / App Name</Label>
                      <Input
                        value={draft.bureauName}
                        onChange={(e) => updateField('bureauName', e.target.value)}
                        className="h-10 rounded-xl font-semibold"
                        placeholder="FaydaTrack"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold">System Protocol Tag</Label>
                      <Input
                        value={draft.systemProtocol}
                        onChange={(e) => updateField('systemProtocol', e.target.value)}
                        className="h-10 rounded-xl font-mono text-xs font-bold"
                        placeholder="Protocol v4.2"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">Bureau Tagline / Subtitle</Label>
                    <Input
                      value={draft.bureauTagline}
                      onChange={(e) => updateField('bureauTagline', e.target.value)}
                      className="h-10 rounded-xl text-sm"
                      placeholder="National Registration & Verification Hub"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold flex items-center gap-1.5">
                        <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                        Support Email
                      </Label>
                      <Input
                        value={draft.contactEmail}
                        onChange={(e) => updateField('contactEmail', e.target.value)}
                        className="h-10 rounded-xl text-xs"
                        placeholder="support@fayda.com"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold flex items-center gap-1.5">
                        <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                        Support Phone
                      </Label>
                      <Input
                        value={draft.contactPhone}
                        onChange={(e) => updateField('contactPhone', e.target.value)}
                        className="h-10 rounded-xl text-xs font-mono"
                        placeholder="+251 11 000 0000"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                        Headquarters Address
                      </Label>
                      <Input
                        value={draft.officeAddress}
                        onChange={(e) => updateField('officeAddress', e.target.value)}
                        className="h-10 rounded-xl text-xs"
                        placeholder="Addis Ababa, HQ"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                        Operational Hours
                      </Label>
                      <Input
                        value={draft.operationalHours}
                        onChange={(e) => updateField('operationalHours', e.target.value)}
                        className="h-10 rounded-xl text-xs"
                        placeholder="Mon-Fri, 8:30 AM - 5:30 PM"
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB 2: NAVIGATION & TABS */}
            <TabsContent value="navigation" className="space-y-5 mt-0">
              {/* Desktop Navigation Bar Style */}
              <Card className="glass-card-surface rounded-3xl overflow-hidden">
                <CardHeader className="pb-4 border-b border-border/60">
                  <CardTitle className="text-base font-bold">
                    Desktop Navigation Bar Style
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Controls the shape, elevation, and active link styling of the global top navigation bar.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-5 sm:p-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {NAV_STYLE_OPTIONS.map((opt) => {
                      const selected = draft.navStyle === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateField('navStyle', opt.id)}
                          className={cn(
                            'p-4 rounded-2xl border text-left transition-all space-y-3 cursor-pointer',
                            selected
                              ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                              : 'border-border bg-background/60 hover:border-primary/40'
                          )}
                        >
                          {/* Mini Wireframe Diagram */}
                          <div className="h-11 rounded-xl bg-muted/60 p-2 flex items-center">
                            <div
                              className={cn(
                                'w-full h-7 px-2 flex items-center justify-between',
                                opt.id === 'floating-glass' &&
                                  'rounded-full bg-background border border-border shadow-sm',
                                opt.id === 'clay-3d' &&
                                  'rounded-xl bg-gradient-to-b from-background to-muted border-2 border-white dark:border-slate-700 shadow',
                                opt.id === 'docked-bar' &&
                                  'rounded-none -mx-2 px-3 bg-background border-b border-border',
                                opt.id === 'minimal-line' &&
                                  'rounded-none -mx-2 px-3 bg-transparent border-b-2 border-border'
                              )}
                            >
                              <span className="h-2.5 w-2.5 rounded bg-primary/80" />
                              <div className="flex items-center gap-1">
                                <span
                                  className={cn(
                                    'h-2.5 w-7',
                                    opt.id === 'minimal-line'
                                      ? 'border-b-2 border-primary bg-transparent'
                                      : opt.id === 'floating-glass'
                                        ? 'rounded-full bg-primary'
                                        : 'rounded bg-primary'
                                  )}
                                />
                                <span className="h-2 w-5 rounded bg-muted-foreground/30" />
                                <span className="h-2 w-5 rounded bg-muted-foreground/30" />
                              </div>
                              <span className="h-3 w-3 rounded-full bg-accent/60" />
                            </div>
                          </div>

                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-xs font-bold text-foreground">{opt.label}</p>
                              <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                                {opt.desc}
                              </p>
                            </div>
                            {selected && (
                              <span className="h-5 w-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                                <Check className="h-3 w-3 stroke-[2.75]" />
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>

              {/* Section Tab Bar Style */}
              <Card className="glass-card-surface rounded-3xl overflow-hidden">
                <CardHeader className="pb-4 border-b border-border/60">
                  <CardTitle className="text-base font-bold">
                    Section Tab Bar Style
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Applies globally to all tabbed views across Dashboards, Analytics, Institutions, and Settings.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-5 sm:p-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {TAB_BAR_STYLE_OPTIONS.map((opt) => {
                      const selected = draft.tabBarStyle === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateField('tabBarStyle', opt.id)}
                          className={cn(
                            'p-4 rounded-2xl border text-left transition-all space-y-3 cursor-pointer',
                            selected
                              ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                              : 'border-border bg-background/60 hover:border-primary/40'
                          )}
                        >
                          {/* Mini Tab Wireframe */}
                          <div className="h-10 flex items-center">
                            <div
                              className={cn(
                                'w-full flex items-center gap-1 p-1',
                                opt.id === 'clay-3d' &&
                                  'rounded-xl bg-muted border border-white/80 dark:border-slate-700 shadow-inner',
                                opt.id === 'glass-pill' &&
                                  'rounded-xl bg-background/70 border border-border backdrop-blur-md',
                                opt.id === 'underline' &&
                                  'rounded-none p-0 border-b border-border gap-3',
                                opt.id === 'segmented-solid' &&
                                  'rounded-lg bg-muted border border-border'
                              )}
                            >
                              <span
                                className={cn(
                                  'flex-1 h-6 flex items-center justify-center text-[10px] font-bold',
                                  opt.id === 'underline'
                                    ? 'border-b-2 border-primary text-primary'
                                    : opt.id === 'segmented-solid'
                                      ? 'rounded-md bg-primary text-primary-foreground'
                                      : 'rounded-lg bg-background text-foreground shadow-sm'
                                )}
                              >
                                Active
                              </span>
                              <span className="flex-1 h-6 flex items-center justify-center text-[10px] text-muted-foreground">
                                Tab 2
                              </span>
                              <span className="flex-1 h-6 flex items-center justify-center text-[10px] text-muted-foreground">
                                Tab 3
                              </span>
                            </div>
                          </div>

                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-xs font-bold text-foreground">{opt.label}</p>
                              <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                                {opt.desc}
                              </p>
                            </div>
                            {selected && (
                              <span className="h-5 w-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                                <Check className="h-3 w-3 stroke-[2.75]" />
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>

              {/* Mobile Bottom Dock Style */}
              <Card className="glass-card-surface rounded-3xl overflow-hidden">
                <CardHeader className="pb-4 border-b border-border/60">
                  <CardTitle className="text-base font-bold">
                    Mobile Bottom Dock Style
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Select how the bottom navigation dock renders for field officers on phones and tablets.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-5 sm:p-6">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    {MOBILE_DOCK_OPTIONS.map((opt) => {
                      const selected = draft.mobileDockStyle === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateField('mobileDockStyle', opt.id)}
                          className={cn(
                            'p-3.5 rounded-2xl border text-left transition-all space-y-2.5 cursor-pointer',
                            selected
                              ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                              : 'border-border bg-background/60 hover:border-primary/40'
                          )}
                        >
                          <div className="h-10 rounded-xl bg-muted/60 px-2 flex items-end justify-center pb-1.5">
                            <div
                              className={cn(
                                'w-full h-5 flex items-center justify-around px-1.5',
                                opt.id === 'clay-dock' &&
                                  'rounded-xl bg-background border border-border shadow',
                                opt.id === 'floating-pill' &&
                                  'rounded-full bg-background/90 border border-border shadow-sm',
                                opt.id === 'edge-bar' &&
                                  'rounded-none -mx-2 -mb-1.5 h-6 bg-background border-t border-border'
                              )}
                            >
                              <span className="h-2.5 w-4 rounded-full bg-primary" />
                              <span className="h-2 w-2 rounded-full bg-muted-foreground/35" />
                              <span className="h-2 w-2 rounded-full bg-muted-foreground/35" />
                              <span className="h-2 w-2 rounded-full bg-muted-foreground/35" />
                            </div>
                          </div>
                          <div>
                            <p className="text-xs font-bold text-foreground">{opt.label}</p>
                            <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                              {opt.desc}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB 3: TOAST STUDIO */}
            <TabsContent value="toasts" className="space-y-5 mt-0">
              <Card className="glass-card-surface rounded-3xl overflow-hidden">
                <CardHeader className="pb-4 border-b border-border/60">
                  <CardTitle className="text-base font-bold">
                    Notification Toast Appearance
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Customize the visual style, screen position, duration, and 100%→0% countdown bar for all system alerts.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-5 sm:p-6 space-y-6">
                  {/* Style Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {TOAST_STYLE_OPTIONS.map((opt) => {
                      const selected = draft.toastStyle === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateField('toastStyle', opt.id)}
                          className={cn(
                            'p-4 rounded-2xl border text-left transition-all space-y-3 cursor-pointer',
                            selected
                              ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                              : 'border-border bg-background/60 hover:border-primary/40'
                          )}
                        >
                          {/* Mini Toast Diagram */}
                          <div className="h-12 flex flex-col justify-center">
                            {opt.id === 'striped-bar' && (
                              <div className="space-y-1">
                                <div className="h-7 rounded-md bg-background border border-border px-2 flex items-center gap-2">
                                  <span className="h-3.5 w-3.5 rounded-full bg-emerald-500" />
                                  <span className="h-2 w-20 rounded bg-foreground/20" />
                                </div>
                                <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                                  <div className="h-full w-3/4 bg-emerald-500 rounded-full" />
                                </div>
                              </div>
                            )}
                            {opt.id === 'frosted-glass' && (
                              <div className="rounded-xl border border-white/80 dark:border-white/20 bg-white/75 dark:bg-slate-800/75 p-2 shadow-sm space-y-1.5">
                                <div className="flex items-center gap-2">
                                  <span className="h-3.5 w-3.5 rounded-full bg-blue-500" />
                                  <span className="h-2 w-24 rounded bg-foreground/25" />
                                </div>
                                <div className="h-1 w-2/3 rounded-full bg-blue-500/80" />
                              </div>
                            )}
                            {opt.id === 'solid-banner' && (
                              <div className="rounded-lg bg-emerald-600 text-white p-2 shadow-sm space-y-1.5">
                                <div className="flex items-center gap-2">
                                  <span className="h-3.5 w-3.5 rounded-full bg-white/30" />
                                  <span className="h-2 w-24 rounded bg-white/80" />
                                </div>
                                <div className="h-1 w-2/3 rounded-full bg-white/75" />
                              </div>
                            )}
                            {opt.id === 'minimal-clean' && (
                              <div className="rounded-lg border border-border bg-card overflow-hidden">
                                <div className="h-0.5 w-3/4 bg-emerald-500" />
                                <div className="p-2 flex items-center gap-2">
                                  <span className="h-3 w-3 rounded-full bg-emerald-500" />
                                  <span className="h-2 w-24 rounded bg-foreground/20" />
                                </div>
                              </div>
                            )}
                          </div>

                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-xs font-bold text-foreground">{opt.label}</p>
                              <p className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                                {opt.desc}
                              </p>
                            </div>
                            {selected && (
                              <span className="h-5 w-5 rounded-full bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                                <Check className="h-3 w-3 stroke-[2.75]" />
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Position & Duration Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2 border-t border-border/60">
                    <div className="space-y-2.5">
                      <Label className="text-xs font-bold">Screen Position</Label>
                      <div className="grid grid-cols-2 gap-2">
                        {TOAST_POSITIONS.map((pos) => {
                          const selected = draft.toastPosition === pos.id;
                          return (
                            <button
                              key={pos.id}
                              type="button"
                              onClick={() => updateField('toastPosition', pos.id)}
                              className={cn(
                                'h-10 px-3 rounded-xl border text-xs font-bold transition-all cursor-pointer whitespace-nowrap',
                                selected
                                  ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                                  : 'border-border bg-background hover:border-primary/40 text-foreground'
                              )}
                            >
                              {pos.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <Label className="text-xs font-bold">Auto-Dismiss Duration</Label>
                      <div className="grid grid-cols-4 gap-2">
                        {TOAST_DURATIONS.map((dur) => {
                          const selected = draft.toastDurationMs === dur.ms;
                          return (
                            <button
                              key={dur.ms}
                              type="button"
                              onClick={() => updateField('toastDurationMs', dur.ms)}
                              className={cn(
                                'h-10 rounded-xl border text-xs font-mono font-bold tabular-nums transition-all cursor-pointer',
                                selected
                                  ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                                  : 'border-border bg-background hover:border-primary/40 text-foreground'
                              )}
                            >
                              {dur.label}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between pt-2 px-3 py-2.5 rounded-xl border border-border bg-muted/30">
                        <div className="min-w-0 pr-2">
                          <p className="text-xs font-bold text-foreground">
                            Show Countdown Progress Bar
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Animates smoothly from 100% down to 0%
                          </p>
                        </div>
                        <Switch
                          checked={draft.toastShowProgress}
                          onCheckedChange={(checked) =>
                            updateField('toastShowProgress', checked)
                          }
                        />
                      </div>
                    </div>
                  </div>

                  {/* Interactive Live Toast Test Deck */}
                  <div className="rounded-2xl border border-border bg-muted/30 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-foreground">
                        Fire Live Test Notifications
                      </p>
                      <span className="text-[11px] text-muted-foreground">
                        Triggers real toast at chosen position
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleFireTestToast('success')}
                        className="h-9 rounded-xl border-emerald-500/35 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 text-xs font-bold"
                      >
                        <Play className="h-3 w-3 mr-1" />
                        Success
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleFireTestToast('info')}
                        className="h-9 rounded-xl border-blue-500/35 text-blue-700 dark:text-blue-400 hover:bg-blue-500/10 text-xs font-bold"
                      >
                        <Play className="h-3 w-3 mr-1" />
                        Info
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleFireTestToast('warning')}
                        className="h-9 rounded-xl border-amber-500/40 text-amber-700 dark:text-amber-400 hover:bg-amber-500/10 text-xs font-bold"
                      >
                        <Play className="h-3 w-3 mr-1" />
                        Warning
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleFireTestToast('destructive')}
                        className="h-9 rounded-xl border-rose-500/35 text-rose-700 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-bold"
                      >
                        <Play className="h-3 w-3 mr-1" />
                        Error
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB 4: THEME & SURFACES */}
            <TabsContent value="theme" className="space-y-5 mt-0">
              <Card className="glass-card-surface rounded-3xl overflow-hidden">
                <CardHeader className="pb-4 border-b border-border/60">
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-primary" />
                    Global Institutional Color Palette
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Choose a curated palette or pick custom brand colors. Contrast is auto-calibrated for Light &amp; Dark mode.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-5 sm:p-6 space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {THEME_PRESETS.map((preset) => {
                      const selected = draft.themePreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleSelectThemePreset(preset.id)}
                          className={cn(
                            'p-3.5 rounded-2xl border text-left transition-all flex items-center gap-3 cursor-pointer',
                            selected
                              ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                              : 'border-border bg-background/60 hover:border-primary/40'
                          )}
                        >
                          <div className="flex -space-x-1.5 shrink-0">
                            <span
                              className="h-7 w-7 rounded-full border-2 border-white dark:border-slate-900 shadow-sm"
                              style={{ backgroundColor: preset.primaryHex }}
                            />
                            <span
                              className="h-7 w-7 rounded-full border-2 border-white dark:border-slate-900 shadow-sm"
                              style={{ backgroundColor: preset.accentHex }}
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-foreground truncate">
                              {preset.name}
                            </p>
                            <p className="text-[10.5px] text-muted-foreground truncate">
                              {preset.subtitle}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Custom Hex Pickers */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-border/60">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold">Primary Brand Color</Label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={normalizeHex(draft.primaryColorHex, '#0E1744')}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              themePreset: 'custom',
                              primaryColorHex: e.target.value.toUpperCase(),
                            }))
                          }
                          aria-label="Primary brand color picker"
                          className="h-10 w-12 rounded-xl border border-border bg-background p-1 cursor-pointer shrink-0"
                        />
                        <Input
                          value={draft.primaryColorHex}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              themePreset: 'custom',
                              primaryColorHex: e.target.value,
                            }))
                          }
                          className="h-10 rounded-xl font-mono text-xs uppercase"
                          placeholder="#0E1744"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold">Accent &amp; Highlight Color</Label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={normalizeHex(draft.accentColorHex, '#EC4899')}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              themePreset: 'custom',
                              accentColorHex: e.target.value.toUpperCase(),
                            }))
                          }
                          aria-label="Accent color picker"
                          className="h-10 w-12 rounded-xl border border-border bg-background p-1 cursor-pointer shrink-0"
                        />
                        <Input
                          value={draft.accentColorHex}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              themePreset: 'custom',
                              accentColorHex: e.target.value,
                            }))
                          }
                          className="h-10 rounded-xl font-mono text-xs uppercase"
                          placeholder="#EC4899"
                        />
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Card Surfaces, Corner Radius & UI Density */}
              <Card className="glass-card-surface rounded-3xl overflow-hidden">
                <CardHeader className="pb-4 border-b border-border/60">
                  <CardTitle className="text-base font-bold">
                    Card Surfaces, Corner Radius &amp; Density
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-5 sm:p-6 space-y-6">
                  <div className="space-y-2.5">
                    <Label className="text-xs font-bold">Card Surface Mode</Label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {SURFACE_OPTIONS.map((opt) => {
                        const selected = draft.surfaceStyle === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => updateField('surfaceStyle', opt.id)}
                            className={cn(
                              'p-3.5 rounded-2xl border text-left transition-all space-y-1 cursor-pointer',
                              selected
                                ? 'border-primary bg-primary/5 ring-2 ring-primary/20'
                                : 'border-border bg-background/60 hover:border-primary/40'
                            )}
                          >
                            <p className="text-xs font-bold text-foreground">{opt.label}</p>
                            <p className="text-[11px] text-muted-foreground leading-snug">
                              {opt.desc}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2 border-t border-border/60">
                    <div className="space-y-2.5">
                      <Label className="text-xs font-bold">Corner Radius Scale</Label>
                      <div className="grid grid-cols-2 gap-2">
                        {RADIUS_OPTIONS.map((opt) => {
                          const selected = draft.borderRadius === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => updateField('borderRadius', opt.id)}
                              className={cn(
                                'h-10 px-3 border text-xs font-bold flex items-center gap-2 transition-all cursor-pointer',
                                opt.sample,
                                selected
                                  ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                                  : 'border-border bg-background text-foreground hover:border-primary/40'
                              )}
                            >
                              <span
                                className={cn(
                                  'h-3.5 w-3.5 border-2 shrink-0',
                                  opt.sample,
                                  selected ? 'border-primary-foreground' : 'border-muted-foreground/50'
                                )}
                              />
                              <span className="truncate">{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <Label className="text-xs font-bold">Interface Density</Label>
                      <div className="grid grid-cols-2 gap-2">
                        {(['comfortable', 'compact'] as UiDensity[]).map((density) => {
                          const selected = draft.uiDensity === density;
                          return (
                            <button
                              key={density}
                              type="button"
                              onClick={() => updateField('uiDensity', density)}
                              className={cn(
                                'h-10 px-3 rounded-xl border text-xs font-bold capitalize transition-all cursor-pointer',
                                selected
                                  ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                                  : 'border-border bg-background text-foreground hover:border-primary/40'
                              )}
                            >
                              {density}
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Compact tightens data table row heights and page header spacing.
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* TAB 5: OPERATIONS & RIBBON */}
            <TabsContent value="operations" className="space-y-5 mt-0">
              {/* Global Announcement Ribbon */}
              <Card className="glass-card-surface rounded-3xl overflow-hidden">
                <CardHeader className="pb-4 border-b border-border/60">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <CardTitle className="text-base font-bold flex items-center gap-2">
                        <Megaphone className="h-4 w-4 text-primary" />
                        Global Announcement Ribbon
                      </CardTitle>
                      <CardDescription className="text-xs mt-0.5">
                        Display a live banner at the very top of the portal for all active personnel.
                      </CardDescription>
                    </div>
                    <Switch
                      checked={draft.announcementEnabled}
                      onCheckedChange={(checked) =>
                        updateField('announcementEnabled', checked)
                      }
                    />
                  </div>
                </CardHeader>
                <CardContent className="p-5 sm:p-6 space-y-4">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-bold">Announcement Message</Label>
                    <Input
                      value={draft.announcementText}
                      onChange={(e) =>
                        updateField('announcementText', e.target.value)
                      }
                      placeholder="e.g. Monthly submission cutoff is Friday at 5:00 PM EAT."
                      className="h-10 rounded-xl text-sm"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold">Ribbon Tone</Label>
                      <div className="grid grid-cols-4 gap-1.5">
                        {RIBBON_TONES.map((tone) => {
                          const selected = draft.announcementTone === tone.id;
                          return (
                            <button
                              key={tone.id}
                              type="button"
                              onClick={() => updateField('announcementTone', tone.id)}
                              className={cn(
                                'h-9 px-2 rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer',
                                selected
                                  ? 'border-primary bg-primary/10 text-foreground ring-1 ring-primary'
                                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
                              )}
                            >
                              <span className={cn('h-2 w-2 rounded-full shrink-0', tone.swatch)} />
                              <span className="truncate">{tone.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center justify-between p-3 rounded-xl border border-border bg-muted/30">
                      <div className="min-w-0 pr-2">
                        <p className="text-xs font-bold">Allow Officers to Dismiss</p>
                        <p className="text-[11px] text-muted-foreground">
                          Hides for the current browser session
                        </p>
                      </div>
                      <Switch
                        checked={draft.announcementDismissible}
                        onCheckedChange={(checked) =>
                          updateField('announcementDismissible', checked)
                        }
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Global SLA Target Benchmark */}
              <Card className="glass-card-surface rounded-3xl overflow-hidden">
                <CardHeader className="pb-4 border-b border-border/60">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-base font-bold flex items-center gap-2">
                        <Gauge className="h-4 w-4 text-primary" />
                        Global SLA Target Benchmark
                      </CardTitle>
                      <CardDescription className="text-xs mt-0.5">
                        Used automatically across Performance &amp; Full Performance Intelligence analytics.
                      </CardDescription>
                    </div>
                    <span className="px-3 py-1 rounded-xl bg-primary/10 text-primary font-mono text-lg font-extrabold tabular-nums">
                      {draft.slaTargetPct}%
                    </span>
                  </div>
                </CardHeader>
                <CardContent className="p-5 sm:p-6 space-y-4">
                  <input
                    type="range"
                    min={50}
                    max={99}
                    step={1}
                    value={draft.slaTargetPct}
                    onChange={(e) =>
                      updateField('slaTargetPct', Number(e.target.value))
                    }
                    aria-label="Global SLA Target Percentage"
                    className="w-full accent-primary cursor-pointer"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-muted-foreground">
                      Range: 50% – 99%
                    </span>
                    <div className="flex items-center gap-1.5">
                      {[80, 85, 90, 95].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => updateField('slaTargetPct', pct)}
                          className={cn(
                            'h-7 px-2.5 rounded-lg border text-[11px] font-mono font-bold tabular-nums transition-all cursor-pointer',
                            draft.slaTargetPct === pct
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-background text-muted-foreground hover:text-foreground'
                          )}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Maintenance Control Center */}
              <Card className="glass-card-surface rounded-3xl overflow-hidden">
                <CardHeader className="pb-4 border-b border-border/60">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <CardTitle className="text-base font-bold flex items-center gap-2">
                        {draft.maintenanceMode ? (
                          <Lock className="h-4 w-4 text-rose-500" />
                        ) : (
                          <Unlock className="h-4 w-4 text-emerald-500" />
                        )}
                        Maintenance Mode Control Center
                      </CardTitle>
                      <CardDescription className="text-xs mt-0.5">
                        Lock non-admin personnel out during upgrades with a live countdown, auto-unlock, and granular bypass rules.
                      </CardDescription>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setShowMaintenancePreview(true)}
                        className="h-8 px-3 rounded-xl text-xs font-bold whitespace-nowrap"
                      >
                        <Eye className="h-3.5 w-3.5 mr-1.5" />
                        Preview Lock Screen
                      </Button>
                      <Switch
                        checked={draft.maintenanceMode}
                        onCheckedChange={(checked) =>
                          updateField('maintenanceMode', checked)
                        }
                      />
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-5 sm:p-6 space-y-5">
                  {/* Quick Message Templates */}
                  <div className="space-y-2">
                    <Label className="text-xs font-bold">Quick Maintenance Templates</Label>
                    <div className="flex flex-wrap gap-2">
                      {MAINTENANCE_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            setDraft((prev) => ({
                              ...prev,
                              maintenanceTitle: preset.title,
                              maintenanceMessage: preset.message,
                            }))
                          }
                          className="h-8 px-3 rounded-xl border border-border bg-background hover:border-primary/50 hover:text-primary text-xs font-semibold transition-colors cursor-pointer"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Title & Message */}
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold">Maintenance Screen Headline</Label>
                      <Input
                        value={draft.maintenanceTitle}
                        onChange={(e) =>
                          updateField('maintenanceTitle', e.target.value)
                        }
                        placeholder="Scheduled System Maintenance"
                        className="h-10 rounded-xl text-xs font-semibold"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold">Custom Maintenance Message</Label>
                      <Textarea
                        rows={2}
                        value={draft.maintenanceMessage}
                        onChange={(e) =>
                          updateField('maintenanceMessage', e.target.value)
                        }
                        className="rounded-xl text-xs"
                        placeholder="Explain the maintenance window and expected restoration time..."
                      />
                    </div>
                  </div>

                  {/* Scheduled Restoration Countdown & Auto-Unlock */}
                  <div className="rounded-2xl border border-border bg-muted/25 p-4 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-primary shrink-0" />
                        <div>
                          <p className="text-xs font-bold text-foreground">
                            Scheduled Restoration Countdown
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Optional — displays a live ticking DD:HH:MM:SS timer on the lock screen
                          </p>
                        </div>
                      </div>
                      {draft.maintenanceEndTime && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => updateField('maintenanceEndTime', '')}
                          className="h-7 px-2 text-[11px] text-muted-foreground hover:text-rose-500"
                        >
                          Clear Timer
                        </Button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                      <Input
                        type="datetime-local"
                        value={toDatetimeLocalValue(draft.maintenanceEndTime)}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateField(
                            'maintenanceEndTime',
                            val ? new Date(val).toISOString() : ''
                          );
                        }}
                        className="h-10 rounded-xl font-mono text-xs"
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[
                          { label: '+30m', min: 30 },
                          { label: '+1h', min: 60 },
                          { label: '+2h', min: 120 },
                          { label: '+6h', min: 360 },
                        ].map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => handleSetMaintenanceWindowMinutes(preset.min)}
                            className="h-8 px-2.5 rounded-lg border border-border bg-background hover:border-primary text-[11px] font-mono font-bold transition-colors cursor-pointer"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-border/60">
                      <div className="pr-3">
                        <p className="text-xs font-bold text-foreground">
                          Auto-Unlock Portal When Countdown Reaches Zero
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Automatically reopens access to officers once the restoration timestamp passes
                        </p>
                      </div>
                      <Switch
                        checked={draft.maintenanceAutoDisable}
                        onCheckedChange={(checked) =>
                          updateField('maintenanceAutoDisable', checked)
                        }
                      />
                    </div>
                  </div>

                  {/* Exemptions & Bypass Whitelist */}
                  <div className="space-y-4 pt-1">
                    <div className="flex items-center justify-between p-3.5 rounded-2xl border border-border bg-muted/25">
                      <div className="space-y-0.5 pr-3">
                        <div className="flex items-center gap-1.5">
                          <Search className="h-3.5 w-3.5 text-primary" />
                          <p className="text-xs font-bold text-foreground">
                            Allow RID Status Check During Maintenance
                          </p>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Keep /status-check open and show a direct lookup link on the lock screen
                        </p>
                      </div>
                      <Switch
                        checked={draft.maintenanceAllowStatusCheck}
                        onCheckedChange={(checked) =>
                          updateField('maintenanceAllowStatusCheck', checked)
                        }
                      />
                    </div>

                    <div className="space-y-2">
                      <Label className="text-xs font-bold flex items-center gap-1.5">
                        <UserPlus className="h-3.5 w-3.5 text-primary" />
                        Whitelisted Bypass Emails (Non-Admin QA / Lead Officers)
                      </Label>
                      <div className="flex gap-2">
                        <Input
                          type="email"
                          value={whitelistEmailInput}
                          onChange={(e) => setWhitelistEmailInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddWhitelistEmail();
                            }
                          }}
                          placeholder="officer@fayda.gov.et"
                          className="h-10 rounded-xl text-xs"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          onClick={handleAddWhitelistEmail}
                          className="h-10 px-3.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0"
                        >
                          <Plus className="h-3.5 w-3.5 mr-1" />
                          Add
                        </Button>
                      </div>
                      {draft.maintenanceAllowedEmails.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {draft.maintenanceAllowedEmails.map((email) => (
                            <span
                              key={email}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border bg-background text-[11px] font-medium text-foreground"
                            >
                              <span>{email}</span>
                              <button
                                type="button"
                                onClick={() => handleRemoveWhitelistEmail(email)}
                                aria-label={`Remove ${email}`}
                                className="text-muted-foreground hover:text-rose-500 cursor-pointer"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Public Access & Localization */}
              <Card className="glass-card-surface rounded-3xl overflow-hidden">
                <CardHeader className="pb-4 border-b border-border/60">
                  <CardTitle className="text-base font-bold flex items-center gap-2">
                    <Shield className="h-4 w-4 text-primary" />
                    Public Lookup &amp; Localization
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-5 sm:p-6 space-y-5">
                  <div className="flex items-center justify-between p-4 rounded-2xl border border-border bg-muted/25">
                    <div className="space-y-0.5 pr-3">
                      <div className="flex items-center gap-1.5">
                        <p className="text-xs font-bold text-foreground">
                          Public RID Lookup
                        </p>
                        <Globe className="h-3.5 w-3.5 text-primary" />
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Allow citizens to query 29-digit registration status
                      </p>
                    </div>
                    <Switch
                      checked={draft.publicLookupEnabled}
                      onCheckedChange={(checked) =>
                        updateField('publicLookupEnabled', checked)
                      }
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-border/60">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold flex items-center gap-1.5">
                        <Languages className="h-3.5 w-3.5 text-muted-foreground" />
                        Default Bureau Language
                      </Label>
                      <Select
                        value={draft.primaryLanguage}
                        onValueChange={(v) => updateField('primaryLanguage', v)}
                      >
                        <SelectTrigger className="h-10 rounded-xl font-semibold text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="English">English</SelectItem>
                          <SelectItem value="Amharic">አማርኛ (Amharic)</SelectItem>
                          <SelectItem value="Oromo">Afaan Oromoo</SelectItem>
                          <SelectItem value="Somali">Soomaali</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold flex items-center gap-1.5">
                        <CalendarClock className="h-3.5 w-3.5 text-muted-foreground" />
                        Date Display Format
                      </Label>
                      <Input
                        value={draft.dateFormat}
                        onChange={(e) => updateField('dateFormat', e.target.value)}
                        placeholder="MMM dd, yyyy"
                        className="h-10 rounded-xl font-mono text-xs font-bold"
                      />
                    </div>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>

          {/* Footer Reset Defaults */}
          <div className="flex items-center justify-between pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleResetDefaults}
              className="text-xs font-semibold text-muted-foreground hover:text-foreground"
            >
              <RefreshCcw className="mr-1.5 h-3.5 w-3.5" />
              Restore Factory Defaults
            </Button>
            <p className="text-[11px] text-muted-foreground">
              Changes sync live across all active sessions upon publishing.
            </p>
          </div>
        </div>

        {/* Right: Sticky Live App Simulator */}
        <div className="xl:col-span-5 xl:sticky xl:top-24 min-w-0">
          <BrandingLivePreview
            config={draft}
            onFireTestToast={handleFireTestToast}
            onPreviewMaintenance={() => setShowMaintenancePreview(true)}
          />
        </div>
      </div>

      {/* Full-Screen Admin Maintenance Lock Screen Preview Overlay */}
      {showMaintenancePreview && (
        <div className="fixed inset-0 z-[110] bg-background/95 backdrop-blur-xl overflow-y-auto animate-in fade-in duration-200">
          <MaintenanceScreen
            branding={draft}
            isPreviewMode
            onClosePreview={() => setShowMaintenancePreview(false)}
          />
        </div>
      )}
    </div>
  );
}
