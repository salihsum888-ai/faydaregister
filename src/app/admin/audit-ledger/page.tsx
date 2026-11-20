'use client';

import { useMemo, useState, useEffect } from 'react';
import { useFirestore, useCollection, useMemoFirebase, useUser, useDoc } from '@/firebase';
import { collection, query, orderBy, limit, doc } from 'firebase/firestore';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table';
import { 
  ShieldCheck, 
  Loader2, 
  User, 
  Clock, 
  Activity, 
  Search, 
  FileDigit,
  Eye,
  Fingerprint,
  History,
  ChevronLeft,
  ChevronRight,
  Trash2,
  ShieldAlert,
  X,
  FileSpreadsheet,
  FileText
} from 'lucide-react';
import { AuditLog, UserProfile } from '@/lib/types';
import { format } from 'date-fns';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle, 
  DialogDescription
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { TablePagination } from '@/components/ui/table-pagination';
import { cn, safeFormatDate, commitBatchOperations } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import { logAuditAction } from '@/lib/audit';
import { errorEmitter } from '@/firebase/error-emitter';
import { FirestorePermissionError } from '@/firebase/errors';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useTranslation } from '@/i18n/language-provider';

export default function AuditLedgerPage() {
  const { t, formatDate } = useTranslation();
  const { user } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedLog, setSelectedLog] = useState<AuditLog | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isPurging, setIsPurging] = useState(false);
  const [isPurgeDialogOpen, setIsPurgeDialogOpen] = useState(false);
  const [purgeConfirmationText, setPurgeConfirmationText] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 15;

  const userProfileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid]);
  const { data: profile } = useDoc<UserProfile>(userProfileRef);

  const auditQuery = useMemoFirebase(() => {
    if (!db || !user || profile?.role !== 'admin') return null;
    return query(collection(db, 'audit_logs'), orderBy('timestamp', 'desc'), limit(10000));
  }, [db, user, profile?.role]);

  const { data: logs, isLoading } = useCollection<AuditLog>(auditQuery);

  const filteredLogs = useMemo(() => {
    if (!logs) return [];
    return logs.filter(log => 
      log.officerName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.action?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.targetId?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.details?.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [logs, searchTerm]);

  useEffect(() => {
    setCurrentPage(1);
    setSelectedIds(new Set());
  }, [searchTerm]);

  const totalPages = Math.ceil(filteredLogs.length / itemsPerPage);
  const paginatedLogs = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredLogs.slice(start, start + itemsPerPage);
  }, [filteredLogs, currentPage]);

  const allOnPageSelected = paginatedLogs.length > 0 && paginatedLogs.every(log => selectedIds.has(log.id));

  const toggleSelectAll = () => {
    const next = new Set(selectedIds);
    if (allOnPageSelected) {
      paginatedLogs.forEach(log => next.delete(log.id));
    } else {
      paginatedLogs.forEach(log => next.add(log.id));
    }
    setSelectedIds(next);
  };

  const toggleSelectRow = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const isVerified = useMemo(() => {
    return purgeConfirmationText.trim().toUpperCase() === 'DELETE';
  }, [purgeConfirmationText]);

  const handleBulkPurge = async () => {
    if (!db || selectedIds.size === 0 || !user || !isVerified) return;
    
    setIsPurging(true);
    const count = selectedIds.size;
    const actorName = profile?.fullName || user.email?.split('@')[0] || 'Admin';
    const ops = Array.from(selectedIds).map((id) => (batch: import('firebase/firestore').WriteBatch) => {
      batch.delete(doc(db, 'audit_logs', id));
    });

    try {
      await commitBatchOperations(db, ops);

      logAuditAction(
        db,
        user,
        actorName,
        'RECORD_DELETED',
        'audit_ledger',
        `Administrative Purge: Permanently deleted ${count} forensic records from the ledger.`
      );

      toast({
        title: t.adminAuditLedger.toastPurgedTitle,
        description: t.adminAuditLedger.toastPurgedDesc.replace('{count}', String(count)),
      });
      
      setSelectedIds(new Set());
      setPurgeConfirmationText('');
      setIsPurgeDialogOpen(false);
    } catch {
      errorEmitter.emit('permission-error', new FirestorePermissionError({
        path: 'audit_logs',
        operation: 'delete',
      }));
    } finally {
      setIsPurging(false);
    }
  };

  const handleExportExcel = () => {
    if (filteredLogs.length === 0 || !user || !db) return;
    setIsExporting(true);
    const actorName = profile?.fullName || user.email?.split('@')[0] || 'Admin';
    
    const exportData = filteredLogs.map(log => ({
      'Timestamp': safeFormatDate(log.timestamp, 'yyyy-MM-dd HH:mm:ss', 'N/A'),
      'Officer': log.officerName,
      'Officer ID': log.officerId,
      'Protocol Action': log.action,
      'Target ID': log.targetId,
      'Narrative Payload': log.details
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Forensic_Ledger");
    XLSX.writeFile(wb, `Bureau_Audit_Ledger_${format(new Date(), 'yyyyMMdd_HHmm')}.xlsx`);

    logAuditAction(db, user, actorName, 'PERFORMANCE_REVIEW', 'audit_ledger', `Administrative Export: Generated XLS forensic archive for ${filteredLogs.length} records.`);
    
    toast({ title: t.adminAuditLedger.toastExcelTitle, description: t.adminAuditLedger.toastExcelDesc });
    setTimeout(() => setIsExporting(false), 800);
  };

  const handleExportPDF = () => {
    if (filteredLogs.length === 0 || !user || !db) return;
    setIsExporting(true);
    const actorName = profile?.fullName || user.email?.split('@')[0] || 'Admin';

    const doc = new jsPDF('l', 'mm', 'a4');
    doc.text(t.adminAuditLedger.pdfHeaderTitle, 14, 15);
    doc.setFontSize(10);
    doc.text(`Generated by: ${actorName} | Total Signatures: ${filteredLogs.length} | Date: ${format(new Date(), 'yyyy-MM-dd HH:mm')}`, 14, 22);

    const rows = filteredLogs.map(log => {
      const detailsStr = log.details || '';
      return [
        safeFormatDate(log.timestamp, 'MMM dd, HH:mm', '-'),
        log.officerName || '',
        (log.action || '').replace(/_/g, ' '),
        (log.targetId || '').substring(0, 10) + '...',
        detailsStr.length > 80 ? detailsStr.substring(0, 80) + '...' : detailsStr
      ];
    });

    autoTable(doc, {
      startY: 30,
      head: [['Timestamp', 'Signature', 'Action', 'Reference', 'Operational Payload']],
      body: rows,
      theme: 'striped',
      headStyles: { fillColor: [15, 23, 42] }
    });

    doc.save(`Bureau_Audit_Archive_${format(new Date(), 'yyyyMMdd')}.pdf`);
    
    logAuditAction(db, user, actorName, 'PERFORMANCE_REVIEW', 'audit_ledger', `Administrative Export: Generated PDF forensic archive for ${filteredLogs.length} records.`);
    
    toast({ title: t.adminAuditLedger.toastPdfTitle, description: t.adminAuditLedger.toastPdfDesc });
    setTimeout(() => setIsExporting(false), 800);
  };

  if (isLoading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="h-10 w-10 animate-spin text-primary opacity-20" />
          <p className="text-[10px] font-black uppercase tracking-[0.4em] text-muted-foreground">{t.adminAuditLedger.loadingText}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-in fade-in duration-700 pb-20">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-1">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">{t.adminAuditLedger.eyebrow}</p>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground font-headline uppercase leading-none">{t.adminAuditLedger.title}</h1>
          <p className="text-sm text-muted-foreground">{t.adminAuditLedger.subtitle}</p>
        </div>
        <div className="flex flex-col sm:flex-row items-center gap-4 w-full max-w-2xl">
          <div className="flex items-center gap-2 w-full sm:w-auto">
             <Button onClick={handleExportExcel} disabled={isExporting} variant="outline" className="flex-1 h-11 px-4 border-emerald-500/20 text-emerald-600 hover:bg-emerald-500/5 font-bold text-[10px] uppercase tracking-widest rounded-xl">
                <FileSpreadsheet className="mr-1.5 h-4 w-4" /> XLS
             </Button>
             <Button onClick={handleExportPDF} disabled={isExporting} variant="outline" className="flex-1 h-11 px-4 border-rose-500/20 text-rose-600 hover:bg-rose-500/5 font-bold text-[10px] uppercase tracking-widest rounded-xl">
                <FileText className="mr-1.5 h-4 w-4" /> PDF
             </Button>
          </div>
          <div className="relative flex-1 w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/30" />
            <Input 
              placeholder={t.adminAuditLedger.searchPlaceholder} 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="pl-10 h-11 border-border bg-card rounded-xl text-xs font-bold w-full"
            />
          </div>
          {selectedIds.size > 0 && (
            <div className="flex items-center gap-2 animate-in zoom-in duration-300 w-full sm:w-auto">
               <Button 
                variant="outline" 
                className="flex-1 sm:flex-none h-11 px-4 rounded-xl font-black text-[10px] uppercase tracking-widest border-border bg-card hover:bg-muted"
                onClick={() => setSelectedIds(new Set())}
              >
                <X className="mr-2 h-4 w-4" /> {t.adminAuditLedger.clearBtn}
              </Button>
              <Button 
                variant="destructive" 
                className="flex-1 sm:flex-none h-11 px-6 rounded-xl font-black text-[10px] uppercase tracking-widest shadow-xl shadow-destructive/10"
                onClick={() => {
                  setPurgeConfirmationText('');
                  setIsPurgeDialogOpen(true);
                }}
              >
                <Trash2 className="mr-2 h-4 w-4" /> {t.adminAuditLedger.purgeCountBtn.replace('{count}', String(selectedIds.size))}
              </Button>
            </div>
          )}
        </div>
      </div>

      <Card className="bg-white dark:bg-card rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-[0_8px_30px_rgba(15,23,42,0.04)] overflow-hidden">
        {/* Top Control Bar inside Table Card */}
        <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-card">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder={t.adminAuditLedger.searchPlaceholder}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 h-9 bg-transparent text-xs font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-300 dark:placeholder:text-slate-500 focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <Button onClick={handleExportExcel} disabled={isExporting} variant="outline" className="h-9 px-3.5 rounded-lg border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 shadow-2xs">
              <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5 text-emerald-600" /> {t.adminAuditLedger.exportXlsBtn}
            </Button>
            <Button onClick={handleExportPDF} disabled={isExporting} variant="outline" className="h-9 px-3.5 rounded-lg border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 shadow-2xs">
              <FileText className="mr-1.5 h-3.5 w-3.5 text-rose-600" /> {t.adminAuditLedger.exportPdfBtn}
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader className="bg-[#F9FAFB] dark:bg-slate-900/60">
              <TableRow className="hover:bg-transparent border-b border-slate-200/80 dark:border-slate-800 h-11">
                <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  <div className="flex items-center gap-3">
                    <Checkbox 
                      checked={allOnPageSelected} 
                      onCheckedChange={toggleSelectAll}
                    />
                    <span>{t.adminAuditLedger.colSignature}</span>
                  </div>
                </TableHead>
                <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  {t.adminAuditLedger.colDate}
                </TableHead>
                <TableHead className="h-11 px-4 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  {t.adminAuditLedger.colAction}
                </TableHead>
                <TableHead className="h-11 px-4 w-24 text-right">
                  {t.adminAuditLedger.colView}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedLogs.length > 0 ? paginatedLogs.map((log) => (
                <TableRow 
                  key={log.id} 
                  className={cn(
                    "hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors border-b border-slate-100 dark:border-slate-800/60 h-14 group",
                    selectedIds.has(log.id) && "bg-blue-50/40 dark:bg-blue-950/20"
                  )}
                >
                  <TableCell className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <Checkbox 
                        checked={selectedIds.has(log.id)} 
                        onCheckedChange={() => toggleSelectRow(log.id)}
                      />
                      <span className="text-[13px] font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                        {log.officerName}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="px-4 py-3 whitespace-nowrap">
                    <span className="text-[13px] text-slate-600 dark:text-slate-300">
                      {log.timestamp?.toDate ? formatDate(log.timestamp.toDate(), { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : t.adminAuditLedger.justNow}
                    </span>
                  </TableCell>
                  <TableCell className="px-4 py-3 whitespace-nowrap">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-semibold bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
                      {log.action.replace(/_/g, ' ')}
                    </span>
                  </TableCell>
                  <TableCell className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      title={t.adminAuditLedger.viewDetailsTooltip}
                      onClick={() => setSelectedLog(log)}
                      className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                  </TableCell>
                </TableRow>
              )) : (
                <TableRow>
                  <TableCell colSpan={4} className="h-60 text-center">
                    <div className="flex flex-col items-center justify-center gap-3 text-slate-400">
                      <ShieldCheck className="h-10 w-10 opacity-40" />
                      <p className="text-xs font-semibold">{t.adminAuditLedger.emptyLogs}</p>
                    </div>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>

        {/* Pagination Controls */}
        <TablePagination
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={filteredLogs.length}
          shownItems={paginatedLogs.length}
          itemLabel={t.adminAuditLedger.itemLabel}
          onPageChange={setCurrentPage}
        />
      </Card>

      {/* Bulk Purge Dialog */}
      <AlertDialog open={isPurgeDialogOpen} onOpenChange={(open) => {
        if (!open && !isPurging) {
          setPurgeConfirmationText('');
          setIsPurgeDialogOpen(false);
        }
      }}>
        <AlertDialogContent className="rounded-3xl sm:rounded-[32px] border-none shadow-2xl bg-popover max-w-md p-0">
          <div className="p-5 sm:p-8 text-center space-y-4 sm:space-y-6">
            <div className="mx-auto bg-destructive/10 p-4 sm:p-5 rounded-2xl w-fit">
              {isPurging ? <Loader2 className="h-8 w-8 sm:h-10 sm:w-10 text-destructive animate-spin" /> : <ShieldAlert className="h-8 w-8 sm:h-10 sm:w-10 text-destructive" />}
            </div>
            <div className="space-y-4">
              <div className="space-y-2">
                <AlertDialogTitle className="text-xl sm:text-2xl font-black text-foreground tracking-tighter uppercase leading-tight">
                  {isPurging ? t.adminAuditLedger.purgeTitlePurging : t.adminAuditLedger.purgeTitle}
                </AlertDialogTitle>
                <AlertDialogDescription className="text-xs sm:text-sm text-muted-foreground leading-relaxed font-medium break-words">
                  {isPurging 
                    ? t.adminAuditLedger.purgeDescPurging
                    : t.adminAuditLedger.purgeDesc.replace('{count}', String(selectedIds.size))
                  }
                </AlertDialogDescription>
              </div>

              {!isPurging && (
                <div className="space-y-2.5 pt-1 text-left">
                  <Label className="text-[10px] font-black uppercase text-muted-foreground tracking-widest ml-1">
                    {t.adminAuditLedger.typeDeleteLabelPrefix} <span className="text-destructive font-black">DELETE</span> {t.adminAuditLedger.typeDeleteLabelSuffix}
                  </Label>
                  <Input 
                    value={purgeConfirmationText}
                    onChange={(e) => setPurgeConfirmationText(e.target.value)}
                    placeholder={t.adminAuditLedger.confirmInputPlaceholder}
                    className="h-11 sm:h-12 bg-background border-border focus:border-destructive/50 rounded-xl text-center font-black tracking-widest uppercase placeholder:font-bold placeholder:tracking-normal placeholder:text-muted-foreground/20"
                    autoFocus
                  />
                </div>
              )}
            </div>
          </div>
          <div className="bg-muted/30 p-4 sm:p-6 flex flex-col gap-2.5">
            <Button 
              onClick={handleBulkPurge} 
              disabled={isPurging || !isVerified}
              className="w-full h-12 sm:h-14 bg-destructive hover:bg-destructive/90 text-white font-black uppercase tracking-widest text-xs rounded-2xl shadow-xl shadow-destructive/10 disabled:opacity-30 disabled:grayscale transition-all active:scale-[0.98]"
            >
              {isPurging ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : t.adminAuditLedger.confirmDestroyBtn}
            </Button>
            {!isPurging && (
              <Button 
                variant="ghost"
                onClick={() => { setPurgeConfirmationText(''); setIsPurgeDialogOpen(false); }}
                className="w-full h-11 rounded-2xl font-bold uppercase text-[10px] tracking-widest border-none bg-transparent hover:bg-card text-muted-foreground"
              >
                {t.adminAuditLedger.abortBtn}
              </Button>
            )}
          </div>
        </AlertDialogContent>
      </AlertDialog>

      {/* Forensic Detail Dialog */}
      <Dialog open={!!selectedLog} onOpenChange={(open) => !open && setSelectedLog(null)}>
        <DialogContent className="sm:max-w-[600px] p-0 rounded-3xl sm:rounded-[32px] border-none shadow-2xl bg-popover">
          <DialogHeader className="p-4 sm:p-8 border-b border-border bg-muted/30 text-left">
            <div className="flex flex-wrap items-center justify-between gap-2 w-full pr-8">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 bg-primary/10 rounded-xl shrink-0">
                   <ShieldCheck className="h-5 w-5 text-primary" />
                </div>
                <div className="min-w-0">
                   <DialogTitle className="text-base sm:text-lg font-black text-foreground uppercase tracking-tight truncate">{t.adminAuditLedger.detailModalTitle}</DialogTitle>
                   <DialogDescription className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest truncate">{t.adminAuditLedger.detailModalSubtitle}</DialogDescription>
                </div>
              </div>
              {selectedLog && (
                <span className="text-[9px] font-black uppercase px-2 py-1 bg-primary text-primary-foreground rounded-lg tracking-widest shrink-0">
                  {selectedLog.action.replace(/_/g, ' ')}
                </span>
              )}
            </div>
          </DialogHeader>

          <div className="p-4 sm:p-8 space-y-5 sm:space-y-8 bg-card">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-8">
              <div className="space-y-1.5 min-w-0">
                <p className="text-[9px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                  <User className="h-3 w-3 shrink-0" /> {t.adminAuditLedger.officialIdentityLabel}
                </p>
                <p className="text-sm font-black text-foreground break-words">{selectedLog?.officerName}</p>
                <p className="text-[9px] font-mono text-muted-foreground font-bold break-all">UID: {selectedLog?.officerId}</p>
              </div>

              <div className="space-y-1.5 min-w-0">
                <p className="text-[9px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                  <Clock className="h-3 w-3 shrink-0" /> {t.adminAuditLedger.preciseTimestampLabel}
                </p>
                <p className="text-sm font-black text-foreground">
                  {selectedLog?.timestamp?.toDate ? formatDate(selectedLog.timestamp.toDate(), { month: 'long', day: 'numeric', year: 'numeric' }) : '...'}
                </p>
                <p className="text-[9px] font-mono text-muted-foreground font-bold">
                  {selectedLog?.timestamp?.toDate ? format(selectedLog.timestamp.toDate(), 'HH:mm:ss.SSS') : '...'}
                </p>
              </div>
            </div>

            <div className="space-y-4 sm:space-y-6">
               <div className="p-4 bg-muted/30 rounded-2xl border border-border space-y-3 relative overflow-hidden">
                  <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none">
                    <History className="h-16 w-16" />
                  </div>
                  <p className="text-[9px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                    <Activity className="h-3 w-3 shrink-0" /> {t.adminAuditLedger.operationalPayloadLabel}
                  </p>
                  <p className="text-xs sm:text-sm font-medium text-foreground leading-relaxed italic relative z-10 break-words">
                    "{selectedLog?.details}"
                  </p>
               </div>

               <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 bg-primary/[0.03] border border-primary/10 rounded-2xl gap-3 sm:gap-4">
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-[9px] font-black text-muted-foreground uppercase tracking-widest flex items-center gap-2">
                      <FileDigit className="h-3 w-3 shrink-0" /> {t.adminAuditLedger.targetRefLabel}
                    </p>
                    <p className="text-[11px] font-mono font-bold text-primary break-all">{selectedLog?.targetId}</p>
                  </div>
                  <div className="h-10 w-10 rounded-xl bg-background border border-border flex items-center justify-center shrink-0">
                    <Fingerprint className="h-5 w-5 text-muted-foreground/30" />
                  </div>
               </div>
            </div>
          </div>

          <div className="p-4 border-t border-border bg-muted/30 flex justify-end">
            <Button 
              onClick={() => setSelectedLog(null)} 
              className="w-full sm:w-auto font-black text-[10px] uppercase tracking-widest h-10 px-8 rounded-xl"
            >
              {t.adminAuditLedger.closeEntryBtn}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

