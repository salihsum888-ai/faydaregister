'use client';

import { useState, useMemo, useEffect, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { StatusBadge } from '@/components/dashboard/status-badge';
import { TablePagination } from '@/components/ui/table-pagination';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Send,
  Search,
  ArrowLeft,
  Copy,
  Check,
  RefreshCw,
  ExternalLink,
  Maximize2,
  Minimize2,
  Loader2,
  RotateCcw,
  Phone,
  Building2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Globe,
  Sparkles,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { useFirestore, useCollection, useMemoFirebase, useUser, useDoc } from '@/firebase';
import { collection, query, limit, doc, where } from 'firebase/firestore';
import { Registration, UserProfile } from '@/lib/types';
import { logAuditAction } from '@/lib/audit';
import { useTranslation } from '@/i18n/language-provider';

const RESEND_FAN_PORTAL_URL = 'https://id.et/help';

function ResendFanContent() {
  const { user, isUserLoading } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  const { t } = useTranslation();
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlRid = searchParams.get('id') || searchParams.get('rid') || '';
  const urlSearch = searchParams.get('search') || searchParams.get('q') || '';

  const [searchTerm, setSearchTerm] = useState(urlRid || urlSearch);
  const [statusFilter, setStatusFilter] = useState('all');
  const [institutionFilter, setInstitutionFilter] = useState('all');
  const [activeRid, setActiveRid] = useState(urlRid);
  const [isGatewayExpanded, setIsGatewayExpanded] = useState(false);
  const [iframeKey, setIframeKey] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isLoggingAssist, setIsLoggingAssist] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const gatewayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (urlRid) {
      setActiveRid(urlRid);
      setSearchTerm(urlRid);
    } else if (urlSearch) {
      setSearchTerm(urlSearch);
    }
  }, [urlRid, urlSearch]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onApplySearch = (event: Event) => {
      const detail = (event as CustomEvent<{ query?: string }>).detail;
      const query = (detail?.query || '').trim();
      if (!query) return;
      setSearchTerm(query);
      setCurrentPage(1);
    };
    window.addEventListener('fayda:apply-search', onApplySearch);
    return () => window.removeEventListener('fayda:apply-search', onApplySearch);
  }, []);

  const userProfileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid]);
  const { data: profile } = useDoc<UserProfile>(userProfileRef);

  const isAdmin = profile?.role === 'admin';

  useEffect(() => {
    if (!isUserLoading && !user) {
      router.push('/login');
    }
  }, [user, isUserLoading, router]);

  const registrationsQuery = useMemoFirebase(() => {
    if (!db || !user) return null;
    if (isAdmin) {
      return query(collection(db, 'registrations'), limit(10000));
    }
    return query(
      collection(db, 'registrations'),
      where('assignedReviewerId', '==', user.uid),
      limit(10000)
    );
  }, [db, user, isAdmin]);

  const { data: registrations, isLoading } = useCollection<Registration>(registrationsQuery);

  const institutionNames = useMemo(() => {
    if (!registrations) return [];
    const set = new Set<string>();
    registrations.forEach((r) => {
      const name = (r.institutionName || r.schoolName || '').trim();
      if (name) set.add(name);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [registrations]);

  const filteredRegistrations = useMemo(() => {
    if (!registrations) return [];
    const q = searchTerm.trim().toLowerCase();
    return registrations.filter((reg) => {
      const instName = (reg.institutionName || reg.schoolName || '').trim();
      const matchesSearch =
        !q ||
        (reg.applicantName || '').toLowerCase().includes(q) ||
        (reg.id || '').toLowerCase().includes(q) ||
        (reg.phone || '').toLowerCase().includes(q) ||
        instName.toLowerCase().includes(q);

      const matchesStatus = statusFilter === 'all' || reg.status === statusFilter;
      const matchesInstitution =
        institutionFilter === 'all' ||
        instName.toLowerCase() === institutionFilter.toLowerCase();

      return matchesSearch && matchesStatus && matchesInstitution;
    });
  }, [registrations, searchTerm, statusFilter, institutionFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter, institutionFilter]);

  const totalPages = Math.ceil(filteredRegistrations.length / itemsPerPage);
  const paginatedRegistrations = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredRegistrations.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredRegistrations, currentPage]);

  const activeRegistration = useMemo(() => {
    if (!activeRid || !registrations) return null;
    return registrations.find((r) => r.id === activeRid) || null;
  }, [activeRid, registrations]);

  const activeIndexInFiltered = useMemo(() => {
    if (!activeRid) return -1;
    return filteredRegistrations.findIndex((r) => r.id === activeRid);
  }, [filteredRegistrations, activeRid]);

  const copyValue = async (key: string, value: string, label: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
      toast({
        title: t('resend.toastCopiedTitle', { label }),
        description: value,
      });
    } catch {
      toast({
        variant: 'destructive',
        title: t('resend.toastCopyFailedTitle'),
        description: t('resend.toastCopyFailedDesc'),
      });
    }
  };

  const handleSelectApplicant = (reg: Registration, silentScroll = false) => {
    setActiveRid(reg.id);
    if (reg.phone) {
      void copyValue(`phone-${reg.id}`, reg.phone, t('resend.phoneLabel'));
    } else {
      void copyValue(`rid-${reg.id}`, reg.id, t('resend.ridLabel'));
    }

    if (
      !silentScroll &&
      typeof window !== 'undefined' &&
      window.innerWidth < 1280 &&
      gatewayRef.current
    ) {
      setTimeout(() => {
        gatewayRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }
  };

  const handleStepRecord = (direction: 'prev' | 'next') => {
    if (filteredRegistrations.length === 0) return;
    let nextIdx = 0;
    if (activeIndexInFiltered === -1) {
      nextIdx = 0;
    } else if (direction === 'next') {
      nextIdx = (activeIndexInFiltered + 1) % filteredRegistrations.length;
    } else {
      nextIdx =
        (activeIndexInFiltered - 1 + filteredRegistrations.length) %
        filteredRegistrations.length;
    }
    const target = filteredRegistrations[nextIdx];
    if (target) {
      handleSelectApplicant(target, true);
    }
  };

  const handleLogResendAssist = () => {
    if (!db || !user || !activeRegistration) return;
    setIsLoggingAssist(true);
    const actorName = profile?.fullName || user.email?.split('@')[0] || 'Official';
    logAuditAction(
      db,
      user,
      actorName,
      'VERIFICATION_CHECK',
      activeRegistration.id,
      `Resend FAN Terminal: Assisted ${activeRegistration.applicantName} (${activeRegistration.phone || 'No Phone'}) via id.et/help.`
    );
    toast({
      title: t('resend.toastAssistLoggedTitle'),
      description: t('resend.toastAssistLoggedDesc', {
        name: activeRegistration.applicantName,
      }),
    });
    setTimeout(() => setIsLoggingAssist(false), 400);
  };

  if (isUserLoading || !user) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="h-10 w-10 animate-spin text-primary opacity-20" />
          <p className="text-[10px] font-black uppercase tracking-[0.25em] text-muted-foreground text-center">
            {t('statusCheck.verifyingClearance')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in duration-700 pb-32">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            href={isAdmin ? '/admin' : '/dashboard'}
            className="flex items-center text-[10px] font-black text-muted-foreground hover:text-primary transition-colors uppercase tracking-widest gap-1.5 mb-2"
          >
            <ArrowLeft className="h-3 w-3 shrink-0" /> {t('statusCheck.returnToCommand')}
          </Link>
          <div className="flex items-center gap-3">
            <div className="bg-primary/10 p-2.5 rounded-xl border border-primary/20 shrink-0">
              <Send className="h-6 w-6 sm:h-7 sm:w-7 text-primary" />
            </div>
            <div className="min-w-0">
              <h1 className="text-2xl sm:text-4xl font-black tracking-tight text-foreground font-headline uppercase leading-tight">
                {t('resend.pageTitle')}
              </h1>
              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest mt-1">
                {t('resend.pageSubtitle')}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              copyValue('portal-url', RESEND_FAN_PORTAL_URL, t('resend.portalUrlLabel'))
            }
            className="glass-subpanel h-9 px-3.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0"
          >
            {copiedKey === 'portal-url' ? (
              <Check className="h-3.5 w-3.5 mr-1.5 text-emerald-500" />
            ) : (
              <Copy className="h-3.5 w-3.5 mr-1.5" />
            )}
            {t('resend.copyLinkBtn')}
          </Button>
          <Button
            asChild
            size="sm"
            className="h-9 px-3.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0"
          >
            <a href={RESEND_FAN_PORTAL_URL} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
              {t('resend.openPortalBtn')}
            </a>
          </Button>
        </div>
      </div>

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 sm:gap-8">
        {/* Left Applicant Lookup & Quick-Copy Panel */}
        {!isGatewayExpanded && (
          <div className="xl:col-span-5 min-w-0 space-y-4">
            <div className="glass-card-surface rounded-[24px] overflow-hidden">
              <div className="p-4 border-b border-white/60 dark:border-white/10 space-y-3 bg-white/30 dark:bg-white/[0.02]">
                <div className="flex items-center justify-between gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                    <Input
                      placeholder={t('resend.searchPlaceholder')}
                      className="pl-9 h-9 border-0 bg-transparent shadow-none focus-visible:ring-0 text-sm text-slate-700 dark:text-slate-200 placeholder:text-slate-400"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => {
                      setSearchTerm('');
                      setStatusFilter('all');
                      setInstitutionFilter('all');
                    }}
                    className="glass-subpanel h-8 w-8 rounded-lg text-slate-500 hover:text-slate-800 shrink-0"
                    title={t('statusCheck.resetFiltersTooltip')}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="glass-subpanel h-9 rounded-lg px-3 text-xs font-medium text-slate-700 dark:text-slate-200">
                      <SelectValue placeholder={t('statusCheck.statusPlaceholder')} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all" className="text-xs font-medium">
                        {t('statusCheck.allStatus')}
                      </SelectItem>
                      <SelectItem value="Processed" className="text-xs font-medium">
                        {t('common.status.Processed')}
                      </SelectItem>
                      <SelectItem value="Processing" className="text-xs font-medium">
                        {t('common.status.Processing')}
                      </SelectItem>
                      <SelectItem value="Pending Review" className="text-xs font-medium">
                        {t('common.status.Pending Review')}
                      </SelectItem>
                      <SelectItem value="Rejected" className="text-xs font-medium">
                        {t('common.status.Rejected')}
                      </SelectItem>
                      <SelectItem value="Failed" className="text-xs font-medium">
                        {t('common.status.Failed')}
                      </SelectItem>
                    </SelectContent>
                  </Select>

                  <Select value={institutionFilter} onValueChange={setInstitutionFilter}>
                    <SelectTrigger className="glass-subpanel h-9 rounded-lg px-3 text-xs font-medium text-slate-700 dark:text-slate-200">
                      <div className="flex items-center gap-1.5 truncate">
                        <Building2 className="h-3.5 w-3.5 text-primary shrink-0" />
                        <SelectValue placeholder={t('statusCheck.allInstitutions')} />
                      </div>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all" className="text-xs font-semibold">
                        {t('statusCheck.allRecords')}
                      </SelectItem>
                      {institutionNames.map((inst) => (
                        <SelectItem key={inst} value={inst} className="text-xs font-medium">
                          {inst}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="overflow-x-auto min-h-[380px]">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>{t('statusCheck.colApplicant')}</TableHead>
                      <TableHead>{t('resend.colPhoneRid')}</TableHead>
                      <TableHead>{t('statusCheck.colStatus')}</TableHead>
                      <TableHead className="text-right pr-4">{t('statusCheck.colAction')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoading ? (
                      <>
                        {[1, 2, 3, 4, 5].map((i) => (
                          <TableRow key={i} className="h-14">
                            <TableCell>
                              <Skeleton className="h-3.5 w-28 rounded" />
                            </TableCell>
                            <TableCell>
                              <Skeleton className="h-3.5 w-24 rounded" />
                            </TableCell>
                            <TableCell>
                              <Skeleton className="h-6 w-16 rounded-md" />
                            </TableCell>
                            <TableCell className="text-right">
                              <Skeleton className="h-8 w-16 rounded-lg ml-auto" />
                            </TableCell>
                          </TableRow>
                        ))}
                      </>
                    ) : paginatedRegistrations.length > 0 ? (
                      paginatedRegistrations.map((reg) => {
                        const isSelected = activeRid === reg.id;
                        const instName = (reg.institutionName || reg.schoolName || '').trim();

                        return (
                          <TableRow
                            key={reg.id}
                            className={cn(
                              'h-[60px] transition-colors',
                              isSelected && 'bg-primary/[0.06] dark:bg-primary/15'
                            )}
                          >
                            <TableCell>
                              <div className="space-y-0.5 min-w-0">
                                <p className="text-[13px] font-semibold text-slate-800 dark:text-slate-100 truncate max-w-[140px]">
                                  {reg.applicantName}
                                </p>
                                {instName && (
                                  <p className="text-[10px] font-medium text-muted-foreground truncate max-w-[140px]">
                                    {instName}
                                  </p>
                                )}
                              </div>
                            </TableCell>

                            <TableCell>
                              <div className="flex flex-col gap-0.5">
                                {reg.phone && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      copyValue(
                                        `phone-${reg.id}`,
                                        reg.phone,
                                        t('resend.phoneLabel')
                                      )
                                    }
                                    className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-foreground hover:text-primary transition-colors cursor-pointer w-fit"
                                    title={t('resend.copyPhoneTooltip')}
                                  >
                                    <span>{reg.phone}</span>
                                    {copiedKey === `phone-${reg.id}` ? (
                                      <Check className="h-3 w-3 text-emerald-500 shrink-0" />
                                    ) : (
                                      <Copy className="h-3 w-3 opacity-50 shrink-0" />
                                    )}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    copyValue(`rid-${reg.id}`, reg.id, t('resend.ridLabel'))
                                  }
                                  className="inline-flex items-center gap-1 text-[10px] font-mono tabular-nums text-muted-foreground hover:text-primary transition-colors cursor-pointer w-fit"
                                  title={t('resend.copyRidTooltip')}
                                >
                                  <span>{reg.id.substring(0, 12)}...</span>
                                  {copiedKey === `rid-${reg.id}` ? (
                                    <Check className="h-3 w-3 text-emerald-500 shrink-0" />
                                  ) : (
                                    <Copy className="h-3 w-3 opacity-50 shrink-0" />
                                  )}
                                </button>
                              </div>
                            </TableCell>

                            <TableCell>
                              <StatusBadge status={reg.status} />
                            </TableCell>

                            <TableCell className="text-right pr-4">
                              <Button
                                type="button"
                                size="sm"
                                variant={isSelected ? 'default' : 'outline'}
                                onClick={() => handleSelectApplicant(reg)}
                                className={cn(
                                  'h-8 px-3 rounded-xl text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap',
                                  isSelected
                                    ? 'bg-primary text-primary-foreground shadow-md shadow-primary/20'
                                    : 'glass-subpanel text-primary hover:bg-primary hover:text-white'
                                )}
                              >
                                {isSelected ? t('resend.activeBtn') : t('resend.selectBtn')}
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })
                    ) : (
                      <TableRow>
                        <TableCell colSpan={4} className="h-40 text-center">
                          <p className="text-xs font-semibold text-slate-400">
                            {t('statusCheck.noMatchingRecords')}
                          </p>
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>

              <TablePagination
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={setCurrentPage}
                showingCount={paginatedRegistrations.length}
                totalCount={filteredRegistrations.length}
                className="px-4 py-3.5"
              />
            </div>
          </div>
        )}

        {/* Right Official id.et/help Portal Gateway Panel */}
        <div
          ref={gatewayRef}
          className={cn(
            'min-w-0 transition-all duration-300',
            isGatewayExpanded ? 'xl:col-span-12' : 'xl:col-span-7'
          )}
        >
          <Card className="border border-white/60 dark:border-white/10 shadow-2xl glass-card-surface overflow-hidden rounded-[28px] sm:rounded-[32px] flex flex-col">
            <CardHeader className="bg-white/40 dark:bg-white/[0.02] border-b border-white/60 dark:border-white/10 p-4 sm:p-5 space-y-3.5">
              {/* Top Row: Gateway Title + Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="h-8 w-8 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                    <Globe className="h-4 w-4 text-primary" />
                  </div>
                  <div className="min-w-0">
                    <CardTitle className="text-xs sm:text-sm font-black text-foreground uppercase tracking-[0.14em] truncate">
                      {t('resend.portalCardTitle')}
                    </CardTitle>
                    <p className="text-[11px] font-mono text-muted-foreground truncate">
                      {RESEND_FAN_PORTAL_URL}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => handleStepRecord('prev')}
                    disabled={filteredRegistrations.length === 0}
                    className="glass-subpanel h-8 w-8 rounded-xl"
                    title={t('statusCheck.prevRecordTooltip')}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => handleStepRecord('next')}
                    disabled={filteredRegistrations.length === 0}
                    className="glass-subpanel h-8 w-8 rounded-xl"
                    title={t('statusCheck.nextRecordTooltip')}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => setIframeKey((k) => k + 1)}
                    className="glass-subpanel h-8 w-8 rounded-xl"
                    title={t('resend.reloadPortalTooltip')}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => setIsGatewayExpanded((prev) => !prev)}
                    className="glass-subpanel h-8 w-8 rounded-xl hidden xl:inline-flex"
                    title={
                      isGatewayExpanded
                        ? t('resend.showSplitViewTooltip')
                        : t('resend.expandPortalTooltip')
                    }
                  >
                    {isGatewayExpanded ? (
                      <Minimize2 className="h-3.5 w-3.5" />
                    ) : (
                      <Maximize2 className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </div>
              </div>

              {/* Active Applicant Quick-Copy & Audit Strip */}
              {activeRegistration ? (
                <div className="rounded-2xl glass-subpanel p-3 sm:p-3.5 space-y-2.5 animate-in fade-in duration-300">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-black text-foreground truncate">
                        {activeRegistration.applicantName}
                      </span>
                      <StatusBadge status={activeRegistration.status} />
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isLoggingAssist}
                      onClick={handleLogResendAssist}
                      className="h-7 px-2.5 rounded-lg text-[10px] font-bold uppercase tracking-wider whitespace-nowrap shrink-0"
                    >
                      {isLoggingAssist ? (
                        <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                      ) : (
                        <ClipboardCheck className="h-3 w-3 mr-1 text-primary" />
                      )}
                      {t('resend.logAssistBtn')}
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/60 dark:border-white/10">
                    {activeRegistration.phone && (
                      <button
                        type="button"
                        onClick={() =>
                          copyValue(
                            `active-phone-${activeRegistration.id}`,
                            activeRegistration.phone,
                            t('resend.phoneLabel')
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/10 hover:bg-primary/15 border border-primary/20 text-primary text-[11px] font-mono font-bold transition-colors cursor-pointer tabular-nums"
                      >
                        <Phone className="h-3 w-3 shrink-0" />
                        <span>{activeRegistration.phone}</span>
                        {copiedKey === `active-phone-${activeRegistration.id}` ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 shrink-0" />
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        copyValue(
                          `active-rid-${activeRegistration.id}`,
                          activeRegistration.id,
                          t('resend.ridLabel')
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-muted/60 hover:bg-muted border border-border text-foreground text-[11px] font-mono font-semibold transition-colors cursor-pointer max-w-full tabular-nums"
                    >
                      <span className="truncate max-w-[200px] sm:max-w-none">
                        {t('resend.ridLabel')}: {activeRegistration.id}
                      </span>
                      {copiedKey === `active-rid-${activeRegistration.id}` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 shrink-0" />
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl glass-subpanel px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="flex items-center gap-2 font-medium">
                    <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" />
                    <span>{t('resend.emptyHint')}</span>
                  </span>
                </div>
              )}
            </CardHeader>

            <CardContent className="p-0 relative bg-muted/5">
              <div className="w-full h-[560px] sm:h-[680px] xl:h-[780px] relative overflow-hidden">
                {/* Non-blocking background loader behind the iframe */}
                <div className="absolute inset-0 flex items-center justify-center -z-10">
                  <div className="flex flex-col items-center gap-3 opacity-30">
                    <Loader2 className="h-10 w-10 text-muted-foreground animate-spin" />
                    <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                      {t('resend.loadingPortal')}
                    </p>
                  </div>
                </div>
                <iframe
                  key={iframeKey}
                  src={RESEND_FAN_PORTAL_URL}
                  className="w-full h-full border-none bg-white dark:bg-slate-950"
                  title={t('resend.iframeTitle')}
                  loading="lazy"
                  allow="geolocation; clipboard-read; clipboard-write"
                />
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function ResendFanPage() {
  return (
    <Suspense
      fallback={
        <div className="h-[60vh] flex items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary opacity-20" />
        </div>
      }
    >
      <ResendFanContent />
    </Suspense>
  );
}
