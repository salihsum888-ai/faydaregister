'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useMemoFirebase, useCollection, useUser, useFirestore, useDoc } from '@/firebase';
import { collection, query, limit, where, doc } from 'firebase/firestore';
import { RegistrationsList } from '@/components/registrations/registrations-list';
import { Loader2 } from 'lucide-react';
import { Registration, UserProfile } from '@/lib/types';
import { useTranslation } from '@/i18n/language-provider';

export default function RegistrationsManagementPage() {
  const { user, isUserLoading } = useUser();
  const db = useFirestore();
  const router = useRouter();
  const { t } = useTranslation();

  useEffect(() => {
    if (!isUserLoading && !user) {
      router.replace('/login');
    }
  }, [isUserLoading, user, router]);

  const userProfileRef = useMemoFirebase(() => {
    if (!db || !user?.uid) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid]);
  const { data: profile, isLoading: isProfileLoading } = useDoc<UserProfile>(userProfileRef);

  const isAdmin = profile?.role === 'admin';

  const registrationsQuery = useMemoFirebase(() => {
    if (!db || !user || isProfileLoading) return null;
    if (isAdmin) {
      return query(collection(db, 'registrations'), limit(10000));
    }
    return query(
      collection(db, 'registrations'),
      where('assignedReviewerId', '==', user.uid),
      limit(10000)
    );
  }, [db, user, isProfileLoading, isAdmin]);

  const { data: registrations, isLoading } = useCollection<Registration>(registrationsQuery);

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {isUserLoading || isProfileLoading || isLoading ? (
        <div className="flex flex-col items-center justify-center gap-3 py-20">
          <Loader2 className="h-8 w-8 animate-spin text-primary opacity-40" />
          <p className="text-xs font-semibold text-muted-foreground">{t.common.loading}</p>
        </div>
      ) : (
        <RegistrationsList initialRegistrations={registrations || []} />
      )}
    </div>
  );
}
