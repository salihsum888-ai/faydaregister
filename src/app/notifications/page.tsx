'use client';

import { useState, useMemo, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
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
import {
  Bell,
  CheckCheck,
  Trash2,
  Loader2,
  Megaphone,
  MessageSquare,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Activity,
  ShieldCheck,
  Search,
  Check,
  Plus,
  Sparkles,
  Globe,
  Users,
  Pin,
} from 'lucide-react';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Notification, Announcement, Conversation, UserProfile } from '@/lib/types';
import { cn, safeTimeMs, safeParseDate } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { useFirestore, useUser, useCollection, useMemoFirebase, useDoc } from '@/firebase';
import { collection, query, doc, where, serverTimestamp } from 'firebase/firestore';
import {
  updateDocumentNonBlocking,
  deleteDocumentNonBlocking,
  addDocumentNonBlocking,
} from '@/firebase/non-blocking-updates';
import { format } from 'date-fns';
import Link from 'next/link';
import { logAuditAction } from '@/lib/audit';
import { useTranslation } from '@/i18n/language-provider';

type CategoryFilter = 'all' | 'announcement' | 'message' | 'personal';

export default function NotificationsPage() {
  const { user, isUserLoading } = useUser();
  const db = useFirestore();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isBroadcastModalOpen, setIsBroadcastModalOpen] = useState(false);
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastContent, setBroadcastContent] = useState('');
  const [broadcastType, setBroadcastType] = useState<'info' | 'alert' | 'update'>('info');
  const [broadcastTargetRole, setBroadcastTargetRole] = useState<'all' | 'reviewer' | 'admin'>('all');
  const [isPublishing, setIsPublishing] = useState(false);
  const { toast } = useToast();
  const { t, formatDate, formatNumber } = useTranslation();

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const userProfileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid]);
  const { data: profile } = useDoc<UserProfile>(userProfileRef);
  const isAdmin = profile?.role === 'admin';

  const notificationsQuery = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return query(collection(db, 'users', user.uid, 'notifications'));
  }, [db, user?.uid]);

  const announcementsQuery = useMemoFirebase(() => {
    if (!db || !user) return null;
    return query(collection(db, 'announcements'));
  }, [db, user?.uid]);

  const convsQuery = useMemoFirebase(() => {
    if (!db || !user) return null;
    return query(collection(db, 'conversations'), where('members', 'array-contains', user.uid));
  }, [db, user]);

  const { data: notifications, isLoading: isNotisLoading } =
    useCollection<Notification>(notificationsQuery);
  const { data: announcements, isLoading: isAnnLoading } =
    useCollection<Announcement>(announcementsQuery);
  const { data: conversations, isLoading: isConvsLoading } =
    useCollection<Conversation>(convsQuery);

  const getTs = (d: any) => safeTimeMs(d);

  const combinedItems = useMemo(() => {
    const combined: any[] = [];

    if (notifications) {
      notifications.forEach((n) => {
        const parsedDate = safeParseDate(n.createdAt) || new Date();
        combined.push({
          ...n,
          category: 'personal',
          createdAt: parsedDate.toISOString(),
          sortDate: parsedDate,
        });
      });
    }

    if (announcements) {
      const lastRead = profile?.lastAnnouncementReadAt
        ? getTs(profile.lastAnnouncementReadAt)
        : 0;
      const readSet = new Set(profile?.readAnnouncementIds || []);
      const dismissedSet = new Set(profile?.dismissedAnnouncementIds || []);
      const userRole = profile?.role || 'reviewer';
      const userRegion = (profile?.region || '').trim().toLowerCase();

      const nowMs = Date.now();
      announcements.forEach((a) => {
        if (dismissedSet.has(a.id)) return;
        if (a.status === 'draft') return;
        if (a.expiresAt) {
          const expMs = getTs(a.expiresAt);
          if (expMs > 0 && expMs <= nowMs) return;
        }

        // Enforce role & region targeting for non-admin staff
        if (userRole !== 'admin') {
          if (a.targetRole && a.targetRole !== 'all' && a.targetRole !== userRole) {
            return;
          }
          const targetReg = (a.targetRegion || '').trim().toLowerCase();
          if (targetReg && targetReg !== 'global' && userRegion && targetReg !== userRegion) {
            return;
          }
        }

        const annTs = a.timestamp ? getTs(a.timestamp) : getTs(a.date);
        const parsedAnnDate = safeParseDate(a.timestamp || a.date) || new Date();
        const isRead = readSet.has(a.id) || (lastRead > 0 && annTs > 0 && annTs <= lastRead);

        combined.push({
          ...a,
          category: 'announcement',
          isRead,
          message: a.content,
          actionHref: a.ctaHref || undefined,
          actionLabel: a.ctaLabel || undefined,
          createdAt: parsedAnnDate.toISOString(),
          sortDate: parsedAnnDate,
        });
      });
    }

    if (conversations && user?.uid) {
      const lastMsgRead = profile?.lastMessageReadAt ? getTs(profile.lastMessageReadAt) : 0;
      const unreadConvs = conversations.filter((c) => {
        if (c.isMeetingRoom) return false;
        if (c.lastSenderId && c.lastSenderId === user.uid) return false;
        const lastMsgTs = getTs(c.lastTimestamp);
        if (!lastMsgTs) return false;
        const convReadTs = c.lastReadBy?.[user.uid] ? getTs(c.lastReadBy[user.uid]) : 0;
        const effectiveReadTs = Math.max(convReadTs, lastMsgRead);
        return lastMsgTs > effectiveReadTs;
      });

      unreadConvs.forEach((c) => {
        const channelLabel =
          c.type === 'group'
            ? c.name || 'Team Channel'
            : c.lastSenderName || 'Direct Message';
        const msgDate = safeParseDate(c.lastTimestamp) || new Date();
        combined.push({
          id: `msg-alert-${c.id}`,
          convId: c.id,
          title: `Unread Message: ${channelLabel}`,
          message: c.lastMessage || 'New message received.',
          type: 'warning',
          category: 'message',
          isRead: false,
          createdAt: msgDate.toISOString(),
          sortDate: msgDate,
          actionHref: `/communication?convId=${encodeURIComponent(c.id)}`,
        });
      });
    }

    return combined.sort((a, b) => {
      const aPinned = a.category === 'announcement' && a.isPinned ? 1 : 0;
      const bPinned = b.category === 'announcement' && b.isPinned ? 1 : 0;
      if (aPinned !== bPinned) return bPinned - aPinned;
      return getTs(b.sortDate) - getTs(a.sortDate);
    });
  }, [notifications, announcements, conversations, profile, user?.uid]);

  const categoryCounts = useMemo(() => {
    const counts = {
      all: combinedItems.length,
      unread: 0,
      announcement: 0,
      message: 0,
      personal: 0,
    };
    combinedItems.forEach((item) => {
      if (!item.isRead) counts.unread += 1;
      if (item.category === 'announcement') counts.announcement += 1;
      else if (item.category === 'message') counts.message += 1;
      else if (item.category === 'personal') counts.personal += 1;
    });
    return counts;
  }, [combinedItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return combinedItems.filter((item) => {
      if (filter === 'unread' && item.isRead) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (q) {
        return (
          (item.title || '').toLowerCase().includes(q) ||
          (item.message || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [combinedItems, filter, categoryFilter, searchQuery]);

  // Pagination Logic
  useEffect(() => {
    setCurrentPage(1);
  }, [filter, categoryFilter, searchQuery]);

  const totalPages = Math.ceil(filteredItems.length / itemsPerPage);
  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredItems.slice(start, start + itemsPerPage);
  }, [filteredItems, currentPage]);

  const unreadCount = categoryCounts.unread;

  const markSingleItemRead = (item: any) => {
    if (!user?.uid || !db) return;
    const nowMs = Math.max(Date.now(), getTs(item.sortDate) + 1000);
    const nowIso = new Date(nowMs).toISOString();

    if (item.category === 'personal') {
      updateDocumentNonBlocking(doc(db, 'users', user.uid, 'notifications', item.id), {
        isRead: true,
      });
    } else if (item.category === 'message' && item.convId) {
      updateDocumentNonBlocking(doc(db, 'conversations', item.convId), {
        [`lastReadBy.${user.uid}`]: nowIso,
      });
    } else if (item.category === 'announcement') {
      const nextReadIds = Array.from(new Set([...(profile?.readAnnouncementIds || []), item.id]));
      updateDocumentNonBlocking(doc(db, 'users', user.uid), {
        readAnnouncementIds: nextReadIds,
        updatedAt: nowIso,
      });
    }
    toast({
      title: t.notificationsPage.toastReadTitle,
      description: t.notificationsPage.toastReadDesc,
    });
  };

  const dismissOrDeleteSingleItem = (item: any) => {
    if (!user?.uid || !db) return;
    const nowMs = Math.max(Date.now(), getTs(item.sortDate) + 1000);
    const nowIso = new Date(nowMs).toISOString();

    if (item.category === 'personal') {
      deleteDocumentNonBlocking(doc(db, 'users', user.uid, 'notifications', item.id));
      toast({
        title: t.notificationsPage.toastRemovedTitle,
        description: t.notificationsPage.toastRemovedDesc,
      });
    } else if (item.category === 'announcement') {
      if (isAdmin) {
        deleteDocumentNonBlocking(doc(db, 'announcements', item.id));
        toast({
          title: t.notificationsPage.toastBroadcastRemovedTitle,
          description: t.notificationsPage.toastBroadcastRemovedDesc,
        });
      } else {
        const nextDismissed = Array.from(
          new Set([...(profile?.dismissedAnnouncementIds || []), item.id])
        );
        updateDocumentNonBlocking(doc(db, 'users', user.uid), {
          dismissedAnnouncementIds: nextDismissed,
          updatedAt: nowIso,
        });
        toast({
          title: t.notificationsPage.toastRemovedTitle,
          description: t.notificationsPage.toastRemovedDesc,
        });
      }
    } else if (item.category === 'message' && item.convId) {
      updateDocumentNonBlocking(doc(db, 'conversations', item.convId), {
        [`lastReadBy.${user.uid}`]: nowIso,
      });
      toast({
        title: t.notificationsPage.toastReadTitle,
        description: t.notificationsPage.toastReadDesc,
      });
    }
  };

  const handlePublishBroadcast = async () => {
    if (!db || !user || !broadcastTitle.trim() || !broadcastContent.trim()) return;
    setIsPublishing(true);
    const actorName = profile?.fullName || user.email?.split('@')[0] || 'Official';
    try {
      await addDocumentNonBlocking(collection(db, 'announcements'), {
        title: broadcastTitle.trim(),
        content: broadcastContent.trim(),
        type: broadcastType,
        targetRole: broadcastTargetRole,
        targetRegion: '',
        status: 'published',
        isPinned: false,
        author: actorName,
        authorId: user.uid,
        date: format(new Date(), 'yyyy-MM-dd'),
        timestamp: serverTimestamp(),
      });

      logAuditAction(
        db,
        user,
        actorName,
        'RECORD_CREATED',
        'announcements',
        `Published Bureau Broadcast: "${broadcastTitle.trim()}" [${broadcastType}/${broadcastTargetRole}]`
      );

      toast({
        title: t.notificationsPage.toastPublishedTitle,
        description: t.notificationsPage.toastPublishedDesc,
      });
      setBroadcastTitle('');
      setBroadcastContent('');
      setBroadcastType('info');
      setBroadcastTargetRole('all');
      setIsBroadcastModalOpen(false);
    } finally {
      setIsPublishing(false);
    }
  };

  const markAllRead = () => {
    if (!user?.uid || !db) return;

    const maxItemMs = combinedItems.reduce((max, item) => Math.max(max, getTs(item.sortDate)), 0);
    const nowIso = new Date(Math.max(Date.now(), maxItemMs + 1000)).toISOString();

    if (notifications) {
      notifications.forEach((n) => {
        if (!n.isRead) {
          updateDocumentNonBlocking(doc(db, 'users', user.uid, 'notifications', n.id), {
            isRead: true,
          });
        }
      });
    }

    if (conversations) {
      conversations.forEach((c) => {
        if (!c.isMeetingRoom) {
          updateDocumentNonBlocking(doc(db, 'conversations', c.id), {
            [`lastReadBy.${user.uid}`]: nowIso,
          });
        }
      });
    }

    const allAnnouncementIds = Array.from(
      new Set([
        ...(profile?.readAnnouncementIds || []),
        ...(announcements || []).map((a) => a.id),
      ])
    );

    updateDocumentNonBlocking(doc(db, 'users', user.uid), {
      lastAnnouncementReadAt: nowIso,
      readAnnouncementIds: allAnnouncementIds,
      lastMessageReadAt: nowIso,
      updatedAt: nowIso,
    });

    toast({
      title: t.notificationsPage.toastAllReadTitle,
      description: t.notificationsPage.toastAllReadDesc,
    });
  };

  const clearAll = () => {
    if (!user?.uid || !db || combinedItems.length === 0) return;

    const count = combinedItems.length;
    const actorName = profile?.fullName || user.email?.split('@')[0] || 'Official';
    const maxItemMs = combinedItems.reduce((max, item) => Math.max(max, getTs(item.sortDate)), 0);
    const nowIso = new Date(Math.max(Date.now(), maxItemMs + 1000)).toISOString();

    if (notifications) {
      notifications.forEach((n) => {
        deleteDocumentNonBlocking(doc(db, 'users', user.uid, 'notifications', n.id));
      });
    }

    if (conversations) {
      conversations.forEach((c) => {
        if (!c.isMeetingRoom) {
          updateDocumentNonBlocking(doc(db, 'conversations', c.id), {
            [`lastReadBy.${user.uid}`]: nowIso,
          });
        }
      });
    }

    const nextDismissedIds = Array.from(
      new Set([
        ...(profile?.dismissedAnnouncementIds || []),
        ...(announcements || []).map((a) => a.id),
      ])
    );

    updateDocumentNonBlocking(doc(db, 'users', user.uid), {
      lastAnnouncementReadAt: nowIso,
      lastMessageReadAt: nowIso,
      dismissedAnnouncementIds: nextDismissedIds,
      updatedAt: nowIso,
    });

    logAuditAction(
      db,
      user,
      actorName,
      'RECORD_DELETED',
      'notifications_purge',
      `Intelligence Feed: Purged local notification history (${count} records).`
    );

    toast({
      title: t.notificationsPage.toastClearedTitle,
      description: t.notificationsPage.toastClearedDesc,
    });
  };

  const getOptionAVariant = (item: any): 'success' | 'info' | 'warning' | 'destructive' => {
    if (item.category === 'announcement') {
      if (item.type === 'alert') return 'destructive';
      if (item.type === 'update') return 'success';
      return 'info';
    }
    if (item.category === 'message') return 'warning';
    const rawType = String(item.type || '').toLowerCase();
    const lowerTitle = String(item.title || '').toLowerCase();
    if (
      rawType === 'error' ||
      rawType === 'destructive' ||
      lowerTitle.includes('error') ||
      lowerTitle.includes('fail') ||
      lowerTitle.includes('purge') ||
      lowerTitle.includes('removed') ||
      lowerTitle.includes('reject')
    ) {
      return 'destructive';
    }
    if (
      rawType === 'warning' ||
      lowerTitle.includes('warn') ||
      lowerTitle.includes('duplicate') ||
      lowerTitle.includes('pending')
    ) {
      return 'warning';
    }
    if (
      rawType === 'success' ||
      lowerTitle.includes('success') ||
      lowerTitle.includes('verified') ||
      lowerTitle.includes('approved') ||
      lowerTitle.includes('processed')
    ) {
      return 'success';
    }
    return 'info';
  };

  const renderOptionABadge = (variant: 'success' | 'info' | 'warning' | 'destructive') => {
    if (variant === 'destructive') {
      return (
        <div
          className="h-7 w-7 rounded-full text-white flex items-center justify-center shrink-0"
          style={{ backgroundColor: '#E54D2E' }}
        >
          <span className="text-[14px] font-bold font-sans leading-none">!</span>
        </div>
      );
    }
    if (variant === 'warning') {
      return (
        <div
          className="h-7 w-7 rounded-full text-white flex items-center justify-center shrink-0"
          style={{ backgroundColor: '#F59E0B' }}
        >
          <span className="text-[14px] font-bold font-sans leading-none">!</span>
        </div>
      );
    }
    if (variant === 'info') {
      return (
        <div
          className="h-7 w-7 rounded-full text-white flex items-center justify-center shrink-0"
          style={{ backgroundColor: '#0066FF' }}
        >
          <span className="text-[13px] font-bold font-sans leading-none">i</span>
        </div>
      );
    }
    return (
      <div
        className="h-7 w-7 rounded-full text-white flex items-center justify-center shrink-0"
        style={{ backgroundColor: '#2EB85C' }}
      >
        <Check className="h-4 w-4 stroke-[2.75] text-white" />
      </div>
    );
  };

  const getOptionABarStyle = (
    variant: 'success' | 'info' | 'warning' | 'destructive',
    pct?: number
  ): React.CSSProperties => {
    const defaultPct =
      typeof pct === 'number'
        ? pct
        : variant === 'info'
        ? 42
        : variant === 'destructive'
        ? 42
        : variant === 'warning'
        ? 36
        : 30;

    if (variant === 'destructive') {
      return {
        width: `${defaultPct}%`,
        backgroundColor: '#E54D2E',
        backgroundImage:
          'repeating-linear-gradient(-45deg, #D93D1E 0px, #D93D1E 4px, #F3684B 4px, #F3684B 8px)',
      };
    }
    if (variant === 'warning') {
      return {
        width: `${defaultPct}%`,
        backgroundColor: '#F59E0B',
        backgroundImage:
          'repeating-linear-gradient(-45deg, #E58E00 0px, #E58E00 4px, #FBB43B 4px, #FBB43B 8px)',
      };
    }
    if (variant === 'info') {
      return {
        width: `${defaultPct}%`,
        backgroundColor: '#0066FF',
        backgroundImage:
          'repeating-linear-gradient(-45deg, #0058DB 0px, #0058DB 4px, #2E85FF 4px, #2E85FF 8px)',
      };
    }
    return {
      width: `${defaultPct}%`,
      backgroundColor: '#2EB85C',
      backgroundImage:
        'repeating-linear-gradient(-45deg, #25A24E 0px, #25A24E 4px, #44CC70 4px, #44CC70 8px)',
    };
  };

  if (isUserLoading || isNotisLoading || isAnnLoading || isConvsLoading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary opacity-20" />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6 sm:space-y-8 animate-in fade-in duration-700 pb-20">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 sm:gap-4">
          <div className="bg-primary/10 p-3 rounded-2xl border border-primary/20 shadow-sm shrink-0">
            <Bell className="h-7 w-7 sm:h-8 sm:w-8 text-primary" />
          </div>
          <div className="space-y-1 min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">
              {t.notificationsPage.eyebrow}
            </p>
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground font-headline">
              {t.notificationsPage.title}
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              {t.notificationsPage.subtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          {isAdmin && (
            <Button
              onClick={() => setIsBroadcastModalOpen(true)}
              className="w-full sm:w-auto h-10 px-4 rounded-xl font-black text-[10px] uppercase tracking-widest shadow-sm"
            >
              <Plus className="h-4 w-4 mr-1.5" /> {t.notificationsPage.broadcastBtn}
            </Button>
          )}
        </div>
      </div>

      {/* Interactive Notification Category Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setFilter('all');
            setCategoryFilter('all');
          }}
          className={cn(
            'text-left p-4 rounded-2xl border transition-all cursor-pointer',
            filter === 'all' && categoryFilter === 'all'
              ? 'bg-primary/[0.06] border-primary/40 shadow-sm'
              : 'bg-card border-border hover:border-primary/30'
          )}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              {t.notificationsPage.catAll}
            </span>
            <Bell className="h-4 w-4 text-primary" />
          </div>
          <p className="text-2xl font-black text-foreground tabular-nums">
            {formatNumber(categoryCounts.all)}
          </p>
          <p className="text-[11px] font-semibold text-muted-foreground mt-0.5">
            {formatNumber(unreadCount)} {t.notificationsPage.unreadTag.replace('• ', '')}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setFilter('all');
            setCategoryFilter('announcement');
          }}
          className={cn(
            'text-left p-4 rounded-2xl border transition-all cursor-pointer',
            categoryFilter === 'announcement'
              ? 'bg-blue-500/[0.07] border-blue-500/40 shadow-sm'
              : 'bg-card border-border hover:border-blue-500/30'
          )}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              {t.notificationsPage.catAnnouncements}
            </span>
            <Megaphone className="h-4 w-4 text-blue-500" />
          </div>
          <p className="text-2xl font-black text-foreground tabular-nums">
            {formatNumber(categoryCounts.announcement)}
          </p>
          <p className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 mt-0.5">
            {t.notificationsPage.broadcastTag}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setFilter('all');
            setCategoryFilter('message');
          }}
          className={cn(
            'text-left p-4 rounded-2xl border transition-all cursor-pointer',
            categoryFilter === 'message'
              ? 'bg-amber-500/[0.07] border-amber-500/40 shadow-sm'
              : 'bg-card border-border hover:border-amber-500/30'
          )}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              {t.notificationsPage.catMessages}
            </span>
            <MessageSquare className="h-4 w-4 text-amber-500" />
          </div>
          <p className="text-2xl font-black text-foreground tabular-nums">
            {formatNumber(categoryCounts.message)}
          </p>
          <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400 mt-0.5">
            {t.notificationsPage.openTerminalLink}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setFilter('all');
            setCategoryFilter('personal');
          }}
          className={cn(
            'text-left p-4 rounded-2xl border transition-all cursor-pointer',
            categoryFilter === 'personal'
              ? 'bg-emerald-500/[0.07] border-emerald-500/40 shadow-sm'
              : 'bg-card border-border hover:border-emerald-500/30'
          )}
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              {t.notificationsPage.catPersonal}
            </span>
            <Sparkles className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="text-2xl font-black text-foreground tabular-nums">
            {formatNumber(categoryCounts.personal)}
          </p>
          <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 mt-0.5">
            {t.notificationsPage.eyebrow}
          </p>
        </button>
      </div>

      <div className="bg-card p-4 rounded-2xl border border-border shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
          <Tabs
            value={filter}
            onValueChange={(v: any) => setFilter(v)}
            className="w-full sm:w-auto"
          >
            <TabsList className="grid grid-cols-2 w-full sm:w-[260px] bg-muted h-11 p-1">
              <TabsTrigger
                value="all"
                className="font-bold text-[10px] uppercase tracking-widest"
              >
                {t.notificationsPage.tabAllItems.replace('{count}', String(combinedItems.length))}
              </TabsTrigger>
              <TabsTrigger
                value="unread"
                className="font-bold text-[10px] uppercase tracking-widest"
              >
                {t.notificationsPage.tabUnread.replace('{count}', String(unreadCount))}
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <Button
              variant="outline"
              size="sm"
              className="flex-1 sm:flex-none font-bold text-[10px] uppercase tracking-widest border-border bg-background hover:bg-muted"
              onClick={markAllRead}
              disabled={unreadCount === 0}
            >
              <CheckCheck className="mr-1.5 h-3.5 w-3.5" /> {t.notificationsPage.markAllReadBtn}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="flex-1 sm:flex-none font-bold text-[10px] uppercase tracking-widest border-destructive/20 text-destructive bg-background hover:bg-destructive/5"
              onClick={clearAll}
              disabled={combinedItems.length === 0}
            >
              <Trash2 className="mr-1.5 h-3.5 w-3.5" /> {t.notificationsPage.clearHistoryBtn}
            </Button>
          </div>
        </div>

        {/* Category Filter Pills & Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-border">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: t.notificationsPage.catAll },
                { id: 'announcement', label: t.notificationsPage.catAnnouncements },
                { id: 'message', label: t.notificationsPage.catMessages },
                { id: 'personal', label: t.notificationsPage.catPersonal },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={cn(
                  'px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer',
                  categoryFilter === cat.id
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                )}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder={t.notificationsPage.searchPlaceholder}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8 h-9 rounded-xl text-xs"
            />
          </div>
        </div>
      </div>

      <div className="space-y-3.5">
        {paginatedItems.length > 0 ? (
          paginatedItems.map((item) => {
            const variant = getOptionAVariant(item);

            return (
              <div key={`${item.category}-${item.id}`} className="flex flex-col gap-[3px] w-full group">
                {/* Top Card */}
                <div
                  className={cn(
                    'flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[10px] border border-slate-100 bg-white px-4 py-3.5 text-[#1E293B] shadow-[0_2px_10px_rgba(15,23,42,0.05)] transition-all hover:shadow-[0_4px_14px_rgba(15,23,42,0.08)] dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100',
                    !item.isRead && 'ring-1 ring-primary/30 dark:ring-primary/40 bg-blue-50/15 dark:bg-slate-900'
                  )}
                >
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
                    {renderOptionABadge(variant)}
                    <div className="flex flex-col min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[13.5px] font-semibold text-[#1E293B] dark:text-slate-100 leading-snug break-words">
                          {item.title}
                        </h3>
                        {item.category === 'announcement' && item.isPinned && (
                          <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2 py-0.5 rounded-full">
                            <Pin className="h-2.5 w-2.5" /> Pinned
                          </span>
                        )}
                        {item.category === 'announcement' && (
                          <span className="text-[9px] font-bold uppercase bg-blue-50 text-[#0066FF] dark:bg-blue-950/60 dark:text-blue-300 px-2 py-0.5 rounded-full">
                            {t.notificationsPage.broadcastTag}
                          </span>
                        )}
                        {item.category === 'message' && (
                          <span className="text-[9px] font-bold uppercase bg-amber-50 text-[#F59E0B] dark:bg-amber-950/60 dark:text-amber-300 px-2 py-0.5 rounded-full">
                            {t.notificationsPage.messageTag}
                          </span>
                        )}
                        {!item.isRead && (
                          <span className="text-[9px] font-bold uppercase text-[#0066FF] dark:text-blue-400">
                            {t.notificationsPage.unreadTag}
                          </span>
                        )}
                        <span className="text-[10px] text-slate-400 sm:ml-auto">
                          {formatDate(item.createdAt, {
                            month: 'short',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      {item.message && (
                        <p className="text-[12px] text-slate-600 dark:text-slate-300 leading-relaxed mt-1 break-words">
                          {item.message}
                        </p>
                      )}
                      {item.category === 'announcement' && (item.targetRegion || item.targetRole) && (
                        <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[10px] text-muted-foreground">
                          <span className="inline-flex items-center gap-1 font-semibold">
                            <Globe className="h-3 w-3" />
                            {item.targetRegion || t.adminAnnouncements.globalSectorText}
                          </span>
                          <span className="inline-flex items-center gap-1 font-semibold">
                            <Users className="h-3 w-3" />
                            {item.targetRole === 'admin'
                              ? t.adminAnnouncements.rankAdmin
                              : item.targetRole === 'reviewer'
                              ? t.adminAnnouncements.rankReviewer
                              : t.adminAnnouncements.allUnitsText}
                          </span>
                        </div>
                      )}
                      {item.actionHref && (
                        <div className="pt-2">
                          <Link
                            href={item.actionHref}
                            className="inline-flex items-center text-[11px] font-semibold text-[#0066FF] dark:text-blue-400 hover:underline"
                          >
                            {item.actionLabel || t.notificationsPage.openTerminalLink}{' '}
                            <ArrowRight className="ml-1 h-3 w-3" />
                          </Link>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800">
                    {!item.isRead && (
                      <button
                        type="button"
                        onClick={() => markSingleItemRead(item)}
                        className="inline-flex h-7 px-2.5 items-center justify-center rounded-md text-[10px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 cursor-pointer transition-colors"
                        title={t.notificationsPage.markReadTooltip}
                      >
                        {t.notificationsPage.readBtn}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => dismissOrDeleteSingleItem(item)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#334155] hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 transition-colors cursor-pointer"
                      title={t.notificationsPage.dismissTooltip}
                    >
                      <span className="text-lg leading-none font-normal">×</span>
                    </button>
                  </div>
                </div>

                {/* Bottom Striped Progress Track */}
                <div className="h-[5px] w-full rounded-full bg-[#E5E7EB] dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={getOptionABarStyle(variant, item.isRead ? 100 : undefined)}
                  />
                </div>
              </div>
            );
          })
        ) : (
          <div className="flex flex-col items-center justify-center py-20 bg-card rounded-[24px] border border-dashed border-border shadow-inner px-4 text-center">
            <div className="p-5 bg-muted rounded-full border border-border shadow-sm mb-4">
              <Bell className="h-10 w-10 text-muted-foreground/30" />
            </div>
            <h3 className="text-lg font-bold text-foreground mb-1">{t.notificationsPage.emptyTitle}</h3>
            <p className="text-xs text-muted-foreground font-medium max-w-md">
              {t.notificationsPage.emptyDesc}
            </p>
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex flex-col sm:flex-row items-center justify-between px-4 sm:px-6 py-5 bg-card border border-border rounded-[24px] sm:rounded-[32px] shadow-sm gap-4 mt-8">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-primary/10 rounded-lg">
                <Activity className="h-4 w-4 text-primary" />
              </div>
              <p className="text-[10px] font-black text-muted-foreground uppercase tracking-widest">
                {t.notificationsPage.showingPagination
                  .replace('{showing}', String(paginatedItems.length))
                  .replace('{total}', String(filteredItems.length))}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-11 w-11 p-0 rounded-xl border-border bg-background hover:bg-muted"
                onClick={() => setCurrentPage((prev) => Math.max(prev - 1, 1))}
                disabled={currentPage === 1}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <div className="flex items-center justify-center min-w-[120px] h-11 text-[10px] font-black text-foreground bg-muted/50 border border-border rounded-xl uppercase tracking-widest px-4">
                {t.notificationsPage.pageOfTotal
                  .replace('{current}', String(currentPage))
                  .replace('{total}', String(totalPages))}
              </div>
              <Button
                variant="outline"
                size="sm"
                className="h-11 w-11 p-0 rounded-xl border-border bg-background hover:bg-muted"
                onClick={() => setCurrentPage((prev) => Math.min(prev + 1, totalPages))}
                disabled={currentPage === totalPages}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="p-5 sm:p-6 bg-primary/[0.03] border border-primary/10 rounded-[24px] sm:rounded-[32px] flex items-center gap-4">
        <ShieldCheck className="h-6 w-6 text-primary shrink-0 opacity-40" />
        <p className="text-[10px] text-foreground font-bold uppercase leading-relaxed tracking-widest">
          {t.notificationsPage.footerNote}
        </p>
      </div>

      {/* Admin Quick Broadcast Composer Modal */}
      <Dialog open={isBroadcastModalOpen} onOpenChange={setIsBroadcastModalOpen}>
        <DialogContent className="max-w-md rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-black uppercase tracking-tight pr-6">
              <Megaphone className="h-5 w-5 text-primary shrink-0" />
              {t.notificationsPage.modalTitle}
            </DialogTitle>
            <DialogDescription>
              {t.notificationsPage.modalDesc}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                {t.notificationsPage.broadcastTitleLabel}
              </label>
              <Input
                placeholder={t.notificationsPage.broadcastTitlePlaceholder}
                value={broadcastTitle}
                onChange={(e) => setBroadcastTitle(e.target.value)}
                className="rounded-xl"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                  {t.adminAnnouncements.classificationLabel}
                </label>
                <Select value={broadcastType} onValueChange={(v: any) => setBroadcastType(v)}>
                  <SelectTrigger className="rounded-xl text-xs font-bold">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="info" className="text-xs font-bold">
                      {t.adminAnnouncements.typeInfo}
                    </SelectItem>
                    <SelectItem value="alert" className="text-xs font-bold">
                      {t.adminAnnouncements.typeAlert}
                    </SelectItem>
                    <SelectItem value="update" className="text-xs font-bold">
                      {t.adminAnnouncements.typeUpdate}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                  {t.adminAnnouncements.targetRankLabel}
                </label>
                <Select
                  value={broadcastTargetRole}
                  onValueChange={(v: any) => setBroadcastTargetRole(v)}
                >
                  <SelectTrigger className="rounded-xl text-xs font-bold">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all" className="text-xs font-bold">
                      {t.adminAnnouncements.rankAll}
                    </SelectItem>
                    <SelectItem value="reviewer" className="text-xs font-bold">
                      {t.adminAnnouncements.rankReviewer}
                    </SelectItem>
                    <SelectItem value="admin" className="text-xs font-bold">
                      {t.adminAnnouncements.rankAdmin}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                {t.notificationsPage.broadcastContentLabel}
              </label>
              <Textarea
                placeholder={t.notificationsPage.broadcastContentPlaceholder}
                value={broadcastContent}
                onChange={(e) => setBroadcastContent(e.target.value)}
                rows={4}
                className="rounded-xl"
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setIsBroadcastModalOpen(false)}
              className="w-full sm:w-auto rounded-xl text-xs font-bold"
            >
              {t.common.cancel}
            </Button>
            <Button
              onClick={handlePublishBroadcast}
              disabled={isPublishing || !broadcastTitle.trim() || !broadcastContent.trim()}
              className="w-full sm:w-auto rounded-xl text-xs font-bold"
            >
              {isPublishing ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
              {t.notificationsPage.publishBroadcastBtn}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
