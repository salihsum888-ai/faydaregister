"use client"

import { useMemo, useState, useEffect } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import {
  Users,
  Loader2,
  Trash2,
  Edit2,
  ShieldAlert,
  Search,
  Filter,
  FileSpreadsheet,
  FileText,
  Clock,
  CheckCircle2,
  X,
  Eye,
  Smartphone,
  Ban,
  UserCheck,
  KeyRound,
  Copy,
  Check,
  ShieldCheck,
} from 'lucide-react';
import { OfficerFormModal } from '@/components/admin/officer-form-modal';
import { useFirestore, useCollection, useMemoFirebase, useUser, useDoc } from '@/firebase';
import { collection, query, limit, doc } from 'firebase/firestore';
import { UserProfile } from '@/lib/types';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import { deleteDocumentNonBlocking, updateDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import { logAuditAction } from '@/lib/audit';
import { format } from 'date-fns';
import { Checkbox } from '@/components/ui/checkbox';
import { TablePagination } from '@/components/ui/table-pagination';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import Link from 'next/link';
import { cn, safeFormatDate, commitBatchOperations } from '@/lib/utils';
import { useTranslation } from '@/i18n/language-provider';
import {
  isUserTrulyOnline,
  isOfficerCurrentlySuspended,
  formatRealTimePresence,
  PresenceLabels,
} from '@/lib/presence';

import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

const SUSPENSION_REASON_PRESETS = [
  'Pending security & compliance audit',
  'Policy violation — temporary administrative hold',
  'Extended leave / inactive field assignment',
  'Lost device or credential protection hold',
];

const SUSPENSION_DURATIONS = [
  { id: 'indefinite', label: 'Indefinite', hours: 0 },
  { id: '24h', label: '24 Hours', hours: 24 },
  { id: '3d', label: '3 Days', hours: 72 },
  { id: '7d', label: '7 Days', hours: 168 },
  { id: '30d', label: '30 Days', hours: 720 },
] as const;

function toDatetimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function OfficerManagementPage() {
  const { t, formatDate } = useTranslation();
  const { user: currentUser } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  const [presenceTick, setPresenceTick] = useState(0);

  useEffect(() => {
    const iv = setInterval(() => setPresenceTick((n) => n + 1), 15_000);
    return () => clearInterval(iv);
  }, []);

  const presenceLabels: PresenceLabels = useMemo(
    () => ({
      onlineNow: t.communication.onlineNow,
      offlineStatus: t.communication.offlineStatus,
      lastSeenJustNow: t.communication.lastSeenJustNow,
      lastSeenMinsAgo: t.communication.lastSeenMinsAgo,
      lastSeenTodayAt: t.communication.lastSeenTodayAt,
      lastSeenYesterdayAt: t.communication.lastSeenYesterdayAt,
      lastSeenDate: t.communication.lastSeenDate,
    }),
    [t]
  );

  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [regionFilter, setRegionFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'active' | 'suspended' | 'online' | 'onduty' | 'mfa_off'
  >('all');
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;
  const [isExporting, setIsExporting] = useState(false);
  const [copiedEmailId, setCopiedEmailId] = useState<string | null>(null);

  // Selection & Bulk State
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);
  const [isConfirmBulkPurgeOpen, setIsConfirmBulkPurgeOpen] = useState(false);

  // Suspension Modal State (supports single officer OR bulk suspension)
  const [isSuspendModalOpen, setIsSuspendModalOpen] = useState(false);
  const [suspendTarget, setSuspendTarget] = useState<UserProfile | 'bulk' | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [suspendDuration, setSuspendDuration] = useState<string>('indefinite');
  const [suspendCustomUntil, setSuspendCustomUntil] = useState('');
  const [isSuspending, setIsSuspending] = useState(false);

  // Reset 2FA Secret Confirmation State
  const [officerToResetMfa, setOfficerToResetMfa] = useState<UserProfile | null>(null);

  // Deletion State
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [officerToDelete, setOfficerToDelete] = useState<UserProfile | null>(null);

  const userProfileRef = useMemoFirebase(() => {
    if (!db || !currentUser?.uid) return null;
    return doc(db, 'users', currentUser.uid);
  }, [db, currentUser?.uid]);
  const { data: profile } = useDoc<UserProfile>(userProfileRef);

  const usersQuery = useMemoFirebase(() => {
    if (!db || !currentUser) return null;
    return query(collection(db, 'users'), limit(10000));
  }, [db, currentUser]);

  const { data: allOfficers, isLoading } = useCollection<UserProfile>(usersQuery);

  const regions = useMemo(() => {
    if (!allOfficers) return [];
    return Array.from(
      new Set(allOfficers.map((o) => o.region).filter((r): r is string => Boolean(r)))
    );
  }, [allOfficers]);

  const filteredOfficers = useMemo(() => {
    void presenceTick;
    if (!allOfficers) return [];
    return allOfficers.filter((o) => {
      const q = searchTerm.toLowerCase();
      const matchesSearch =
        (o.fullName || '').toLowerCase().includes(q) ||
        (o.email || '').toLowerCase().includes(q) ||
        (o.region || '').toLowerCase().includes(q) ||
        (o.cluster || '').toLowerCase().includes(q);
      const matchesRole = roleFilter === 'all' || o.role === roleFilter;
      const matchesRegion = regionFilter === 'all' || o.region === regionFilter;

      const suspended = isOfficerCurrentlySuspended(o);
      const online = isUserTrulyOnline(o);
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'suspended' && suspended) ||
        (statusFilter === 'active' && !suspended) ||
        (statusFilter === 'online' && online && !suspended) ||
        (statusFilter === 'onduty' && Boolean(o.isDutyActive) && !suspended) ||
        (statusFilter === 'mfa_off' && o.twoFactorEnabled === false);

      return matchesSearch && matchesRole && matchesRegion && matchesStatus;
    });
  }, [allOfficers, searchTerm, roleFilter, regionFilter, statusFilter, presenceTick]);

  // Pagination Logic
  const totalPages = Math.ceil(filteredOfficers.length / itemsPerPage);
  const paginatedOfficers = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredOfficers.slice(start, start + itemsPerPage);
  }, [filteredOfficers, currentPage]);

  const selectableOnPage = useMemo(
    () => paginatedOfficers.filter((o) => o.id !== currentUser?.uid),
    [paginatedOfficers, currentUser?.uid]
  );

  const allOnPageSelected =
    selectableOnPage.length > 0 && selectableOnPage.every((o) => selectedIds.has(o.id));

  const toggleSelectAll = () => {
    const next = new Set(selectedIds);
    if (allOnPageSelected) {
      selectableOnPage.forEach((o) => next.delete(o.id));
    } else {
      selectableOnPage.forEach((o) => next.add(o.id));
    }
    setSelectedIds(next);
  };

  const toggleSelectRow = (id: string) => {
    if (id === currentUser?.uid) return;
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const stats = useMemo(() => {
    void presenceTick;
    if (!allOfficers) {
      return { total: 0, admins: 0, reviewers: 0, onDuty: 0, online: 0, suspended: 0 };
    }
    return {
      total: allOfficers.length,
      admins: allOfficers.filter((o) => o.role === 'admin').length,
      reviewers: allOfficers.filter((o) => o.role === 'reviewer').length,
      onDuty: allOfficers.filter((o) => o.isDutyActive && !isOfficerCurrentlySuspended(o)).length,
      online: allOfficers.filter((o) => isUserTrulyOnline(o) && !isOfficerCurrentlySuspended(o)).length,
      suspended: allOfficers.filter((o) => isOfficerCurrentlySuspended(o)).length,
    };
  }, [allOfficers, presenceTick]);

  const handleCopyEmail = (officer: UserProfile) => {
    if (!officer.email) return;
    navigator.clipboard.writeText(officer.email);
    setCopiedEmailId(officer.id);
    setTimeout(() => setCopiedEmailId((prev) => (prev === officer.id ? null : prev)), 1800);
    toast({
      variant: 'info',
      title: 'Email Copied',
      description: officer.email,
    });
  };

  const openSuspendModal = (target: UserProfile | 'bulk') => {
    if (target !== 'bulk' && target.id === currentUser?.uid) {
      toast({
        variant: 'destructive',
        title: 'Cannot Suspend Self',
        description: 'You cannot suspend your own active administrator account.',
      });
      return;
    }
    if (target !== 'bulk' && target.role === 'admin') {
      toast({
        variant: 'warning',
        title: 'Administrator Protection',
        description: 'Demote an administrator to Officer role first before suspending.',
      });
      return;
    }
    setSuspendTarget(target);
    setSuspendReason(
      target !== 'bulk' && target.suspendedReason
        ? target.suspendedReason
        : SUSPENSION_REASON_PRESETS[0]
    );
    setSuspendDuration('indefinite');
    setSuspendCustomUntil('');
    setIsSuspendModalOpen(true);
  };

  const computeSuspendedUntilIso = (): string => {
    if (suspendDuration === 'custom' && suspendCustomUntil) {
      const parsed = new Date(suspendCustomUntil);
      return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
    }
    const preset = SUSPENSION_DURATIONS.find((d) => d.id === suspendDuration);
    if (preset && preset.hours > 0) {
      return new Date(Date.now() + preset.hours * 3600_000).toISOString();
    }
    return '';
  };

  const handleConfirmSuspend = async () => {
    if (!db || !currentUser || !suspendTarget) return;
    const cleanedReason =
      suspendReason.trim() || 'Administrative hold pending compliance verification.';
    const untilIso = computeSuspendedUntilIso();
    const nowIso = new Date().toISOString();
    const actorName = profile?.fullName || currentUser.email?.split('@')[0] || 'Admin';

    setIsSuspending(true);
    try {
      const suspensionPayload = {
        isSuspended: true,
        suspendedReason: cleanedReason,
        suspendedAt: nowIso,
        suspendedUntil: untilIso,
        suspendedBy: actorName,
        isDutyActive: false,
        isOnline: false,
        updatedAt: nowIso,
      };

      if (suspendTarget === 'bulk') {
        const eligibleIds = Array.from(selectedIds).filter((id) => {
          const match = allOfficers?.find((o) => o.id === id);
          return match && match.id !== currentUser.uid && match.role !== 'admin';
        });
        if (eligibleIds.length === 0) {
          toast({
            variant: 'warning',
            title: 'No Eligible Officers',
            description: 'Only non-admin officers can be suspended.',
          });
          setIsSuspendModalOpen(false);
          return;
        }
        const ops = eligibleIds.map(
          (id) => (batch: import('firebase/firestore').WriteBatch) =>
            batch.update(doc(db, 'users', id), suspensionPayload)
        );
        await commitBatchOperations(db, ops);
        logAuditAction(
          db,
          currentUser,
          actorName,
          'PERSONNEL_MODIFIED',
          'bulk_suspend',
          `Suspended ${eligibleIds.length} officer accounts. Reason: ${cleanedReason}${untilIso ? ` (Auto-lift: ${untilIso})` : ''}`
        );
        toast({
          variant: 'warning',
          title: 'Officers Suspended',
          description: `Suspended ${eligibleIds.length} officer account(s) immediately.`,
        });
        setSelectedIds(new Set());
      } else {
        updateDocumentNonBlocking(doc(db, 'users', suspendTarget.id), suspensionPayload);
        logAuditAction(
          db,
          currentUser,
          actorName,
          'PERSONNEL_MODIFIED',
          suspendTarget.id,
          `Suspended ${suspendTarget.fullName} (${suspendTarget.email}). Reason: ${cleanedReason}${untilIso ? ` (Auto-lift: ${untilIso})` : ''}`
        );
        toast({
          variant: 'warning',
          title: 'Officer Suspended',
          description: `${suspendTarget.fullName} has been locked out immediately.`,
        });
      }
      setIsSuspendModalOpen(false);
      setSuspendTarget(null);
    } finally {
      setIsSuspending(false);
    }
  };

  const handleReactivateOfficer = (officer: UserProfile) => {
    if (!db || !currentUser) return;
    const actorName = profile?.fullName || currentUser.email?.split('@')[0] || 'Admin';
    updateDocumentNonBlocking(doc(db, 'users', officer.id), {
      isSuspended: false,
      suspendedReason: '',
      suspendedAt: '',
      suspendedUntil: '',
      suspendedBy: '',
      updatedAt: new Date().toISOString(),
    });
    logAuditAction(
      db,
      currentUser,
      actorName,
      'PERSONNEL_MODIFIED',
      officer.id,
      `Reactivated suspended account for ${officer.fullName} (${officer.email}).`
    );
    toast({
      variant: 'success',
      title: 'Officer Reactivated',
      description: `${officer.fullName} can now sign in and access the portal again.`,
    });
  };

  const handleBulkReactivate = async () => {
    if (!db || !currentUser || selectedIds.size === 0) return;
    setIsBulkProcessing(true);
    const actorName = profile?.fullName || currentUser.email?.split('@')[0] || 'Admin';
    const nowIso = new Date().toISOString();
    try {
      const ops = Array.from(selectedIds).map(
        (id) => (batch: import('firebase/firestore').WriteBatch) =>
          batch.update(doc(db, 'users', id), {
            isSuspended: false,
            suspendedReason: '',
            suspendedAt: '',
            suspendedUntil: '',
            suspendedBy: '',
            updatedAt: nowIso,
          })
      );
      await commitBatchOperations(db, ops);
      logAuditAction(
        db,
        currentUser,
        actorName,
        'PERSONNEL_MODIFIED',
        'bulk_reactivate',
        `Reactivated ${selectedIds.size} officer account(s).`
      );
      toast({
        variant: 'success',
        title: 'Accounts Reactivated',
        description: `Restored access for ${selectedIds.size} selected officer(s).`,
      });
      setSelectedIds(new Set());
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const handleBulkToggle2FA = async (enable: boolean) => {
    if (!db || !currentUser || selectedIds.size === 0) return;
    setIsBulkProcessing(true);
    const actorName = profile?.fullName || currentUser.email?.split('@')[0] || 'Admin';
    const nowIso = new Date().toISOString();
    try {
      const ops = Array.from(selectedIds).map(
        (id) => (batch: import('firebase/firestore').WriteBatch) =>
          batch.update(doc(db, 'users', id), {
            twoFactorEnabled: enable,
            updatedAt: nowIso,
          })
      );
      await commitBatchOperations(db, ops);
      logAuditAction(
        db,
        currentUser,
        actorName,
        'PERSONNEL_MODIFIED',
        'bulk_2fa',
        `${enable ? 'Enabled' : 'Disabled'} 2FA for ${selectedIds.size} selected officer(s).`
      );
      toast({
        variant: 'info',
        title: `2FA ${enable ? 'Enabled' : 'Disabled'}`,
        description: `Updated authenticator requirement for ${selectedIds.size} officer(s).`,
      });
      setSelectedIds(new Set());
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const handleToggleOfficer2FA = (officer: UserProfile) => {
    if (!db || !currentUser) return;
    const currentlyEnabled = officer.twoFactorEnabled !== false;
    const nextState = !currentlyEnabled;
    updateDocumentNonBlocking(doc(db, 'users', officer.id), {
      twoFactorEnabled: nextState,
      updatedAt: new Date().toISOString(),
    });
    logAuditAction(
      db,
      currentUser,
      profile?.fullName || 'Admin',
      'PERSONNEL_MODIFIED',
      officer.id,
      `${nextState ? 'Enabled' : 'Disabled'} Google Authenticator (2FA) for ${officer.fullName}.`
    );
    toast({
      title: t.adminOfficers.toast2faToggledTitle,
      description: t.adminOfficers.toast2faToggledDesc
        .replace('{name}', officer.fullName)
        .replace(
          '{status}',
          nextState ? t.adminOfficers.mfaOnBadge : t.adminOfficers.mfaOffBadge
        ),
    });
  };

  const handleConfirmResetMfaSecret = () => {
    if (!db || !currentUser || !officerToResetMfa) return;
    const actorName = profile?.fullName || currentUser.email?.split('@')[0] || 'Admin';
    updateDocumentNonBlocking(doc(db, 'users', officerToResetMfa.id), {
      twoFactorSecret: '',
      twoFactorEnabled: true,
      updatedAt: new Date().toISOString(),
    });
    logAuditAction(
      db,
      currentUser,
      actorName,
      'PERSONNEL_MODIFIED',
      officerToResetMfa.id,
      `Reset 2FA authenticator secret for ${officerToResetMfa.fullName} (must re-enroll QR on next sign-in).`
    );
    toast({
      variant: 'info',
      title: '2FA Authenticator Reset',
      description: `${officerToResetMfa.fullName} will scan a fresh QR code on their next sign-in.`,
    });
    setOfficerToResetMfa(null);
  };

  const handleBulkPurge = async () => {
    if (!db || selectedIds.size === 0 || !currentUser) return;

    setIsBulkProcessing(true);
    const count = selectedIds.size;
    const actorName = profile?.fullName || currentUser.email?.split('@')[0] || 'Admin';
    const ops: Array<(batch: import('firebase/firestore').WriteBatch) => void> = [];

    selectedIds.forEach((id) => {
      ops.push((batch) => batch.delete(doc(db, 'users', id)));
      ops.push((batch) => batch.delete(doc(db, 'admin_users', id)));
    });

    try {
      await commitBatchOperations(db, ops);

      logAuditAction(
        db,
        currentUser,
        actorName,
        'RECORD_DELETED',
        'bulk_personnel_purge',
        `Personnel Purge: Permanently revoked access for ${count} officials.`
      );

      toast({
        title: t.adminOfficers.toastRevokedTitle,
        description: t.adminOfficers.toastRevokedDesc.replace('{count}', String(count)),
        variant: 'destructive',
      });
      setSelectedIds(new Set());
      setIsConfirmBulkPurgeOpen(false);
    } catch {
      toast({
        variant: 'destructive',
        title: t.adminOfficers.toastBulkFailedTitle,
        description: t.adminOfficers.toastBulkFailedDesc,
      });
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const handleExportExcel = () => {
    if (filteredOfficers.length === 0 || !currentUser || !db) return;
    setIsExporting(true);
    const actorName = profile?.fullName || currentUser.email?.split('@')[0] || 'Admin';

    const exportData = filteredOfficers.map((o) => ({
      'Full Name': o.fullName,
      Email: o.email,
      Role: o.role,
      'Account Status': isOfficerCurrentlySuspended(o) ? 'Suspended' : 'Active',
      'Suspension Reason': isOfficerCurrentlySuspended(o) ? o.suspendedReason || '' : '',
      Region: o.region || '',
      Cluster: o.cluster || '',
      '2FA Enabled': o.twoFactorEnabled !== false ? 'ON' : 'OFF',
      'Last Active': safeFormatDate(o.lastSeenAt || o.updatedAt, 'yyyy-MM-dd HH:mm', 'N/A'),
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Personnel');
    XLSX.writeFile(wb, `Bureau_Personnel_${format(new Date(), 'yyyyMMdd')}.xlsx`);

    logAuditAction(
      db,
      currentUser,
      actorName,
      'PERFORMANCE_REVIEW',
      'personnel_management',
      `Personnel: Generated XLS employee archive for ${filteredOfficers.length} records.`
    );

    toast({ title: t.adminOfficers.toastExcelTitle, description: t.adminOfficers.toastExcelDesc });
    setTimeout(() => setIsExporting(false), 800);
  };

  const handleExportPDF = () => {
    if (filteredOfficers.length === 0 || !currentUser || !db) return;
    setIsExporting(true);
    const actorName = profile?.fullName || currentUser.email?.split('@')[0] || 'Admin';

    const pdf = new jsPDF('l', 'mm', 'a4');
    pdf.text(t.adminOfficers.pdfHeaderTitle, 14, 15);
    const rows = filteredOfficers.map((o) => [
      o.fullName || '',
      o.email || '',
      o.role || '',
      isOfficerCurrentlySuspended(o) ? 'Suspended' : 'Active',
      o.region || '',
      o.cluster || '',
      safeFormatDate(o.lastSeenAt || o.updatedAt, 'MMM dd', '-'),
    ]);

    autoTable(pdf, {
      startY: 25,
      head: [['Signature', 'Email', 'Clearance', 'Status', 'Region', 'Sector', 'Last Sync']],
      body: rows,
      theme: 'striped',
      headStyles: { fillColor: [15, 23, 42] },
    });

    pdf.save(`Bureau_Personnel_Ledger_${format(new Date(), 'yyyyMMdd')}.pdf`);

    logAuditAction(
      db,
      currentUser,
      actorName,
      'PERFORMANCE_REVIEW',
      'personnel_management',
      `Personnel: Generated PDF employee archive for ${filteredOfficers.length} records.`
    );

    toast({ title: t.adminOfficers.toastPdfTitle, description: t.adminOfficers.toastPdfDesc });
    setTimeout(() => setIsExporting(false), 800);
  };

  const initiateDelete = (officer: UserProfile) => {
    if (officer.id === currentUser?.uid) {
      toast({
        title: t.adminOfficers.toastSelfDeleteTitle,
        description: t.adminOfficers.toastSelfDeleteDesc,
        variant: 'destructive',
      });
      return;
    }
    setOfficerToDelete(officer);
    setIsDeleteDialogOpen(true);
  };

  const confirmDelete = async () => {
    if (!db || !officerToDelete || !currentUser) return;

    setIsDeleting(true);
    const actorName = profile?.fullName || currentUser.email?.split('@')[0] || 'Admin';
    try {
      await deleteDocumentNonBlocking(doc(db, 'users', officerToDelete.id));
      if (officerToDelete.role === 'admin') {
        await deleteDocumentNonBlocking(doc(db, 'admin_users', officerToDelete.id));
      }

      logAuditAction(
        db,
        currentUser,
        actorName,
        'PERSONNEL_MODIFIED',
        officerToDelete.id,
        `Revoked bureau access for ${officerToDelete.fullName} (${officerToDelete.email}).`
      );

      toast({
        title: t.adminOfficers.toastPurgedTitle,
        description: t.adminOfficers.toastPurgedDesc.replace('{name}', officerToDelete.fullName),
        variant: 'destructive',
      });
      setIsDeleteDialogOpen(false);
    } catch {
      toast({
        title: t.adminOfficers.toastDeleteFailedTitle,
        description: t.adminOfficers.toastDeleteFailedDesc,
        variant: 'destructive',
      });
    } finally {
      setIsDeleting(false);
      setOfficerToDelete(null);
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-700 pb-20">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="space-y-1">
          <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest">
            {t.adminOfficers.eyebrow}
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground">
            {t.adminOfficers.title}
          </h1>
          <p className="text-sm text-muted-foreground max-w-xl">
            {t.adminOfficers.subtitle}
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <Button
            onClick={handleExportExcel}
            disabled={isExporting}
            variant="outline"
            title="Export Excel"
            className="h-10 px-3.5 rounded-xl border-emerald-500/25 text-emerald-600 dark:text-emerald-400 font-bold text-xs bg-card whitespace-nowrap"
          >
            {isExporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileSpreadsheet className="h-4 w-4 mr-1.5" />
            )}
            Excel
          </Button>
          <Button
            onClick={handleExportPDF}
            disabled={isExporting}
            variant="outline"
            title="Export PDF"
            className="h-10 px-3.5 rounded-xl border-rose-500/25 text-rose-600 dark:text-rose-400 font-bold text-xs bg-card whitespace-nowrap"
          >
            {isExporting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <FileText className="h-4 w-4 mr-1.5" />
            )}
            PDF
          </Button>
          <OfficerFormModal mode="add" />
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatSummary
          label={t.adminOfficers.statTotalLabel}
          value={stats.total}
          delta={`${stats.online} online`}
          subText={t.adminOfficers.statTotalSub}
          tone="neutral"
        />
        <StatSummary
          label={t.adminOfficers.statDutyLabel}
          value={stats.onDuty}
          delta={`${stats.total ? Math.round((stats.onDuty / stats.total) * 100) : 0}%`}
          subText={t.adminOfficers.statDutySub}
          tone="emerald"
        />
        <StatSummary
          label={t.adminOfficers.statFieldLabel}
          value={stats.reviewers}
          delta={`${stats.admins} admins`}
          subText={t.adminOfficers.statFieldSub}
          tone="blue"
        />
        <StatSummary
          label="Suspended Accounts"
          value={stats.suspended}
          delta={stats.suspended > 0 ? 'Locked out' : 'All clear'}
          subText="Restricted from portal access"
          tone={stats.suspended > 0 ? 'rose' : 'emerald'}
          onClick={() => {
            setStatusFilter((prev) => (prev === 'suspended' ? 'all' : 'suspended'));
            setCurrentPage(1);
          }}
        />
      </div>

      {/* Main Directory Table Card */}
      <Card className="glass-card-surface rounded-2xl overflow-hidden relative">
        {/* Bulk Command Matrix */}
        {selectedIds.size > 0 && (
          <div className="bg-slate-900 text-white px-5 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 animate-in slide-in-from-top duration-200">
            <p className="text-xs font-bold tabular-nums">
              {t.adminOfficers.selectedCount.replace('{count}', String(selectedIds.size))}
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2.5 text-xs text-amber-300 hover:bg-amber-500/20 hover:text-amber-200 whitespace-nowrap"
                onClick={() => openSuspendModal('bulk')}
                disabled={isBulkProcessing}
              >
                <Ban className="mr-1.5 h-3.5 w-3.5" />
                Suspend
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2.5 text-xs text-emerald-300 hover:bg-emerald-500/20 hover:text-emerald-200 whitespace-nowrap"
                onClick={handleBulkReactivate}
                disabled={isBulkProcessing}
              >
                <UserCheck className="mr-1.5 h-3.5 w-3.5" />
                Reactivate
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2.5 text-xs text-sky-300 hover:bg-sky-500/20 hover:text-sky-200 whitespace-nowrap"
                onClick={() => handleBulkToggle2FA(true)}
                disabled={isBulkProcessing}
              >
                <Smartphone className="mr-1.5 h-3.5 w-3.5" />
                2FA On
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2.5 text-xs text-slate-300 hover:bg-white/10 hover:text-white whitespace-nowrap"
                onClick={() => handleBulkToggle2FA(false)}
                disabled={isBulkProcessing}
              >
                2FA Off
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2.5 text-xs text-rose-400 hover:bg-rose-600 hover:text-white whitespace-nowrap"
                onClick={() => setIsConfirmBulkPurgeOpen(true)}
                disabled={isBulkProcessing}
              >
                {isBulkProcessing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                )}
                {t.adminOfficers.purgeAccessBtn}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 px-2.5 text-xs text-slate-400 hover:text-white hover:bg-white/10 whitespace-nowrap"
                onClick={() => setSelectedIds(new Set())}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}

        {/* Search & Filter Control Bar */}
        <div className="px-5 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-border/70">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              placeholder={t.adminOfficers.searchPlaceholder}
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full pl-9 pr-3 h-9 rounded-lg border border-border bg-background/70 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={statusFilter}
              onValueChange={(v: any) => {
                setStatusFilter(v);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="h-9 w-[145px] rounded-lg text-xs font-medium">
                <SelectValue placeholder="All Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs font-medium">All Status</SelectItem>
                <SelectItem value="active" className="text-xs font-medium">Active Only</SelectItem>
                <SelectItem value="suspended" className="text-xs font-medium">Suspended</SelectItem>
                <SelectItem value="online" className="text-xs font-medium">Online Now</SelectItem>
                <SelectItem value="onduty" className="text-xs font-medium">On Duty</SelectItem>
                <SelectItem value="mfa_off" className="text-xs font-medium">2FA Disabled</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={roleFilter}
              onValueChange={(v) => {
                setRoleFilter(v);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="h-9 w-[135px] rounded-lg text-xs font-medium">
                <SelectValue placeholder={t.adminOfficers.allRanks} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs font-medium">{t.adminOfficers.allRanks}</SelectItem>
                <SelectItem value="admin" className="text-xs font-medium">{t.adminOfficers.rankAdmin}</SelectItem>
                <SelectItem value="reviewer" className="text-xs font-medium">{t.adminOfficers.rankOfficer}</SelectItem>
              </SelectContent>
            </Select>

            <Select
              value={regionFilter}
              onValueChange={(v) => {
                setRegionFilter(v);
                setCurrentPage(1);
              }}
            >
              <SelectTrigger className="h-9 w-[145px] rounded-lg text-xs font-medium">
                <SelectValue placeholder={t.adminOfficers.allRegions} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs font-medium">{t.adminOfficers.allRegions}</SelectItem>
                {regions.map((r) => (
                  <SelectItem key={r} value={r} className="text-xs font-medium">{r}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              variant="outline"
              size="icon"
              onClick={() => {
                setSearchTerm('');
                setRoleFilter('all');
                setRegionFilter('all');
                setStatusFilter('all');
                setCurrentPage(1);
              }}
              title={t.adminOfficers.resetFiltersTooltip}
              className="h-9 w-9 rounded-lg"
            >
              <Filter className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-6 space-y-4">
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-4 py-3 border-b border-border/50 last:border-none"
                >
                  <div className="flex items-center gap-4">
                    <Skeleton className="h-10 w-10 rounded-full" />
                    <div className="space-y-2">
                      <Skeleton className="h-4 w-40 rounded" />
                      <Skeleton className="h-3 w-28 rounded" />
                    </div>
                  </div>
                  <Skeleton className="h-6 w-20 rounded-md hidden sm:block" />
                  <Skeleton className="h-8 w-24 rounded-lg" />
                </div>
              ))}
            </div>
          ) : paginatedOfficers && paginatedOfficers.length > 0 ? (
            <>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/40">
                    <TableRow className="border-b border-border/70 hover:bg-transparent h-11">
                      <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">
                        <div className="flex items-center gap-3">
                          <Checkbox checked={allOnPageSelected} onCheckedChange={toggleSelectAll} />
                          <span>{t.adminOfficers.colName}</span>
                        </div>
                      </TableHead>
                      <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">
                        {t.adminOfficers.colLastSync}
                      </TableHead>
                      <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground hidden lg:table-cell whitespace-nowrap">
                        {t.adminOfficers.colRole}
                      </TableHead>
                      <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground hidden sm:table-cell whitespace-nowrap">
                        {t.adminOfficers.colRegion}
                      </TableHead>
                      <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">
                        Account Status
                      </TableHead>
                      <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">
                        {t.adminOfficers.col2fa}
                      </TableHead>
                      <TableHead className="h-11 px-4 text-right whitespace-nowrap">
                        {t.adminOfficers.colAction}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paginatedOfficers.map((officer) => {
                      void presenceTick;
                      const isMe = officer.id === currentUser?.uid;
                      const suspended = isOfficerCurrentlySuspended(officer);
                      const trulyOnline = !suspended && isUserTrulyOnline(officer);

                      return (
                        <TableRow
                          key={officer.id}
                          className={cn(
                            'hover:bg-muted/35 transition-colors group border-b border-border/50 h-16',
                            selectedIds.has(officer.id) && 'bg-primary/5',
                            suspended && 'bg-rose-500/[0.04] dark:bg-rose-500/[0.06]'
                          )}
                        >
                          <TableCell className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              {!isMe ? (
                                <Checkbox
                                  checked={selectedIds.has(officer.id)}
                                  onCheckedChange={() => toggleSelectRow(officer.id)}
                                />
                              ) : (
                                <span className="w-4" />
                              )}
                              <div className="relative shrink-0">
                                <Avatar
                                  className={cn(
                                    'h-8 w-8 border',
                                    suspended
                                      ? 'border-rose-400/60 opacity-75'
                                      : 'border-border'
                                  )}
                                >
                                  <AvatarImage src={officer.profilePhoto} />
                                  <AvatarFallback className="font-semibold text-[10px] bg-muted text-foreground">
                                    {(officer.fullName || 'OF').substring(0, 2).toUpperCase()}
                                  </AvatarFallback>
                                </Avatar>
                                <span
                                  className={cn(
                                    'absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-background',
                                    suspended
                                      ? 'bg-rose-500'
                                      : trulyOnline
                                        ? 'bg-emerald-500'
                                        : 'bg-slate-300 dark:bg-slate-600'
                                  )}
                                />
                              </div>
                              <div className="min-w-0">
                                <p className="text-[13px] font-semibold text-foreground whitespace-nowrap flex items-center gap-1.5">
                                  <span className={cn(suspended && 'line-through opacity-75')}>
                                    {officer.fullName}
                                  </span>
                                  {isMe && (
                                    <span className="text-[10px] font-bold bg-primary/10 text-primary px-1.5 py-0.5 rounded">
                                      {t.adminOfficers.youBadge}
                                    </span>
                                  )}
                                </p>
                                <div className="flex items-center gap-1.5">
                                  <p className="text-[11px] text-muted-foreground truncate max-w-[180px]">
                                    {officer.email}
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyEmail(officer)}
                                    title="Copy email"
                                    className="text-muted-foreground/60 hover:text-primary transition-colors cursor-pointer"
                                  >
                                    {copiedEmailId === officer.id ? (
                                      <Check className="h-3 w-3 text-emerald-500" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                  </button>
                                </div>
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="px-4 py-3 whitespace-nowrap">
                            <div className="flex flex-col">
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1.5 text-[12px] font-semibold',
                                  suspended
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : trulyOnline
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-muted-foreground'
                                )}
                              >
                                <span
                                  className={cn(
                                    'h-2 w-2 rounded-full shrink-0',
                                    suspended
                                      ? 'bg-rose-500'
                                      : trulyOnline
                                        ? 'bg-emerald-500'
                                        : 'bg-slate-300 dark:bg-slate-600'
                                  )}
                                />
                                {suspended
                                  ? 'Access Locked'
                                  : formatRealTimePresence(officer, presenceLabels)}
                              </span>
                              {(officer.lastSeenAt || officer.updatedAt) && (
                                <span className="text-[10px] text-muted-foreground font-mono">
                                  {formatDate((officer.lastSeenAt || officer.updatedAt)!, {
                                    month: 'short',
                                    day: 'numeric',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </span>
                              )}
                            </div>
                          </TableCell>

                          <TableCell className="px-4 py-3 hidden lg:table-cell whitespace-nowrap">
                            <span className="text-[12.5px] font-medium text-foreground/85 capitalize">
                              {officer.role === 'admin'
                                ? t.adminOfficers.roleAdminText
                                : t.adminOfficers.roleReviewerText}
                            </span>
                          </TableCell>

                          <TableCell className="px-4 py-3 hidden sm:table-cell whitespace-nowrap">
                            <span className="text-[12.5px] text-muted-foreground">
                              {officer.region || '—'}
                              {officer.cluster ? ` · ${officer.cluster}` : ''}
                            </span>
                          </TableCell>

                          <TableCell className="px-4 py-3 whitespace-nowrap">
                            {suspended ? (
                              <div className="space-y-0.5">
                                <span
                                  title={officer.suspendedReason || 'Suspended'}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/25"
                                >
                                  <Ban className="h-3 w-3" />
                                  Suspended
                                </span>
                                {officer.suspendedUntil && (
                                  <p className="text-[10px] font-mono text-muted-foreground flex items-center gap-1">
                                    <Clock className="h-2.5 w-2.5" />
                                    Until {safeFormatDate(officer.suspendedUntil, 'MMM dd, HH:mm', 'Scheduled')}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span
                                className={cn(
                                  'inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-semibold',
                                  officer.isDutyActive
                                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                                    : 'bg-muted text-muted-foreground'
                                )}
                              >
                                {officer.isDutyActive
                                  ? t.adminOfficers.statusActiveDuty
                                  : 'Active'}
                              </span>
                            )}
                          </TableCell>

                          <TableCell className="px-4 py-3 whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleToggleOfficer2FA(officer)}
                                title={t.adminOfficers.toggle2faTooltip}
                                className={cn(
                                  'inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer',
                                  officer.twoFactorEnabled !== false
                                    ? 'bg-blue-500/12 text-blue-600 hover:bg-blue-500/20 dark:text-blue-400'
                                    : 'bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-400'
                                )}
                              >
                                <Smartphone className="h-3 w-3" />
                                {officer.twoFactorEnabled !== false
                                  ? t.adminOfficers.mfaOnBadge
                                  : t.adminOfficers.mfaOffBadge}
                              </button>
                              {officer.twoFactorSecret && (
                                <button
                                  type="button"
                                  onClick={() => setOfficerToResetMfa(officer)}
                                  title="Reset 2FA QR Secret (forces re-enrollment on new device)"
                                  className="h-6 w-6 rounded-md inline-flex items-center justify-center text-muted-foreground hover:text-amber-600 hover:bg-amber-500/10 transition-colors cursor-pointer"
                                >
                                  <KeyRound className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </TableCell>

                          <TableCell className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              {!isMe && officer.role !== 'admin' && (
                                suspended ? (
                                  <button
                                    type="button"
                                    onClick={() => handleReactivateOfficer(officer)}
                                    title="Reactivate suspended officer"
                                    className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1 text-[11px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/25 transition-colors cursor-pointer whitespace-nowrap"
                                  >
                                    <UserCheck className="h-3.5 w-3.5" />
                                    Reactivate
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openSuspendModal(officer)}
                                    title="Suspend officer account"
                                    className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-muted-foreground hover:text-amber-600 hover:bg-amber-500/10 transition-colors cursor-pointer"
                                  >
                                    <Ban className="h-4 w-4" />
                                  </button>
                                )
                              )}

                              <Link
                                href={`/performance?officerId=${officer.id}`}
                                title={t.adminOfficers.viewDossierTooltip}
                                className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-muted-foreground hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-500/10 transition-colors"
                              >
                                <Eye className="h-4 w-4" />
                              </Link>

                              <OfficerFormModal
                                mode="edit"
                                officer={officer}
                                trigger={
                                  <button
                                    type="button"
                                    title={t.adminOfficers.editOfficerTooltip}
                                    className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                                  >
                                    <Edit2 className="h-4 w-4" />
                                  </button>
                                }
                              />

                              <button
                                type="button"
                                title={t.adminOfficers.revokeOfficerTooltip}
                                onClick={() => initiateDelete(officer)}
                                disabled={isMe}
                                className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-muted-foreground hover:text-rose-600 hover:bg-rose-500/10 disabled:opacity-30 transition-colors cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <TablePagination
                currentPage={currentPage}
                totalPages={totalPages}
                totalItems={filteredOfficers.length}
                shownItems={paginatedOfficers.length}
                itemLabel={t.adminOfficers.itemLabel}
                onPageChange={setCurrentPage}
              />
            </>
          ) : (
            <div className="flex flex-col items-center justify-center h-[320px] text-muted-foreground">
              <Users className="h-10 w-10 opacity-40 mb-3" />
              <p className="text-xs font-semibold">{t.adminOfficers.noMatchingOfficers}</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Suspend Officer Modal (Single or Bulk) */}
      <Dialog open={isSuspendModalOpen} onOpenChange={setIsSuspendModalOpen}>
        <DialogContent className="rounded-3xl max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-extrabold">
              <Ban className="h-5 w-5 text-amber-500" />
              {suspendTarget === 'bulk'
                ? `Suspend ${selectedIds.size} Selected Officer(s)`
                : `Suspend ${suspendTarget?.fullName || 'Officer'}`}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Suspended accounts are immediately locked out across all devices. You can set a scheduled automatic lift time or suspend indefinitely.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Quick Reason Chips */}
            <div className="space-y-1.5">
              <Label className="text-xs font-bold">Quick Reason Templates</Label>
              <div className="flex flex-wrap gap-1.5">
                {SUSPENSION_REASON_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setSuspendReason(preset)}
                    className={cn(
                      'px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer',
                      suspendReason === preset
                        ? 'border-primary bg-primary/10 text-primary font-semibold'
                        : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-bold">Suspension Reason (Shown to Officer)</Label>
              <Textarea
                rows={2}
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                placeholder="Explain why this account is being temporarily suspended..."
                className="rounded-xl text-xs"
              />
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-bold">Suspension Duration</Label>
              <div className="flex flex-wrap gap-1.5">
                {SUSPENSION_DURATIONS.map((dur) => (
                  <button
                    key={dur.id}
                    type="button"
                    onClick={() => setSuspendDuration(dur.id)}
                    className={cn(
                      'h-8 px-3 rounded-lg border text-xs font-bold transition-all cursor-pointer',
                      suspendDuration === dur.id
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-background text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {dur.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setSuspendDuration('custom')}
                  className={cn(
                    'h-8 px-3 rounded-lg border text-xs font-bold transition-all cursor-pointer',
                    suspendDuration === 'custom'
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  )}
                >
                  Custom Date
                </button>
              </div>

              {suspendDuration === 'custom' && (
                <Input
                  type="datetime-local"
                  value={toDatetimeLocalValue(suspendCustomUntil)}
                  onChange={(e) =>
                    setSuspendCustomUntil(
                      e.target.value ? new Date(e.target.value).toISOString() : ''
                    )
                  }
                  className="h-10 rounded-xl font-mono text-xs mt-2"
                />
              )}
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsSuspendModalOpen(false)}
              className="rounded-xl text-xs font-bold"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleConfirmSuspend}
              disabled={isSuspending}
              className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"
            >
              {isSuspending ? (
                <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
              ) : (
                <Ban className="h-3.5 w-3.5 mr-1.5" />
              )}
              Confirm Suspension
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reset 2FA Secret Confirmation */}
      <AlertDialog
        open={Boolean(officerToResetMfa)}
        onOpenChange={(open) => !open && setOfficerToResetMfa(null)}
      >
        <AlertDialogContent className="rounded-3xl max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-lg font-extrabold">
              <KeyRound className="h-5 w-5 text-amber-500" />
              Reset 2FA Authenticator?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs leading-relaxed">
              This clears the saved authenticator secret for{' '}
              <strong className="text-foreground">{officerToResetMfa?.fullName}</strong>. They will be prompted to scan a new Google Authenticator QR code on their next sign-in.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl text-xs font-bold">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmResetMfaSecret}
              className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"
            >
              Reset 2FA Secret
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Single Purge Confirmation */}
      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent className="rounded-3xl sm:rounded-[32px] border-none shadow-2xl bg-popover max-w-md p-0">
          <div className="p-5 sm:p-8 text-center space-y-4 sm:space-y-6">
            <div className="mx-auto bg-destructive/10 p-4 sm:p-5 rounded-2xl w-fit">
              {isDeleting ? (
                <Loader2 className="h-8 w-8 sm:h-10 sm:w-10 text-destructive animate-spin" />
              ) : (
                <ShieldAlert className="h-8 w-8 sm:h-10 sm:w-10 text-destructive" />
              )}
            </div>
            <div className="space-y-2">
              <AlertDialogTitle className="text-xl sm:text-2xl font-black text-foreground tracking-tighter uppercase leading-tight">
                {isDeleting
                  ? t.adminOfficers.singleDeleteTitleDeleting
                  : t.adminOfficers.singleDeleteTitle}
              </AlertDialogTitle>
              <AlertDialogDescription className="text-xs sm:text-sm text-muted-foreground leading-relaxed font-medium break-words">
                {isDeleting
                  ? t.adminOfficers.singleDeleteDescDeleting.replace(
                      '{name}',
                      officerToDelete?.fullName || ''
                    )
                  : t.adminOfficers.singleDeleteDesc.replace(
                      '{name}',
                      officerToDelete?.fullName || ''
                    )}
              </AlertDialogDescription>
            </div>
          </div>
          <AlertDialogFooter className="bg-muted/30 p-4 sm:p-6 flex-col sm:flex-col gap-2.5">
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                confirmDelete();
              }}
              disabled={isDeleting}
              className="w-full h-12 sm:h-14 bg-destructive hover:bg-destructive/90 text-white font-black uppercase tracking-widest text-xs rounded-2xl shadow-xl shadow-destructive/10 transition-all active:scale-[0.98]"
            >
              {isDeleting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                t.adminOfficers.singleDeleteConfirmBtn
              )}
            </AlertDialogAction>
            {!isDeleting && (
              <AlertDialogCancel className="w-full h-11 rounded-2xl font-bold uppercase text-[10px] tracking-widest border-none bg-transparent hover:bg-card">
                {t.adminOfficers.singleDeleteCancelBtn}
              </AlertDialogCancel>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk Purge Confirmation */}
      <AlertDialog open={isConfirmBulkPurgeOpen} onOpenChange={setIsConfirmBulkPurgeOpen}>
        <AlertDialogContent className="rounded-3xl sm:rounded-[32px] border-none shadow-2xl bg-popover max-w-md p-0">
          <div className="p-5 sm:p-8 text-center space-y-4 sm:space-y-6">
            <div className="mx-auto bg-destructive/10 p-4 sm:p-5 rounded-2xl w-fit">
              {isBulkProcessing ? (
                <Loader2 className="h-8 w-8 sm:h-10 sm:w-10 text-destructive animate-spin" />
              ) : (
                <ShieldAlert className="h-8 w-8 sm:h-10 sm:w-10 text-destructive" />
              )}
            </div>
            <div className="space-y-2">
              <AlertDialogTitle className="text-xl sm:text-2xl font-black text-foreground tracking-tighter uppercase leading-tight">
                {isBulkProcessing
                  ? t.adminOfficers.bulkDeleteTitleDeleting
                  : t.adminOfficers.bulkDeleteTitle}
              </AlertDialogTitle>
              <AlertDialogDescription className="text-xs sm:text-sm text-muted-foreground leading-relaxed font-medium break-words">
                {isBulkProcessing
                  ? t.adminOfficers.bulkDeleteDescDeleting
                  : t.adminOfficers.bulkDeleteDesc.replace(
                      '{count}',
                      String(selectedIds.size)
                    )}
              </AlertDialogDescription>
            </div>
          </div>
          <AlertDialogFooter className="bg-muted/30 p-4 sm:p-6 flex-col sm:flex-col gap-2.5">
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleBulkPurge();
              }}
              disabled={isBulkProcessing}
              className="w-full h-12 sm:h-14 bg-destructive hover:bg-destructive/90 text-white font-black uppercase tracking-widest text-xs rounded-2xl shadow-xl shadow-destructive/10 active:scale-[0.98] transition-all"
            >
              {isBulkProcessing ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                t.adminOfficers.bulkDeleteConfirmBtn
              )}
            </AlertDialogAction>
            {!isBulkProcessing && (
              <AlertDialogCancel className="w-full h-11 rounded-2xl font-bold uppercase text-[10px] tracking-widest border-none bg-transparent hover:bg-card">
                {t.adminOfficers.bulkDeleteCancelBtn}
              </AlertDialogCancel>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function StatSummary({
  label,
  value,
  delta,
  subText,
  tone = 'neutral',
  onClick,
}: {
  label: string;
  value: number;
  delta: string;
  subText: string;
  tone?: 'neutral' | 'emerald' | 'blue' | 'rose';
  onClick?: () => void;
}) {
  const toneColor =
    tone === 'rose'
      ? 'text-rose-600 dark:text-rose-400'
      : tone === 'emerald'
        ? 'text-emerald-600 dark:text-emerald-400'
        : tone === 'blue'
          ? 'text-blue-600 dark:text-blue-400'
          : 'text-primary';

  return (
    <Card
      onClick={onClick}
      className={cn(
        'glass-card-surface rounded-2xl overflow-hidden transition-all',
        onClick && 'cursor-pointer hover:border-primary/40'
      )}
    >
      <CardContent className="p-5 space-y-3">
        <p className="text-xs font-semibold text-muted-foreground">{label}</p>
        <p className="text-3xl font-extrabold text-foreground tracking-tight font-mono tabular-nums leading-none">
          {value.toLocaleString()}
        </p>
        <div className="flex items-center gap-2 pt-0.5">
          <span className={cn('text-xs font-bold tabular-nums', toneColor)}>
            {delta}
          </span>
          <span className="text-[11px] text-muted-foreground truncate">
            {subText}
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
