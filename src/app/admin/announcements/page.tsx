'use client';

import { useState, useMemo, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Megaphone,
  Send,
  Trash2,
  Loader2,
  ShieldAlert,
  Edit3,
  Globe,
  Users,
  Target,
  History,
  X,
  Pin,
  PinOff,
  Copy,
  FileText,
  Clock,
  Link2,
  Search,
  Eye,
  CheckCircle2,
  Circle,
  Sparkles,
  ArrowUpRight,
  Radio,
  AlertTriangle,
  Info,
  RefreshCw,
} from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { useToast } from '@/hooks/use-toast';
import { cn, safeTimeMs } from '@/lib/utils';
import { isOfficerCurrentlySuspended } from '@/lib/presence';
import { format } from 'date-fns';
import { useFirestore, useCollection, useMemoFirebase, useUser, useDoc } from '@/firebase';
import { collection, query, serverTimestamp, doc, limit } from 'firebase/firestore';
import {
  deleteDocumentNonBlocking,
  addDocumentNonBlocking,
  setDocumentNonBlocking,
  updateDocumentNonBlocking,
} from '@/firebase/non-blocking-updates';
import { Announcement, UserProfile } from '@/lib/types';
import { logAuditAction } from '@/lib/audit';
import { useTranslation } from '@/i18n/language-provider';

type StatusFilter = 'all' | 'active' | 'pinned' | 'draft' | 'expired';
type TypeFilter = 'all' | 'alert' | 'update' | 'info';

interface BroadcastTemplate {
  id: string;
  label: string;
  type: 'info' | 'alert' | 'update';
  title: string;
  content: string;
  ctaHref: string;
  ctaLabel: string;
  isPinned: boolean;
}

const BROADCAST_TEMPLATES: BroadcastTemplate[] = [
  {
    id: 'shift-briefing',
    label: 'Shift Briefing',
    type: 'info',
    title: 'Daily Shift Operational Briefing',
    content:
      'All intake and review officers should verify their assigned daily quotas and confirm active attendance before starting today’s queue.',
    ctaHref: '/daily-registrations',
    ctaLabel: 'Open Daily Queue',
    isPinned: false,
  },
  {
    id: 'sla-deadline',
    label: 'SLA Deadline',
    type: 'alert',
    title: 'Urgent SLA Turnaround Reminder',
    content:
      'Pending verifications approaching the bureau SLA window require immediate attention. Prioritize overdue cases in Status Check before end of shift.',
    ctaHref: '/status-check',
    ctaLabel: 'Review Pending Cases',
    isPinned: true,
  },
  {
    id: 'system-update',
    label: 'System Update',
    type: 'update',
    title: 'Portal Workflow & Performance Enhancement',
    content:
      'A new platform update has been deployed to improve verification throughput and analytics accuracy. Please refresh your workspace if prompted.',
    ctaHref: '/performance',
    ctaLabel: 'View Performance',
    isPinned: false,
  },
  {
    id: 'policy-directive',
    label: 'Policy Directive',
    type: 'alert',
    title: 'Updated Verification Compliance Directive',
    content:
      'Effective immediately, double-verify applicant identity documents and attach clear audit remarks whenever flagging or rejecting submissions.',
    ctaHref: '/support',
    ctaLabel: 'Read Protocol',
    isPinned: true,
  },
];

const CTA_ROUTE_OPTIONS = [
  { value: 'none', label: 'No Action Button' },
  { value: '/status-check', label: 'Status Check (/status-check)' },
  { value: '/daily-registrations', label: 'Daily Registrations (/daily-registrations)' },
  { value: '/full-registration', label: 'Full Registration (/full-registration)' },
  { value: '/performance', label: 'Performance Dashboard (/performance)' },
  { value: '/meetings', label: 'Meetings (/meetings)' },
  { value: '/communication', label: 'Communications (/communication)' },
  { value: '/support', label: 'Support & Guides (/support)' },
];

function toDatetimeLocalValue(iso?: string): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function isAnnouncementExpired(ann: Announcement, nowMs: number): boolean {
  if (!ann.expiresAt) return false;
  const expMs = safeTimeMs(ann.expiresAt);
  return expMs > 0 && expMs <= nowMs;
}

function getAnnouncementStatus(
  ann: Announcement,
  nowMs: number
): 'draft' | 'expired' | 'active' {
  if (ann.status === 'draft') return 'draft';
  if (isAnnouncementExpired(ann, nowMs)) return 'expired';
  return 'active';
}

export default function AdminAnnouncementsPage() {
  const { t } = useTranslation();
  const db = useFirestore();
  const { user } = useUser();
  const { toast } = useToast();

  // Live clock for expiry checks (updates every 60s)
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  // Composer State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [type, setType] = useState<'info' | 'alert' | 'update'>('info');
  const [targetRegion, setTargetRegion] = useState('Global');
  const [targetRole, setTargetRole] = useState<'all' | 'admin' | 'reviewer'>('all');
  const [isPinned, setIsPinned] = useState(false);
  const [expiresAtInput, setExpiresAtInput] = useState('');
  const [ctaHref, setCtaHref] = useState('none');
  const [ctaLabel, setCtaLabel] = useState('');

  // Feed Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');

  // Modals State
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [annToDelete, setAnnToDelete] = useState<{ id: string; title: string } | null>(null);
  const [readersModalAnn, setReadersModalAnn] = useState<Announcement | null>(null);
  const [readersTab, setReadersTab] = useState<'read' | 'unread'>('read');
  const [readersSearch, setReadersSearch] = useState('');

  const userProfileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid]);
  const { data: profile } = useDoc<UserProfile>(userProfileRef);

  const announcementsQuery = useMemoFirebase(() => {
    if (!db || !user) return null;
    return query(collection(db, 'announcements'));
  }, [db, user]);

  const officersQuery = useMemoFirebase(() => {
    if (!db || !user) return null;
    return query(collection(db, 'users'), limit(5000));
  }, [db, user]);

  const { data: rawAnnouncements, isLoading } = useCollection<Announcement>(announcementsQuery);
  const { data: rawOfficers } = useCollection<UserProfile>(officersQuery);

  const activeOfficers = useMemo(() => {
    if (!rawOfficers) return [];
    return rawOfficers.filter((u) => !isOfficerCurrentlySuspended(u, nowMs));
  }, [rawOfficers, nowMs]);

  const announcements = useMemo(() => {
    if (!rawAnnouncements) return [];
    return [...rawAnnouncements].sort((a, b) => {
      const aPinned = a.isPinned ? 1 : 0;
      const bPinned = b.isPinned ? 1 : 0;
      if (aPinned !== bPinned) return bPinned - aPinned;
      return safeTimeMs(b.timestamp || b.date) - safeTimeMs(a.timestamp || a.date);
    });
  }, [rawAnnouncements]);

  const regions = useMemo(() => {
    const set = new Set<string>(['Global', 'Headquarters', 'Regional North', 'Regional South']);
    if (rawOfficers) {
      rawOfficers.forEach((u) => {
        if (u.region && u.region.trim()) set.add(u.region.trim());
      });
    }
    if (announcements) {
      announcements.forEach((a) => {
        if (a.targetRegion && a.targetRegion.trim()) {
          set.add(a.targetRegion.trim());
        }
      });
    }
    return Array.from(set);
  }, [announcements, rawOfficers]);

  const getTargetedOfficersForCriteria = (
    role: 'all' | 'admin' | 'reviewer' | undefined,
    region: string | undefined
  ) => {
    const normalizedRole = role || 'all';
    const normalizedRegion = (region || '').trim().toLowerCase();
    return activeOfficers.filter((officer) => {
      if (normalizedRole !== 'all' && officer.role !== normalizedRole) {
        return false;
      }
      if (normalizedRegion && normalizedRegion !== 'global') {
        const officerRegion = (officer.region || '').trim().toLowerCase();
        if (officerRegion !== normalizedRegion) return false;
      }
      return true;
    });
  };

  const hasOfficerReadAnnouncement = (officer: UserProfile, ann: Announcement): boolean => {
    if (ann.status === 'draft') return false;
    if (officer.readAnnouncementIds?.includes(ann.id)) return true;
    const annTs = safeTimeMs(ann.timestamp || ann.date);
    const lastReadTs = officer.lastAnnouncementReadAt
      ? safeTimeMs(officer.lastAnnouncementReadAt)
      : 0;
    return lastReadTs > 0 && annTs > 0 && lastReadTs >= annTs;
  };

  // Live composer reach estimate
  const composerReachOfficers = useMemo(() => {
    return getTargetedOfficersForCriteria(
      targetRole,
      targetRegion === 'Global' ? '' : targetRegion
    );
  }, [activeOfficers, targetRole, targetRegion]);

  // Summary metrics
  const metrics = useMemo(() => {
    let active = 0;
    let pinned = 0;
    let draft = 0;
    let expired = 0;
    announcements.forEach((a) => {
      const st = getAnnouncementStatus(a, nowMs);
      if (st === 'active') active += 1;
      else if (st === 'draft') draft += 1;
      else if (st === 'expired') expired += 1;
      if (a.isPinned && st !== 'draft') pinned += 1;
    });
    return { total: announcements.length, active, pinned, draft, expired };
  }, [announcements, nowMs]);

  const filteredAnnouncements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return announcements.filter((a) => {
      const st = getAnnouncementStatus(a, nowMs);
      if (statusFilter === 'active' && st !== 'active') return false;
      if (statusFilter === 'draft' && st !== 'draft') return false;
      if (statusFilter === 'expired' && st !== 'expired') return false;
      if (statusFilter === 'pinned' && (!a.isPinned || st === 'draft')) return false;
      if (typeFilter !== 'all' && a.type !== typeFilter) return false;
      if (q) {
        const haystack = [
          a.title,
          a.content,
          a.targetRegion || 'Global',
          a.targetRole || 'all',
          a.author || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [announcements, statusFilter, typeFilter, searchQuery, nowMs]);

  const readersAnalysis = useMemo(() => {
    if (!readersModalAnn) return { read: [] as UserProfile[], unread: [] as UserProfile[], targetCount: 0 };
    const targeted = getTargetedOfficersForCriteria(
      readersModalAnn.targetRole,
      readersModalAnn.targetRegion
    );
    const read: UserProfile[] = [];
    const unread: UserProfile[] = [];
    targeted.forEach((o) => {
      if (hasOfficerReadAnnouncement(o, readersModalAnn)) read.push(o);
      else unread.push(o);
    });
    return { read, unread, targetCount: targeted.length };
  }, [readersModalAnn, activeOfficers]);

  const filteredModalOfficers = useMemo(() => {
    const list = readersTab === 'read' ? readersAnalysis.read : readersAnalysis.unread;
    const q = readersSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((o) =>
      `${o.fullName || ''} ${o.email || ''} ${o.region || ''} ${o.role || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [readersAnalysis, readersTab, readersSearch]);

  const applyExpiryPreset = (hours: number | null) => {
    if (hours === null) {
      setExpiresAtInput('');
      return;
    }
    const targetIso = new Date(Date.now() + hours * 3600 * 1000).toISOString();
    setExpiresAtInput(toDatetimeLocalValue(targetIso));
  };

  const applyTemplate = (tpl: BroadcastTemplate) => {
    setTitle(tpl.title);
    setContent(tpl.content);
    setType(tpl.type);
    setCtaHref(tpl.ctaHref);
    setCtaLabel(tpl.ctaLabel);
    setIsPinned(tpl.isPinned);
    toast({
      title: `Template Applied: ${tpl.label}`,
      description: 'Review targeting and expiry before publishing or saving as a draft.',
    });
  };

  const saveAnnouncement = (saveStatus: 'published' | 'draft') => {
    const trimmedTitle = title.trim();
    const trimmedContent = content.trim();
    if (!trimmedTitle || !trimmedContent || !db || !user) {
      toast({
        variant: 'destructive',
        title: t.adminAnnouncements.draftTitle,
        description: t.adminAnnouncements.draftDesc,
      });
      return;
    }

    let expiresAtIso = '';
    if (expiresAtInput) {
      const parsed = Date.parse(expiresAtInput);
      if (!Number.isFinite(parsed)) {
        toast({
          variant: 'destructive',
          title: 'Invalid Expiry Date',
          description: 'Please select a valid date and time for automatic expiry.',
        });
        return;
      }
      expiresAtIso = new Date(parsed).toISOString();
    }

    const actorName =
      profile?.fullName || user.displayName || user.email?.split('@')[0] || 'Administrator';
    const cleanHref = ctaHref !== 'none' ? ctaHref : '';
    const cleanLabel = cleanHref ? ctaLabel.trim() || 'Open Workspace' : '';

    const payload: Record<string, any> = {
      title: trimmedTitle,
      content: trimmedContent,
      type,
      targetRegion: targetRegion === 'Global' ? '' : targetRegion,
      targetRole,
      isPinned,
      status: saveStatus,
      expiresAt: expiresAtIso,
      ctaHref: cleanHref,
      ctaLabel: cleanLabel,
      author: actorName,
      authorId: user.uid,
      date: format(new Date(), 'yyyy-MM-dd'),
      updatedAt: new Date().toISOString(),
    };

    if (editingId) {
      if (saveStatus === 'published') {
        payload.timestamp = serverTimestamp();
      }
      setDocumentNonBlocking(doc(db, 'announcements', editingId), payload, { merge: true });
      logAuditAction(
        db,
        user,
        actorName,
        'STATUS_UPDATE',
        editingId,
        `Updated broadcast (${saveStatus}): "${trimmedTitle}" [Target: ${targetRegion}/${targetRole}${isPinned ? '/PINNED' : ''}]`
      );
      toast({
        title: saveStatus === 'draft' ? 'Draft Updated' : t.adminAnnouncements.toastModifiedTitle,
        description:
          saveStatus === 'draft'
            ? 'Broadcast draft saved privately and not visible to officers yet.'
            : t.adminAnnouncements.toastModifiedDesc,
      });
    } else {
      payload.timestamp = serverTimestamp();
      addDocumentNonBlocking(collection(db, 'announcements'), payload);
      logAuditAction(
        db,
        user,
        actorName,
        'RECORD_CREATED',
        'broadcast',
        `${saveStatus === 'draft' ? 'Saved draft' : 'Issued'} bureau broadcast: "${trimmedTitle}" [Target: ${targetRegion}/${targetRole}${isPinned ? '/PINNED' : ''}]`
      );
      toast({
        title: saveStatus === 'draft' ? 'Draft Saved' : t.adminAnnouncements.toastPublishedTitle,
        description:
          saveStatus === 'draft'
            ? 'Saved to Drafts. Click "Publish" anytime to push live to targeted officers.'
            : `Live broadcast dispatched to ${composerReachOfficers.length} targeted officer(s).`,
      });
    }

    resetForm();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    saveAnnouncement('published');
  };

  const handleEdit = (ann: Announcement) => {
    setEditingId(ann.id);
    setTitle(ann.title);
    setContent(ann.content);
    setType(ann.type);
    setTargetRegion(ann.targetRegion || 'Global');
    setTargetRole(ann.targetRole || 'all');
    setIsPinned(Boolean(ann.isPinned));
    setExpiresAtInput(toDatetimeLocalValue(ann.expiresAt));
    setCtaHref(ann.ctaHref || 'none');
    setCtaLabel(ann.ctaLabel || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDuplicate = (ann: Announcement) => {
    setEditingId(null);
    setTitle(`${ann.title} (Copy)`);
    setContent(ann.content);
    setType(ann.type);
    setTargetRegion(ann.targetRegion || 'Global');
    setTargetRole(ann.targetRole || 'all');
    setIsPinned(Boolean(ann.isPinned));
    setExpiresAtInput('');
    setCtaHref(ann.ctaHref || 'none');
    setCtaLabel(ann.ctaLabel || '');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    toast({
      title: 'Broadcast Duplicated',
      description: 'Loaded into the composer as a new announcement.',
    });
  };

  const handleTogglePin = (ann: Announcement) => {
    if (!db || !user) return;
    const nextPinned = !ann.isPinned;
    const actorName =
      profile?.fullName || user.displayName || user.email?.split('@')[0] || 'Administrator';
    updateDocumentNonBlocking(doc(db, 'announcements', ann.id), {
      isPinned: nextPinned,
      updatedAt: new Date().toISOString(),
    });
    logAuditAction(
      db,
      user,
      actorName,
      'STATUS_UPDATE',
      ann.id,
      `${nextPinned ? 'Pinned' : 'Unpinned'} broadcast: "${ann.title}"`
    );
    toast({
      title: nextPinned ? 'Broadcast Pinned' : 'Broadcast Unpinned',
      description: nextPinned
        ? 'This directive now stays pinned at the top of officer notification feeds.'
        : 'Returned to standard chronological ordering.',
    });
  };

  const handlePublishDraftNow = (ann: Announcement) => {
    if (!db || !user) return;
    const actorName =
      profile?.fullName || user.displayName || user.email?.split('@')[0] || 'Administrator';
    updateDocumentNonBlocking(doc(db, 'announcements', ann.id), {
      status: 'published',
      date: format(new Date(), 'yyyy-MM-dd'),
      timestamp: serverTimestamp(),
      updatedAt: new Date().toISOString(),
    });
    logAuditAction(
      db,
      user,
      actorName,
      'STATUS_UPDATE',
      ann.id,
      `Published draft broadcast: "${ann.title}"`
    );
    toast({
      title: 'Draft Published Live',
      description: `"${ann.title}" is now visible in targeted officer feeds.`,
    });
  };

  const confirmDelete = () => {
    if (!db || !annToDelete || !user) return;
    const actorName =
      profile?.fullName || user.displayName || user.email?.split('@')[0] || 'Administrator';
    deleteDocumentNonBlocking(doc(db, 'announcements', annToDelete.id));
    logAuditAction(
      db,
      user,
      actorName,
      'RECORD_DELETED',
      annToDelete.id,
      `Purged bureau broadcast: "${annToDelete.title}"`
    );

    toast({
      title: t.adminAnnouncements.toastRemovedTitle,
      description: t.adminAnnouncements.toastRemovedDesc,
    });
    if (editingId === annToDelete.id) resetForm();
    setIsDeleteDialogOpen(false);
    setAnnToDelete(null);
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setContent('');
    setType('info');
    setTargetRegion('Global');
    setTargetRole('all');
    setIsPinned(false);
    setExpiresAtInput('');
    setCtaHref('none');
    setCtaLabel('');
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-20">
      {/* Header & Summary Strip */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-[10px] font-black text-muted-foreground uppercase tracking-[0.28em]">
            {t.adminAnnouncements.eyebrow}
          </p>
          <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-foreground font-headline uppercase leading-none">
            {t.adminAnnouncements.title}
          </h1>
          <p className="text-sm text-muted-foreground">{t.adminAnnouncements.subtitle}</p>
        </div>

        <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground bg-card border border-border rounded-2xl px-4 py-2.5 w-fit">
          <Users className="h-4 w-4 text-primary shrink-0" />
          <span>Active Personnel Directory:</span>
          <span className="font-mono font-black text-foreground tabular-nums">
            {activeOfficers.length}
          </span>
        </div>
      </div>

      {/* Interactive 4-Card KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => setStatusFilter('all')}
          className={cn(
            'text-left p-4 rounded-2xl border transition-all cursor-pointer bg-card',
            statusFilter === 'all'
              ? 'border-primary/50 ring-1 ring-primary/20 shadow-sm'
              : 'border-border hover:border-primary/30'
          )}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              Total Broadcasts
            </span>
            <Megaphone className="h-4 w-4 text-primary" />
          </div>
          <p className="text-2xl font-black text-foreground tabular-nums">{metrics.total}</p>
          <p className="text-[11px] font-medium text-muted-foreground mt-0.5">
            All historical &amp; draft dispatches
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('active')}
          className={cn(
            'text-left p-4 rounded-2xl border transition-all cursor-pointer bg-card',
            statusFilter === 'active'
              ? 'border-emerald-500/50 ring-1 ring-emerald-500/20 shadow-sm'
              : 'border-border hover:border-emerald-500/30'
          )}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              Live Active
            </span>
            <Radio className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="text-2xl font-black text-foreground tabular-nums">{metrics.active}</p>
          <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 mt-0.5">
            Visible in officer feeds now
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('pinned')}
          className={cn(
            'text-left p-4 rounded-2xl border transition-all cursor-pointer bg-card',
            statusFilter === 'pinned'
              ? 'border-amber-500/50 ring-1 ring-amber-500/20 shadow-sm'
              : 'border-border hover:border-amber-500/30'
          )}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              Pinned Directives
            </span>
            <Pin className="h-4 w-4 text-amber-500" />
          </div>
          <p className="text-2xl font-black text-foreground tabular-nums">{metrics.pinned}</p>
          <p className="text-[11px] font-medium text-amber-600 dark:text-amber-400 mt-0.5">
            Priority top-of-feed notices
          </p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter('draft')}
          className={cn(
            'text-left p-4 rounded-2xl border transition-all cursor-pointer bg-card',
            statusFilter === 'draft'
              ? 'border-indigo-500/50 ring-1 ring-indigo-500/20 shadow-sm'
              : 'border-border hover:border-indigo-500/30'
          )}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              Saved Drafts
            </span>
            <FileText className="h-4 w-4 text-indigo-500" />
          </div>
          <p className="text-2xl font-black text-foreground tabular-nums">{metrics.draft}</p>
          <p className="text-[11px] font-medium text-muted-foreground mt-0.5">
            {metrics.expired > 0 ? `${metrics.expired} expired archived` : 'Ready to publish anytime'}
          </p>
        </button>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        {/* Left Composer Column */}
        <section className="xl:col-span-5">
          <Card
            className={cn(
              'border border-border shadow-sm bg-card xl:sticky xl:top-24 rounded-3xl overflow-hidden transition-all',
              editingId && 'ring-2 ring-primary'
            )}
          >
            <CardHeader className="bg-muted/30 border-b border-border p-5 sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base sm:text-lg font-black text-foreground flex items-center gap-2.5 uppercase tracking-tight">
                  {editingId ? (
                    <Edit3 className="h-5 w-5 text-primary shrink-0" />
                  ) : (
                    <Megaphone className="h-5 w-5 text-primary shrink-0" />
                  )}
                  {editingId ? t.adminAnnouncements.editTitle : t.adminAnnouncements.draftTitle}
                </CardTitle>
                {editingId && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={resetForm}
                    className="h-8 px-2.5 rounded-lg text-xs font-bold text-muted-foreground hover:text-destructive whitespace-nowrap shrink-0"
                  >
                    <X className="h-3.5 w-3.5 mr-1" /> Cancel Edit
                  </Button>
                )}
              </div>
              <CardDescription className="text-xs font-medium">
                {editingId ? t.adminAnnouncements.editDesc : t.adminAnnouncements.draftDesc}
              </CardDescription>
            </CardHeader>

            <CardContent className="p-5 sm:p-6 space-y-5">
              {/* Quick Templates */}
              <div className="space-y-2">
                <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest flex items-center gap-1.5">
                  <Sparkles className="h-3 w-3 text-primary" /> Quick Templates
                </Label>
                <div className="grid grid-cols-2 gap-2">
                  {BROADCAST_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => applyTemplate(tpl)}
                      className="text-left px-3 py-2 rounded-xl border border-border bg-background hover:border-primary/40 hover:bg-primary/[0.03] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-bold text-foreground truncate">
                          {tpl.label}
                        </span>
                        <span
                          className={cn(
                            'text-[9px] font-black uppercase px-1.5 py-0.5 rounded shrink-0',
                            tpl.type === 'alert'
                              ? 'bg-destructive/10 text-destructive'
                              : tpl.type === 'update'
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                              : 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                          )}
                        >
                          {tpl.type}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="space-y-1.5">
                  <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">
                    {t.adminAnnouncements.subjectLabel}
                  </Label>
                  <Input
                    placeholder={t.adminAnnouncements.subjectPlaceholder}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                    className="h-11 bg-background border-border rounded-xl font-semibold"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">
                      {t.adminAnnouncements.classificationLabel}
                    </Label>
                    <Select value={type} onValueChange={(v: any) => setType(v)}>
                      <SelectTrigger className="h-10 bg-background border-border rounded-xl font-semibold text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="info" className="text-xs font-semibold">
                          {t.adminAnnouncements.typeInfo}
                        </SelectItem>
                        <SelectItem value="alert" className="text-xs font-semibold">
                          {t.adminAnnouncements.typeAlert}
                        </SelectItem>
                        <SelectItem value="update" className="text-xs font-semibold">
                          {t.adminAnnouncements.typeUpdate}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">
                      {t.adminAnnouncements.targetRankLabel}
                    </Label>
                    <Select value={targetRole} onValueChange={(v: any) => setTargetRole(v)}>
                      <SelectTrigger className="h-10 bg-background border-border rounded-xl font-semibold text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all" className="text-xs font-semibold">
                          {t.adminAnnouncements.rankAll}
                        </SelectItem>
                        <SelectItem value="reviewer" className="text-xs font-semibold">
                          {t.adminAnnouncements.rankReviewer}
                        </SelectItem>
                        <SelectItem value="admin" className="text-xs font-semibold">
                          {t.adminAnnouncements.rankAdmin}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest flex items-center gap-1.5">
                    <Target className="h-3 w-3" /> {t.adminAnnouncements.targetedSectorLabel}
                  </Label>
                  <Select value={targetRegion} onValueChange={setTargetRegion}>
                    <SelectTrigger className="h-10 bg-background border-border rounded-xl font-semibold text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {regions.map((r) => (
                        <SelectItem key={r} value={r} className="text-xs font-semibold">
                          {r === 'Global' ? t.adminAnnouncements.globalSectorText : r}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Live Reach Estimator */}
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-primary/[0.05] border border-primary/15">
                  <div className="flex items-center gap-2 min-w-0">
                    <Users className="h-4 w-4 text-primary shrink-0" />
                    <span className="text-xs font-semibold text-foreground truncate">
                      Estimated Live Reach
                    </span>
                  </div>
                  <Badge
                    variant="secondary"
                    className="font-mono font-bold tabular-nums text-xs shrink-0 whitespace-nowrap"
                  >
                    {composerReachOfficers.length}{' '}
                    {composerReachOfficers.length === 1 ? 'officer' : 'officers'}
                  </Badge>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest">
                      {t.adminAnnouncements.messagePayloadLabel}
                    </Label>
                    <span className="text-[10px] font-mono text-muted-foreground tabular-nums">
                      {content.length} chars
                    </span>
                  </div>
                  <Textarea
                    placeholder={t.adminAnnouncements.messagePlaceholder}
                    className="min-h-[120px] resize-y bg-background border-border rounded-xl text-sm leading-relaxed"
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    required
                  />
                </div>

                {/* Pin to Top Toggle */}
                <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-border bg-muted/20">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Pin className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                      <span className="text-xs font-bold text-foreground">Pin to Top of Feed</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Keep this directive above regular updates for all recipients.
                    </p>
                  </div>
                  <Switch checked={isPinned} onCheckedChange={setIsPinned} />
                </div>

                {/* Auto-Expiry Scheduler */}
                <div className="space-y-2 p-3.5 rounded-xl border border-border bg-muted/20">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest flex items-center gap-1.5">
                      <Clock className="h-3 w-3" /> Auto-Expiry (Optional)
                    </Label>
                    <div className="flex items-center gap-1">
                      {[
                        { label: 'None', hours: null },
                        { label: '24h', hours: 24 },
                        { label: '3d', hours: 72 },
                        { label: '7d', hours: 168 },
                      ].map((preset) => (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => applyExpiryPreset(preset.hours)}
                          className="px-2 py-0.5 rounded-md text-[10px] font-bold border border-border bg-background hover:border-primary/40 text-muted-foreground hover:text-foreground transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <Input
                    type="datetime-local"
                    value={expiresAtInput}
                    onChange={(e) => setExpiresAtInput(e.target.value)}
                    className="h-10 bg-background border-border rounded-xl text-xs font-medium"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Expired notices automatically leave officer feeds while staying archived here.
                  </p>
                </div>

                {/* Optional Action CTA Button */}
                <div className="space-y-2.5 p-3.5 rounded-xl border border-border bg-muted/20">
                  <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest flex items-center gap-1.5">
                    <Link2 className="h-3 w-3" /> Action Link Button (Optional)
                  </Label>
                  <Select value={ctaHref} onValueChange={setCtaHref}>
                    <SelectTrigger className="h-10 bg-background border-border rounded-xl text-xs font-semibold">
                      <SelectValue placeholder="Choose workspace route" />
                    </SelectTrigger>
                    <SelectContent>
                      {CTA_ROUTE_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value} className="text-xs font-medium">
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {ctaHref !== 'none' && (
                    <Input
                      placeholder="Button label (e.g. Open Status Check)"
                      value={ctaLabel}
                      onChange={(e) => setCtaLabel(e.target.value)}
                      className="h-9 bg-background border-border rounded-xl text-xs font-semibold"
                    />
                  )}
                </div>

                {/* Submit Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => saveAnnouncement('draft')}
                    className="h-11 rounded-xl font-bold text-xs uppercase tracking-wider whitespace-nowrap"
                  >
                    <FileText className="mr-1.5 h-4 w-4 shrink-0" />
                    {editingId ? 'Save Draft' : 'Save as Draft'}
                  </Button>
                  <Button
                    type="submit"
                    className="h-11 bg-primary hover:bg-primary/90 text-primary-foreground font-bold uppercase tracking-wider text-xs rounded-xl shadow-sm whitespace-nowrap"
                  >
                    <Send className="mr-1.5 h-4 w-4 shrink-0" />
                    {editingId ? 'Update & Publish' : t.adminAnnouncements.deployBtn}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </section>

        {/* Right Feed Column */}
        <section className="xl:col-span-7 space-y-5">
          {/* Feed Toolbar */}
          <div className="bg-card border border-border rounded-2xl p-4 space-y-3 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-primary shrink-0" />
                <h2 className="text-xs font-black uppercase tracking-[0.2em] text-foreground">
                  {t.adminAnnouncements.historyTitle}
                </h2>
                <Badge variant="secondary" className="font-mono text-[10px] tabular-nums">
                  {filteredAnnouncements.length}
                </Badge>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  placeholder="Search title, content, region..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-8 h-9 rounded-xl text-xs bg-background"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-border">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `All (${metrics.total})` },
                    { id: 'active', label: `Active (${metrics.active})` },
                    { id: 'pinned', label: `Pinned (${metrics.pinned})` },
                    { id: 'draft', label: `Drafts (${metrics.draft})` },
                    { id: 'expired', label: `Expired (${metrics.expired})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={cn(
                      'px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap',
                      statusFilter === tab.id
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <Select value={typeFilter} onValueChange={(v: any) => setTypeFilter(v)}>
                <SelectTrigger className="h-8 w-[140px] rounded-lg text-xs font-semibold bg-background">
                  <SelectValue placeholder="All Types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs font-semibold">
                    All Types
                  </SelectItem>
                  <SelectItem value="alert" className="text-xs font-semibold">
                    {t.adminAnnouncements.typeAlert}
                  </SelectItem>
                  <SelectItem value="update" className="text-xs font-semibold">
                    {t.adminAnnouncements.typeUpdate}
                  </SelectItem>
                  <SelectItem value="info" className="text-xs font-semibold">
                    {t.adminAnnouncements.typeInfo}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Broadcast Cards */}
          <div className="space-y-4">
            {isLoading ? (
              <div className="flex justify-center py-32">
                <Loader2 className="h-9 w-9 animate-spin text-primary opacity-30" />
              </div>
            ) : (
              filteredAnnouncements.map((ann) => {
                const status = getAnnouncementStatus(ann, nowMs);
                const targeted = getTargetedOfficersForCriteria(ann.targetRole, ann.targetRegion);
                const readCount =
                  status === 'draft'
                    ? 0
                    : targeted.filter((o) => hasOfficerReadAnnouncement(o, ann)).length;
                const readPct =
                  targeted.length > 0 ? Math.round((readCount / targeted.length) * 100) : 0;

                return (
                  <Card
                    key={ann.id}
                    className={cn(
                      'border border-border shadow-sm hover:shadow-md transition-all rounded-2xl bg-card overflow-hidden',
                      ann.isPinned && status === 'active' && 'border-amber-500/40',
                      status === 'draft' && 'border-dashed bg-muted/15',
                      status === 'expired' && 'opacity-80'
                    )}
                  >
                    <CardContent className="p-5 sm:p-6 space-y-4">
                      {/* Title & Badges Row */}
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="space-y-2 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-md border',
                                ann.type === 'alert'
                                  ? 'bg-destructive/10 text-destructive border-destructive/20'
                                  : ann.type === 'update'
                                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20'
                                  : 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20'
                              )}
                            >
                              {ann.type === 'alert' ? (
                                <AlertTriangle className="h-3 w-3" />
                              ) : ann.type === 'update' ? (
                                <RefreshCw className="h-3 w-3" />
                              ) : (
                                <Info className="h-3 w-3" />
                              )}
                              {ann.type === 'alert'
                                ? t.adminAnnouncements.typeAlert
                                : ann.type === 'info'
                                ? t.adminAnnouncements.typeInfo
                                : t.adminAnnouncements.typeUpdate}
                            </span>

                            {ann.isPinned && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/25">
                                <Pin className="h-3 w-3" /> Pinned
                              </span>
                            )}

                            {status === 'draft' && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-md bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-500/25">
                                <FileText className="h-3 w-3" /> Draft
                              </span>
                            )}

                            {status === 'expired' && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-md bg-muted text-muted-foreground border border-border">
                                <Clock className="h-3 w-3" /> Expired
                              </span>
                            )}
                          </div>

                          <h3 className="text-base sm:text-lg font-bold text-foreground tracking-tight leading-snug break-words">
                            {ann.title}
                          </h3>
                        </div>

                        {/* Always-visible crisp action buttons */}
                        <div className="flex items-center gap-1 shrink-0">
                          {status === 'draft' && (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => handlePublishDraftNow(ann)}
                              className="h-8 px-2.5 rounded-lg text-[11px] font-bold whitespace-nowrap"
                            >
                              <Send className="h-3.5 w-3.5 mr-1" /> Publish
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title={ann.isPinned ? 'Unpin broadcast' : 'Pin to top'}
                            className={cn(
                              'h-8 w-8 rounded-lg',
                              ann.isPinned
                                ? 'text-amber-600 bg-amber-500/10 hover:bg-amber-500/20'
                                : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                            )}
                            onClick={() => handleTogglePin(ann)}
                          >
                            {ann.isPinned ? (
                              <PinOff className="h-4 w-4" />
                            ) : (
                              <Pin className="h-4 w-4" />
                            )}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="Duplicate into composer"
                            className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                            onClick={() => handleDuplicate(ann)}
                          >
                            <Copy className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="Edit broadcast"
                            className="h-8 w-8 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary/10"
                            onClick={() => handleEdit(ann)}
                          >
                            <Edit3 className="h-4 w-4" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="Delete broadcast"
                            className="h-8 w-8 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            onClick={() => {
                              setAnnToDelete({ id: ann.id, title: ann.title });
                              setIsDeleteDialogOpen(true);
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>

                      {/* Body */}
                      <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap break-words">
                        {ann.content}
                      </p>

                      {/* Optional CTA Preview */}
                      {ann.ctaHref && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/[0.06] border border-primary/15 text-xs font-semibold text-primary">
                          <Link2 className="h-3.5 w-3.5 shrink-0" />
                          <span>{ann.ctaLabel || 'Open Workspace'}</span>
                          <span className="text-[11px] text-muted-foreground font-mono">
                            ({ann.ctaHref})
                          </span>
                          <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                        </div>
                      )}

                      {/* Live Read Receipts Bar (for non-drafts) */}
                      {status !== 'draft' && (
                        <div className="p-3 rounded-xl bg-muted/35 border border-border/70 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 font-semibold text-foreground">
                              <Eye className="h-3.5 w-3.5 text-primary shrink-0" />
                              <span>Read Receipts:</span>
                              <span className="font-mono font-bold tabular-nums">
                                {readCount} / {targeted.length}
                              </span>
                              <span className="text-muted-foreground font-mono tabular-nums">
                                ({readPct}%)
                              </span>
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setReadersModalAnn(ann);
                                setReadersTab('read');
                                setReadersSearch('');
                              }}
                              className="h-7 px-2.5 rounded-lg text-[11px] font-bold whitespace-nowrap"
                            >
                              Inspect Readers
                            </Button>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                            <div
                              className="h-full rounded-full bg-primary transition-all duration-300"
                              style={{ width: `${Math.min(100, Math.max(0, readPct))}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {/* Metadata Footer */}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-3 border-t border-border/60 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                          <Globe className="h-3.5 w-3.5 opacity-70" />
                          {ann.targetRegion || t.adminAnnouncements.globalSectorText}
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                          <Users className="h-3.5 w-3.5 opacity-70" />
                          {ann.targetRole === 'admin'
                            ? t.adminAnnouncements.rankAdmin
                            : ann.targetRole === 'reviewer'
                            ? t.adminAnnouncements.rankReviewer
                            : t.adminAnnouncements.allUnitsText}
                        </span>
                        <span className="font-medium">
                          {t.adminAnnouncements.issuedPrefix.replace('{date}', ann.date)}
                          {ann.author ? ` • ${ann.author}` : ''}
                        </span>
                        {ann.expiresAt && (
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 font-semibold ml-auto',
                              status === 'expired'
                                ? 'text-destructive'
                                : 'text-amber-600 dark:text-amber-400'
                            )}
                          >
                            <Clock className="h-3.5 w-3.5" />
                            {status === 'expired' ? 'Expired' : 'Expires'}{' '}
                            {format(new Date(ann.expiresAt), 'MMM d, HH:mm')}
                          </span>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}

            {!isLoading && filteredAnnouncements.length === 0 && (
              <div className="flex flex-col items-center justify-center py-24 bg-card rounded-3xl border border-dashed border-border text-center px-6">
                <Megaphone className="h-12 w-12 mb-4 text-muted-foreground/30" />
                <p className="text-sm font-bold text-foreground">
                  {announcements.length === 0
                    ? t.adminAnnouncements.emptyTitle
                    : 'No broadcasts match your current filters'}
                </p>
                <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                  {announcements.length === 0
                    ? t.adminAnnouncements.emptyDesc
                    : 'Try clearing the search box or switching the status/type filter.'}
                </p>
                {announcements.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearchQuery('');
                      setStatusFilter('all');
                      setTypeFilter('all');
                    }}
                    className="mt-4 rounded-xl text-xs font-bold"
                  >
                    Reset Filters
                  </Button>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Readers Inspection Modal */}
      <Dialog
        open={Boolean(readersModalAnn)}
        onOpenChange={(open) => {
          if (!open) setReadersModalAnn(null);
        }}
      >
        <DialogContent className="max-w-lg rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-black uppercase tracking-tight pr-6">
              <Eye className="h-5 w-5 text-primary shrink-0" />
              Read Receipt Inspector
            </DialogTitle>
            <DialogDescription className="text-xs break-words">
              {readersModalAnn?.title} — targeted to{' '}
              <span className="font-semibold text-foreground">
                {readersAnalysis.targetCount} active officer(s)
              </span>
              .
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setReadersTab('read')}
                className={cn(
                  'flex-1 py-2 px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer flex items-center justify-center gap-1.5',
                  readersTab === 'read'
                    ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-400'
                    : 'bg-background border-border text-muted-foreground hover:text-foreground'
                )}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Read ({readersAnalysis.read.length})
              </button>
              <button
                type="button"
                onClick={() => setReadersTab('unread')}
                className={cn(
                  'flex-1 py-2 px-3 rounded-xl text-xs font-bold border transition-colors cursor-pointer flex items-center justify-center gap-1.5',
                  readersTab === 'unread'
                    ? 'bg-amber-500/10 border-amber-500/40 text-amber-700 dark:text-amber-400'
                    : 'bg-background border-border text-muted-foreground hover:text-foreground'
                )}
              >
                <Circle className="h-3.5 w-3.5" />
                Unread ({readersAnalysis.unread.length})
              </button>
            </div>

            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Filter officers by name, email, or region..."
                value={readersSearch}
                onChange={(e) => setReadersSearch(e.target.value)}
                className="pl-8 h-9 rounded-xl text-xs"
              />
            </div>

            <div className="max-h-72 overflow-y-auto divide-y divide-border rounded-xl border border-border bg-muted/15">
              {filteredModalOfficers.length > 0 ? (
                filteredModalOfficers.map((officer, index) => (
                  <div
                    key={officer.id || officer.email || `officer-${index}`}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-foreground truncate">
                        {officer.fullName || officer.email}
                      </p>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {officer.email} {officer.region ? `• ${officer.region}` : ''}
                      </p>
                    </div>
                    <Badge variant="outline" className="text-[10px] uppercase font-bold shrink-0">
                      {officer.role}
                    </Badge>
                  </div>
                ))
              ) : (
                <div className="py-10 text-center text-xs text-muted-foreground">
                  No officers in this list.
                </div>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent className="rounded-3xl border-border shadow-2xl bg-popover max-w-md p-0 overflow-hidden">
          <div className="p-6 text-center space-y-4">
            <div className="mx-auto bg-destructive/10 p-4 rounded-2xl w-fit">
              <ShieldAlert className="h-8 w-8 text-destructive" />
            </div>
            <div className="space-y-2">
              <AlertDialogTitle className="text-xl font-black text-foreground tracking-tight uppercase">
                {t.adminAnnouncements.deleteTitle}
              </AlertDialogTitle>
              <AlertDialogDescription className="text-xs sm:text-sm text-muted-foreground leading-relaxed break-words">
                {t.adminAnnouncements.deleteDescPrefix}{' '}
                <span className="text-foreground font-bold">&quot;{annToDelete?.title}&quot;</span>.{' '}
                {t.adminAnnouncements.deleteDescSuffix}
              </AlertDialogDescription>
            </div>
          </div>
          <AlertDialogFooter className="bg-muted/30 p-4 flex-col sm:flex-col gap-2">
            <AlertDialogAction
              onClick={confirmDelete}
              className="w-full h-11 bg-destructive hover:bg-destructive/90 text-white font-bold uppercase tracking-wider text-xs rounded-xl"
            >
              {t.adminAnnouncements.confirmDeleteBtn}
            </AlertDialogAction>
            <AlertDialogCancel className="w-full h-10 rounded-xl font-bold uppercase text-[11px] tracking-wider border-none bg-transparent hover:bg-card">
              {t.adminAnnouncements.cancelDeleteBtn}
            </AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
