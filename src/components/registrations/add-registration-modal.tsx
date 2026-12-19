"use client";

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useState, useMemo, useEffect } from 'react';
import { doc } from 'firebase/firestore';
import { useFirestore, useUser, useDoc, useMemoFirebase } from '@/firebase';
import { setDocumentNonBlocking } from '@/firebase/non-blocking-updates';
import { logAuditAction } from '@/lib/audit';
import { UserProfile } from '@/lib/types';
import { useToast } from '@/hooks/use-toast';
import { useTranslation } from '@/i18n/language-provider';
import { FaydaSlipScanner } from '@/components/registrations/fayda-slip-scanner';
import { ExtractedFaydaSlip, formatSlipDetailsNote } from '@/lib/fayda-slip';

export function AddRegistrationModal() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const db = useFirestore();
  const { user } = useUser();
  const [open, setOpen] = useState(false);

  const userProfileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid]);
  const { data: profile } = useDoc<UserProfile>(userProfileRef);

  const formSchema = useMemo(
    () =>
      z
        .object({
          applicantName: z.string().trim().min(2, t.registrationModal.valNameMin),
          id: z
            .string()
            .trim()
            .refine(
              (val) => /^\d{29}$/.test(val.replace(/\s+/g, '')),
              t.registrationModal.valRidExact
            ),
          submissionDate: z.string().min(1, t.registrationModal.valDateReq),
          phone: z
            .string()
            .trim()
            .refine(
              (val) => /^\+?[\d\s\-()]{6,20}$/.test(val) && val.replace(/\D/g, '').length >= 6,
              t.registrationModal.valPhoneDigits
            ),
          status: z.enum(['Processed', 'Pending Review', 'Rejected', 'Processing', 'Failed']),
          rejectionReason: z.string().optional(),
          officer: z.string().optional(),
          location: z.string().trim().min(1, t.registrationModal.valLocationReq),
          remarks: z.string().optional(),
        })
        .refine(
          (data) => {
            if (data.status === 'Rejected') {
              return Boolean(data.rejectionReason && data.rejectionReason.trim().length > 0);
            }
            return true;
          },
          {
            message: t.registrationModal.selectReasonPlaceholder,
            path: ['rejectionReason'],
          }
        ),
    [t]
  );

  type FormValues = z.infer<typeof formSchema>;

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      applicantName: '',
      id: '',
      submissionDate: new Date().toISOString().split('T')[0],
      phone: '',
      status: 'Pending Review',
      rejectionReason: '',
      officer: '',
      location: '',
      remarks: '',
    },
  });

  const selectedStatus = form.watch('status');

  useEffect(() => {
    if (open && profile?.fullName && !form.getValues('officer') && !form.getFieldState('officer').isDirty) {
      form.setValue('officer', profile.fullName);
    }
  }, [open, profile?.fullName, form]);

  const handleApplyExtractedSlip = (slip: ExtractedFaydaSlip) => {
    if (slip.fullNameEnglish) {
      form.setValue('applicantName', slip.fullNameEnglish, { shouldValidate: true, shouldDirty: true });
    }
    if (slip.registrationNumber) {
      form.setValue('id', slip.registrationNumber, { shouldValidate: true, shouldDirty: true });
    }
    if (slip.registrationDate) {
      form.setValue('submissionDate', slip.registrationDate, { shouldValidate: true, shouldDirty: true });
    }
    if (slip.phone) {
      form.setValue('phone', slip.phone, { shouldValidate: true, shouldDirty: true });
    }
    if (slip.regOfficer) {
      form.setValue('officer', slip.regOfficer, { shouldDirty: true });
    }
    if (slip.regCenter) {
      form.setValue('location', slip.regCenter, { shouldValidate: true, shouldDirty: true });
    }
    const extraNote = formatSlipDetailsNote(slip);
    if (extraNote) {
      const existing = (form.getValues('remarks') || '').trim();
      if (!existing) {
        form.setValue('remarks', extraNote, { shouldDirty: true });
      } else if (!existing.includes(extraNote)) {
        form.setValue('remarks', `${existing}\n${extraNote}`, { shouldDirty: true });
      }
    }

    toast({
      title: t.registrationModal.scanToastAppliedTitle,
      description: t.registrationModal.scanToastAppliedDesc,
    });
  };

  function onSubmit(values: FormValues) {
    if (!db || !user) {
      toast({
        variant: 'destructive',
        title: t.registrationModal.scanAuthRequired,
      });
      return;
    }

    const normalizedId = values.id.replace(/\D/g, '').trim();
    const actorName = profile?.fullName || user.displayName || user.email?.split('@')[0] || 'Official';
    const parsedDate = new Date(values.submissionDate);
    const isoSubDate = !Number.isNaN(parsedDate.getTime())
      ? parsedDate.toISOString()
      : new Date().toISOString();

    const data = {
      id: normalizedId,
      applicantName: values.applicantName.trim(),
      phone: values.phone.trim(),
      status: values.status,
      officer: (values.officer || actorName).trim(),
      location: values.location.trim(),
      remarks: (values.remarks || '').trim(),
      rejectionReason: values.status === 'Rejected' ? (values.rejectionReason || '').trim() : '',
      submissionDate: isoSubDate,
      updatedAt: new Date().toISOString(),
      assignedReviewerId: user.uid,
      requiredFieldsFilled: true,
      attachmentsIncluded: false,
    };

    setDocumentNonBlocking(doc(db, 'registrations', normalizedId), data, { merge: true });
    logAuditAction(
      db,
      user,
      actorName,
      'RECORD_CREATED',
      normalizedId,
      `Registry: Created new registration for ${data.applicantName}.`
    );

    toast({
      title: t.registrationModal.toastCreatedTitle,
      description: t.registrationModal.toastCreatedDesc.replace('{name}', data.applicantName),
    });

    setOpen(false);
    form.reset({
      applicantName: '',
      id: '',
      submissionDate: new Date().toISOString().split('T')[0],
      phone: '',
      status: 'Pending Review',
      rejectionReason: '',
      officer: profile?.fullName || '',
      location: '',
      remarks: '',
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="bg-[#0f172a] hover:bg-[#1e293b] text-white font-semibold shadow-sm">
          {t.registrationModal.addRegistrationBtn}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[520px] p-0 overflow-hidden max-h-[90dvh] overflow-y-auto rounded-xl">
        <DialogHeader className="p-4 sm:p-5 border-b bg-slate-50/50 dark:bg-white/[0.03]">
          <DialogTitle className="text-lg font-bold text-foreground">
            {t.registrationModal.newModalTitle}
          </DialogTitle>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="p-4 sm:p-5 space-y-3">
            <FaydaSlipScanner onExtracted={handleApplyExtractedSlip} />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="applicantName"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[10px] font-bold uppercase text-muted-foreground">
                      {t.registrationModal.fullNameLabel}
                    </FormLabel>
                    <FormControl>
                      <Input placeholder={t.registrationModal.fullNamePlaceholder} {...field} className="h-9 text-sm" />
                    </FormControl>
                    <FormMessage className="text-[9px]" />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[10px] font-bold uppercase text-muted-foreground">
                      {t.registrationModal.ridLabel.replace('{count}', String((field.value || '').length))}
                    </FormLabel>
                    <FormControl>
                      <Input
                        placeholder={t.registrationModal.ridPlaceholder}
                        {...field}
                        onChange={(e) => field.onChange(e.target.value.replace(/\D/g, '').slice(0, 29))}
                        className="h-9 text-xs font-mono"
                        maxLength={48}
                      />
                    </FormControl>
                    <FormMessage className="text-[9px]" />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="submissionDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[10px] font-bold uppercase text-muted-foreground">
                      {t.registrationModal.dateLabel}
                    </FormLabel>
                    <FormControl>
                      <Input type="date" {...field} className="h-9 text-sm" />
                    </FormControl>
                    <FormMessage className="text-[9px]" />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="phone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[10px] font-bold uppercase text-muted-foreground">
                      {t.registrationModal.phoneLabel}
                    </FormLabel>
                    <FormControl>
                      <Input placeholder={t.registrationModal.phonePlaceholder} {...field} className="h-9 text-sm" />
                    </FormControl>
                    <FormMessage className="text-[9px]" />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="status"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[10px] font-bold uppercase text-muted-foreground">
                      {t.registrationModal.statusLabel}
                    </FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue placeholder={t.registrationModal.selectStatusPlaceholder} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="Pending Review">{t.common.status['Pending Review']}</SelectItem>
                        <SelectItem value="Processed">{t.common.status.Processed}</SelectItem>
                        <SelectItem value="Processing">{t.common.status.Processing}</SelectItem>
                        <SelectItem value="Rejected">{t.common.status.Rejected}</SelectItem>
                        <SelectItem value="Failed">{t.common.status.Failed}</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage className="text-[9px]" />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="officer"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[10px] font-bold uppercase text-muted-foreground">
                      {t.registrationModal.officerLabel}
                    </FormLabel>
                    <FormControl>
                      <Input placeholder={t.registrationModal.officerPlaceholder} {...field} className="h-9 text-sm" />
                    </FormControl>
                    <FormMessage className="text-[9px]" />
                  </FormItem>
                )}
              />
            </div>

            {selectedStatus === 'Rejected' && (
              <FormField
                control={form.control}
                name="rejectionReason"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[10px] font-bold uppercase text-rose-500">
                      {t.registrationModal.rejectionReasonLabel}
                    </FormLabel>
                    <Select onValueChange={field.onChange} value={field.value || undefined}>
                      <FormControl>
                        <SelectTrigger className="h-9 text-sm border-rose-300 bg-rose-500/10 text-rose-600">
                          <SelectValue placeholder={t.registrationModal.selectReasonPlaceholder} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="Biometric Match">{t.registrationModal.reasonBiometricMatch}</SelectItem>
                        <SelectItem value="Rejected by Superveser">{t.registrationModal.reasonSupervisor}</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage className="text-[9px]" />
                  </FormItem>
                )}
              />
            )}

            <FormField
              control={form.control}
              name="location"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[10px] font-bold uppercase text-muted-foreground">
                    {t.registrationModal.locationLabel} *
                  </FormLabel>
                  <FormControl>
                    <Input placeholder={t.registrationModal.locationPlaceholder} {...field} className="h-9 text-sm" />
                  </FormControl>
                  <FormMessage className="text-[9px]" />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="remarks"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[10px] font-bold uppercase text-muted-foreground">
                    {t.registrationModal.remarksLabel}
                  </FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder={t.registrationModal.remarksPlaceholder}
                      className="resize-none min-h-[70px] text-sm"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage className="text-[9px]" />
                </FormItem>
              )}
            />

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-3">
              <Button type="button" variant="outline" onClick={() => setOpen(false)} className="w-full sm:w-auto h-9 px-6 text-sm">
                {t.registrationModal.discardBtn}
              </Button>
              <Button type="submit" className="w-full sm:w-auto bg-primary hover:bg-primary/90 h-9 px-6 text-sm">
                {t.common.save}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
