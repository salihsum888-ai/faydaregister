'use client';

import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  X,
  Send,
  Loader2,
  Copy,
  Check,
  Trash2,
  AlertCircle,
  ArrowUpRight,
  RotateCcw,
  MessageSquare,
  Activity,
  Compass,
  Building2,
  Printer,
  LineChart,
  CalendarPlus,
  ShieldCheck,
  FileCheck,
  Search,
  SendHorizontal,
  Hand,
  Smile,
  Brain,
  Moon,
  Move,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Download,
  Square,
  Sparkles,
  AudioLines,
} from 'lucide-react';
import { collection, doc, limit, query, where } from 'firebase/firestore';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useUser, useFirestore, useDoc, useCollection, useMemoFirebase } from '@/firebase';
import { Registration, UserProfile } from '@/lib/types';
import { useTranslation } from '@/i18n/language-provider';
import { cn, safeParseDate } from '@/lib/utils';
import { FaydaCompanionCharacter, CompanionMood } from '@/components/ai/fayda-companion-character';
import {
  KOKORO_VOICES,
  KOKORO_SPEED_OPTIONS,
  type KokoroStatus,
  type VoicePrefs,
  clearKokoroCache,
  cancelKokoroDownload,
  downloadKokoroModel,
  isKokoroLoaded,
  preloadKokoroVoice,
  readVoicePrefs,
  saveVoicePrefs,
  speakWithBestVoice,
  stopSpeaking,
} from '@/lib/kokoro-voice';
import { matchFaydiCommand } from '@/lib/faydi-commands';
import {
  ACCEPTED_SLIP_IMAGE_TYPES,
  MAX_RAW_SLIP_BYTES,
  prepareSlipImageForOcr,
  type ExtractedFaydaSlip,
} from '@/lib/fayda-slip';
import { RegistrationFormModal } from '@/components/registrations/registration-form-modal';
import { useToast } from '@/hooks/use-toast';

type AssistantTab = 'chat' | 'pulse' | 'guide';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  isError?: boolean;
  retryPrompt?: string;
}

interface CompanionPrefs {
  followEnabled: boolean;
  tipsEnabled: boolean;
  offsetX: number;
  offsetY: number;
}

const PREFS_STORAGE_KEY = 'fayda-companion-prefs-v1';
const DEFAULT_PREFS: CompanionPrefs = {
  followEnabled: true,
  tipsEnabled: true,
  offsetX: 0,
  offsetY: 0,
};

function readStoredPrefs(): CompanionPrefs {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<CompanionPrefs>;
    return {
      followEnabled: typeof parsed.followEnabled === 'boolean' ? parsed.followEnabled : true,
      tipsEnabled: typeof parsed.tipsEnabled === 'boolean' ? parsed.tipsEnabled : true,
      offsetX: typeof parsed.offsetX === 'number' && Number.isFinite(parsed.offsetX) ? parsed.offsetX : 0,
      offsetY: typeof parsed.offsetY === 'number' && Number.isFinite(parsed.offsetY) ? parsed.offsetY : 0,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function saveStoredPrefs(prefs: CompanionPrefs) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

function renderInlineTokens(line: string, keyPrefix: string): React.ReactNode[] {
  const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={`${keyPrefix}-b-${idx}`} className="font-bold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={`${keyPrefix}-c-${idx}`}
          className="rounded-md border border-border/80 bg-background/80 px-1 py-0.5 font-mono text-[11px] text-foreground break-all"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={`${keyPrefix}-t-${idx}`}>{part}</span>;
  });
}

function FormattedAssistantText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed break-words text-foreground">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={`sp-${idx}`} className="h-1" />;
        }
        if (/^([-*_])\1{2,}$/.test(line)) {
          return <hr key={`hr-${idx}`} className="my-2 border-border/70" />;
        }
        const heading = line.match(/^#{1,4}\s+(.*)$/);
        if (heading) {
          return (
            <p key={`h-${idx}`} className="pt-1 text-[13px] font-bold text-foreground">
              {renderInlineTokens(heading[1], `h-${idx}`)}
            </p>
          );
        }
        const isBullet = /^[-*•]\s+/.test(line);
        if (isBullet) {
          const clean = line.replace(/^[-*•]\s+/, '');
          return (
            <div key={`li-${idx}`} className="flex items-start gap-2 pl-1">
              <span className="mt-2 h-1.5 w-1.5 rounded-full bg-accent shrink-0" />
              <span className="min-w-0 flex-1">{renderInlineTokens(clean, `li-${idx}`)}</span>
            </div>
          );
        }
        const numbered = line.match(/^(\d+)\.\s+(.*)$/);
        if (numbered) {
          return (
            <div key={`ol-${idx}`} className="flex items-start gap-2 pl-0.5">
              <span className="font-bold text-accent shrink-0 tabular-nums text-[12px] leading-relaxed">
                {numbered[1]}.
              </span>
              <span className="min-w-0 flex-1">{renderInlineTokens(numbered[2], `ol-${idx}`)}</span>
            </div>
          );
        }
        return (
          <p key={`p-${idx}`} className="min-w-0">
            {renderInlineTokens(line, `p-${idx}`)}
          </p>
        );
      })}
    </div>
  );
}

export function FaydaAiAssistant() {
  const pathname = usePathname();
  const router = useRouter();
  const { setTheme } = useTheme();
  const { user } = useUser();
  const db = useFirestore();
  const { t, locale, setLocale, formatNumber } = useTranslation();

  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<AssistantTab>('chat');
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [mobileViewportHeight, setMobileViewportHeight] = useState<number | null>(null);

  const [prefs, setPrefs] = useState<CompanionPrefs>(DEFAULT_PREFS);
  const [prefsHydrated, setPrefsHydrated] = useState(false);
  const [lookTarget, setLookTarget] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [followGlideY, setFollowGlideY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [manualMood, setManualMood] = useState<CompanionMood | null>(null);
  const [isSleepy, setIsSleepy] = useState(false);
  const [showTipBubble, setShowTipBubble] = useState(false);
  const [isReducedMotion, setIsReducedMotion] = useState(false);

  // Voice (Kokoro neural TTS + SpeechRecognition mic) state
  const [voicePrefs, setVoicePrefs] = useState<VoicePrefs>({
    voiceId: 'af_heart',
    autoSpeak: false,
    speed: 1.05,
    kokoroDownloadedBefore: false,
  });
  const [kokoroStatus, setKokoroStatus] = useState<KokoroStatus>('idle');
  const [kokoroProgress, setKokoroProgress] = useState(0);
  const [kokoroFileLabel, setKokoroFileLabel] = useState('');
  const [kokoroError, setKokoroError] = useState<string | null>(null);
  const [lastEngineUsed, setLastEngineUsed] = useState<'kokoro' | 'browser' | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [isVoiceMode, setIsVoiceMode] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [micSupported, setMicSupported] = useState(true);
  const [micError, setMicError] = useState<string | null>(null);
  const [isSlipDragOver, setIsSlipDragOver] = useState(false);
  const [isProcessingSlip, setIsProcessingSlip] = useState(false);
  const [slipStatusText, setSlipStatusText] = useState<string | null>(null);
  const [droppedSlip, setDroppedSlip] = useState<ExtractedFaydaSlip | null>(null);
  const [isDroppedFormOpen, setIsDroppedFormOpen] = useState(false);
  const [floatingNotice, setFloatingNotice] = useState<string | null>(null);
  const { toast } = useToast();

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const launcherWrapRef = useRef<HTMLDivElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const headerCharRef = useRef<HTMLButtonElement>(null);
  const isSleepyRef = useRef(false);
  const lastSleepResetRef = useRef(0);
  const isDesktopRef = useRef(false);
  const followGlideYRef = useRef(0);
  const lookTargetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragLiveOffsetRef = useRef<{ offsetX: number; offsetY: number } | null>(null);
  const kokoroCancelledRef = useRef(false);
  const voiceModeRef = useRef(false);
  const mountedRef = useRef(true);
  const dragEnterDepthRef = useRef(0);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoListenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startListeningRef = useRef<(() => void) | null>(null);
  const moodTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sleepTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tipTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recognitionRef = useRef<{ stop: () => void; abort: () => void } | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    baseOffsetX: number;
    baseOffsetY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    baseOffsetX: 0,
    baseOffsetY: 0,
    moved: false,
  });

  const isHiddenRoute =
    pathname === '/' || pathname === '/login' || pathname.startsWith('/communication');

  useEffect(() => {
    setPrefs(readStoredPrefs());
    setVoicePrefs(readVoicePrefs());
    if (isKokoroLoaded()) setKokoroStatus('ready');
    setPrefsHydrated(true);
    if (typeof window !== 'undefined') {
      const win = window as unknown as {
        SpeechRecognition?: unknown;
        webkitSpeechRecognition?: unknown;
      };
      setMicSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      setIsReducedMotion(mq.matches);
      const onChange = (e: MediaQueryListEvent) => setIsReducedMotion(e.matches);
      mq.addEventListener('change', onChange);

      const desktopMq = window.matchMedia('(min-width: 1024px)');
      isDesktopRef.current = desktopMq.matches;
      const onDesktopChange = (e: MediaQueryListEvent) => {
        isDesktopRef.current = e.matches;
      };
      desktopMq.addEventListener('change', onDesktopChange);

      return () => {
        mq.removeEventListener('change', onChange);
        desktopMq.removeEventListener('change', onDesktopChange);
        stopSpeaking();
        try {
          recognitionRef.current?.abort();
        } catch {
          // Ignore
        }
      };
    }
  }, []);

  const updateVoicePrefs = useCallback((patch: Partial<VoicePrefs>) => {
    setVoicePrefs((prev) => {
      const next = { ...prev, ...patch };
      saveVoicePrefs(next);
      return next;
    });
  }, []);

  const updatePrefs = useCallback((patch: Partial<CompanionPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveStoredPrefs(next);
      return next;
    });
  }, []);

  const triggerTemporaryMood = useCallback((mood: CompanionMood, durationMs = 2200) => {
    if (moodTimeoutRef.current) clearTimeout(moodTimeoutRef.current);
    setIsSleepy(false);
    setManualMood(mood);
    if (durationMs > 0) {
      moodTimeoutRef.current = setTimeout(() => {
        setManualMood((cur) => (cur === mood ? null : cur));
      }, durationMs);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (moodTimeoutRef.current) clearTimeout(moodTimeoutRef.current);
      if (sleepTimeoutRef.current) clearTimeout(sleepTimeoutRef.current);
      if (tipTimeoutRef.current) clearTimeout(tipTimeoutRef.current);
    };
  }, []);

  const currentTip = useMemo(() => {
    if (pathname.startsWith('/status-check')) return t.aiAssistant.tipVerify;
    if (pathname.startsWith('/resend')) return t.aiAssistant.tipResend;
    if (pathname.startsWith('/full-registration') || pathname.startsWith('/registrations')) {
      return t.aiAssistant.tipRegistry;
    }
    if (pathname.startsWith('/schools-students')) return t.aiAssistant.tipInstitutions;
    if (pathname.startsWith('/printing')) return t.aiAssistant.tipPrinting;
    if (pathname.startsWith('/full-performance') || pathname.startsWith('/performance')) {
      return t.aiAssistant.tipPerformance;
    }
    if (pathname.startsWith('/daily-registrations')) return t.aiAssistant.tipDaily;
    if (pathname.startsWith('/admin')) return t.aiAssistant.tipAdmin;
    if (pathname.startsWith('/dashboard')) return t.aiAssistant.tipDashboard;
    return t.aiAssistant.tipDefault;
  }, [pathname, t.aiAssistant]);

  useEffect(() => {
    if (isHiddenRoute || !user || !prefsHydrated) return;
    triggerTemporaryMood('wave', 1800);

    if (prefs.tipsEnabled && !isOpen) {
      setShowTipBubble(true);
      if (tipTimeoutRef.current) clearTimeout(tipTimeoutRef.current);
      tipTimeoutRef.current = setTimeout(() => {
        setShowTipBubble(false);
      }, 6500);
    } else {
      setShowTipBubble(false);
    }
  }, [pathname, isHiddenRoute, user, prefsHydrated, prefs.tipsEnabled, isOpen, triggerTemporaryMood]);

  const clampOffsets = useCallback((offsetX: number, offsetY: number) => {
    if (typeof window === 'undefined') return { offsetX, offsetY };
    const isDesktop = window.matchMedia('(min-width: 1024px)').matches;
    const minBottom = isDesktop ? 24 : 124;
    const maxOffsetX = Math.max(0, window.innerWidth - 96);
    const maxOffsetY = Math.max(0, window.innerHeight - minBottom - 96);
    return {
      offsetX: Math.min(Math.max(offsetX, 0), maxOffsetX),
      offsetY: Math.min(Math.max(offsetY, 0), maxOffsetY),
    };
  }, []);

  useEffect(() => {
    const onResize = () => {
      setPrefs((prev) => {
        const clamped = clampOffsets(prev.offsetX, prev.offsetY);
        if (clamped.offsetX === prev.offsetX && clamped.offsetY === prev.offsetY) {
          return prev;
        }
        const next = { ...prev, ...clamped };
        saveStoredPrefs(next);
        return next;
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [clampOffsets]);

  useEffect(() => {
    isSleepyRef.current = isSleepy;
  }, [isSleepy]);

  useEffect(() => {
    if (isHiddenRoute || !user) return;

    const resetSleepTimer = () => {
      const now = Date.now();
      if (isSleepyRef.current) {
        isSleepyRef.current = false;
        setIsSleepy(false);
      }
      if (now - lastSleepResetRef.current < 2000) return;
      lastSleepResetRef.current = now;
      if (sleepTimeoutRef.current) clearTimeout(sleepTimeoutRef.current);
      sleepTimeoutRef.current = setTimeout(() => {
        isSleepyRef.current = true;
        setIsSleepy(true);
      }, 45_000);
    };

    lastSleepResetRef.current = 0;
    resetSleepTimer();

    let lookRafId = 0;
    let scrollRafId = 0;
    let pendingPointer: { x: number; y: number } | null = null;

    const applyLook = () => {
      lookRafId = 0;
      if (!pendingPointer || dragStateRef.current.active) return;
      const anchor = isOpen ? headerCharRef.current : launcherRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = pendingPointer.x - cx;
      const dy = pendingPointer.y - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const strength = Math.min(1, dist / 260);
      const nextX = Math.round(((dx / dist) * strength) * 20) / 20;
      const nextY = Math.round(((dy / dist) * strength) * 20) / 20;

      if (
        Math.abs(nextX - lookTargetRef.current.x) >= 0.08 ||
        Math.abs(nextY - lookTargetRef.current.y) >= 0.08
      ) {
        lookTargetRef.current = { x: nextX, y: nextY };
        setLookTarget({ x: nextX, y: nextY });
      }

      if (!isOpen && prefs.followEnabled && !isReducedMotion && !dragStateRef.current.active) {
        if (isDesktopRef.current && prefs.offsetY < 40) {
          const ratio = Math.max(0, Math.min(1, pendingPointer.y / window.innerHeight));
          const targetGlide = -Math.round((1 - ratio) * 44);
          if (Math.abs(targetGlide - followGlideYRef.current) >= 4) {
            followGlideYRef.current = targetGlide;
            setFollowGlideY(targetGlide);
          }
        } else if (followGlideYRef.current !== 0) {
          followGlideYRef.current = 0;
          setFollowGlideY(0);
        }
      }
    };

    const applyScrollGlide = () => {
      scrollRafId = 0;
      if (isOpen || !prefs.followEnabled || isReducedMotion || dragStateRef.current.active) return;
      if (!isDesktopRef.current || prefs.offsetY >= 40) return;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, window.scrollY / maxScroll));
      const targetGlide = -Math.round(progress * 52);
      if (Math.abs(targetGlide - followGlideYRef.current) >= 4) {
        followGlideYRef.current = targetGlide;
        setFollowGlideY(targetGlide);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      resetSleepTimer();
      if (!prefs.followEnabled || isReducedMotion || dragStateRef.current.active) return;
      pendingPointer = { x: e.clientX, y: e.clientY };
      if (!lookRafId) {
        lookRafId = window.requestAnimationFrame(applyLook);
      }
    };

    const onScroll = () => {
      resetSleepTimer();
      if (isOpen || !prefs.followEnabled || isReducedMotion || dragStateRef.current.active) return;
      if (!scrollRafId) {
        scrollRafId = window.requestAnimationFrame(applyScrollGlide);
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (lookRafId) window.cancelAnimationFrame(lookRafId);
      if (scrollRafId) window.cancelAnimationFrame(scrollRafId);
      if (sleepTimeoutRef.current) clearTimeout(sleepTimeoutRef.current);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('scroll', onScroll);
    };
  }, [isHiddenRoute, user, isOpen, prefs.followEnabled, prefs.offsetY, isReducedMotion]);

  useEffect(() => {
    if (!prefs.followEnabled || isReducedMotion) {
      followGlideYRef.current = 0;
      lookTargetRef.current = { x: 0, y: 0 };
      setFollowGlideY(0);
      setLookTarget({ x: 0, y: 0 });
    }
  }, [prefs.followEnabled, isReducedMotion]);

  const userProfileRef = useMemoFirebase(() => {
    if (!db || !user?.uid || isHiddenRoute) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid, isHiddenRoute]);
  const { data: profile } = useDoc<UserProfile>(userProfileRef);

  const hasProfile = Boolean(profile);
  const isAdmin = profile?.role === 'admin';
  const userId = user?.uid || null;

  // Depend only on stable primitives (userId, hasProfile, isAdmin) — NOT the profile object,
  // because the 35s presence heartbeat updates users/{uid} and would otherwise re-fetch 5,000 docs!
  const registrationsQuery = useMemoFirebase(() => {
    if (!db || !userId || !isOpen || !hasProfile || isHiddenRoute) return null;
    if (isAdmin) {
      return query(collection(db, 'registrations'), limit(5000));
    }
    return query(
      collection(db, 'registrations'),
      where('assignedReviewerId', '==', userId),
      limit(5000)
    );
  }, [db, userId, isOpen, hasProfile, isAdmin, isHiddenRoute]);

  const { data: registrations, isLoading: isRegsLoading } = useCollection<Registration>(registrationsQuery);

  const stats = useMemo(() => {
    const regs = registrations || [];
    const todayStr = new Date().toISOString().split('T')[0];
    let processed = 0;
    let processing = 0;
    let pendingReview = 0;
    let rejected = 0;
    let failed = 0;
    let todayCount = 0;

    for (const r of regs) {
      if (r.status === 'Processed') processed++;
      else if (r.status === 'Processing') processing++;
      else if (r.status === 'Pending Review') pendingReview++;
      else if (r.status === 'Rejected') rejected++;
      else if (r.status === 'Failed') failed++;

      const parsed = safeParseDate(r.submissionDate);
      if (parsed && parsed.toISOString().split('T')[0] === todayStr) {
        todayCount++;
      }
    }

    const total = regs.length;
    const completionPct = total > 0 ? Math.round((processed / total) * 100) : 0;

    return {
      total,
      processed,
      processing,
      pendingReview,
      rejected,
      failed,
      todayCount,
      completionPct,
    };
  }, [registrations]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 40), 112)}px`;
  }, [input, isOpen, activeTab]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'chat') return;
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages, isSending, isOpen, activeTab]);

  useEffect(() => {
    if (!isOpen) {
      setMobileViewportHeight(null);
      return;
    }

    const isDesktop =
      typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches;

    const timer =
      isDesktop && activeTab === 'chat'
        ? setTimeout(() => textareaRef.current?.focus(), 140)
        : null;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    let prevOverflow = '';
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const handleViewportResize = () => {
      if (!vv) return;
      const mobileNow = window.matchMedia('(max-width: 1023px)').matches;
      setMobileViewportHeight(mobileNow ? vv.height : null);
    };

    if (!isDesktop) {
      prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      handleViewportResize();
      vv?.addEventListener('resize', handleViewportResize);
      window.addEventListener('resize', handleViewportResize);
    }

    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
      if (!isDesktop) {
        document.body.style.overflow = prevOverflow;
        vv?.removeEventListener('resize', handleViewportResize);
        window.removeEventListener('resize', handleViewportResize);
      }
    };
  }, [isOpen, activeTab]);

  const showFloatingNotice = useCallback((text: string, durationMs = 3600) => {
    setFloatingNotice(text);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      setFloatingNotice((prev) => (prev === text ? null : prev));
    }, durationMs);
  }, []);

  useEffect(() => {
    voiceModeRef.current = isVoiceMode;
  }, [isVoiceMode]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (autoListenTimerRef.current) clearTimeout(autoListenTimerRef.current);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const speakMessage = useCallback(
    (text: string, msgId?: string, opts?: { resumeVoice?: boolean; voiceIdOverride?: string }) => {
      setSpeakingMsgId(msgId || null);
      void speakWithBestVoice(text, {
        voiceId: opts?.voiceIdOverride || voicePrefs.voiceId,
        speed: voicePrefs.speed,
        locale,
        onEngineUsed: (engine) => {
          setLastEngineUsed(engine);
        },
        onStart: () => {
          setIsSpeaking(true);
          setIsSleepy(false);
        },
        onEnd: () => {
          setIsSpeaking(false);
          setSpeakingMsgId(null);
          if (opts?.resumeVoice && voiceModeRef.current && mountedRef.current) {
            if (autoListenTimerRef.current) clearTimeout(autoListenTimerRef.current);
            // Small pause lets speaker audio clear so the mic does not capture Faydi's own voice
            autoListenTimerRef.current = setTimeout(() => {
              if (voiceModeRef.current && mountedRef.current) {
                startListeningRef.current?.();
              }
            }, 300);
          }
        },
      });
    },
    [voicePrefs.voiceId, voicePrefs.speed, locale]
  );

  const handleStopSpeaking = useCallback(() => {
    if (autoListenTimerRef.current) {
      clearTimeout(autoListenTimerRef.current);
      autoListenTimerRef.current = null;
    }
    stopSpeaking();
    setIsSpeaking(false);
    setSpeakingMsgId(null);
  }, []);

  const handleDownloadKokoro = useCallback(async () => {
    if (kokoroStatus === 'downloading') return;
    kokoroCancelledRef.current = false;
    setKokoroStatus('downloading');
    setKokoroError(null);
    setKokoroProgress(3);
    try {
      await downloadKokoroModel(
        (pct, label) => {
          if (kokoroCancelledRef.current) return;
          setKokoroProgress(pct);
          setKokoroFileLabel(label);
        },
        voicePrefs.voiceId
      );
      if (kokoroCancelledRef.current) return;
      setKokoroStatus('ready');
      setKokoroProgress(100);
      setKokoroFileLabel('');
      updateVoicePrefs({ kokoroDownloadedBefore: true });
      triggerTemporaryMood('happy', 1800);
    } catch (err) {
      if (kokoroCancelledRef.current) {
        setKokoroStatus('idle');
        setKokoroError(null);
        return;
      }
      setKokoroStatus('error');
      setKokoroError(err instanceof Error ? err.message : t.aiAssistant.voiceDownloadError);
    }
  }, [
    kokoroStatus,
    voicePrefs.voiceId,
    updateVoicePrefs,
    triggerTemporaryMood,
    t.aiAssistant.voiceDownloadError,
  ]);

  const handleCancelKokoro = useCallback(() => {
    kokoroCancelledRef.current = true;
    cancelKokoroDownload();
    setKokoroStatus('idle');
    setKokoroProgress(0);
    setKokoroFileLabel('');
    setKokoroError(null);
  }, []);

  const handleClearKokoro = useCallback(async () => {
    await clearKokoroCache();
    setKokoroStatus('idle');
    setKokoroProgress(0);
    setKokoroFileLabel('');
    setIsSpeaking(false);
    setSpeakingMsgId(null);
    updateVoicePrefs({ kokoroDownloadedBefore: false });
  }, [updateVoicePrefs]);

  const sendMessage = useCallback(
    async (rawText: string, options?: { fromVoice?: boolean }) => {
      const text = rawText.trim();
      if (!text || isSending || !user) return;
      const shouldSpeak = Boolean(options?.fromVoice || voiceModeRef.current || voicePrefs.autoSpeak);
      const resumeVoiceAfter = Boolean(
        (options?.fromVoice || voiceModeRef.current) && voiceModeRef.current
      );

      setActiveTab('chat');
      setMicError(null);

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: text,
      };

      // First check if this is a direct task/voice command Faydi can perform immediately
      const commandResult = matchFaydiCommand(text, stats, profile?.role === 'admin');
      if (commandResult.matched) {
        const replyId = `c-${Date.now()}`;
        const replyMsg: ChatMessage = {
          id: replyId,
          role: 'assistant',
          content: commandResult.reply,
        };
        setMessages((prev) => [...prev, userMsg, replyMsg]);
        setInput('');
        setManualMood(null);
        setIsSleepy(false);

        const action = commandResult.action;
        if (action?.type === 'clear_chat') {
          setMessages([]);
        } else if (action?.type === 'stop_speaking') {
          handleStopSpeaking();
        } else if (action?.type === 'switch_tab') {
          setActiveTab(action.tab);
        } else if (action?.type === 'set_mood') {
          triggerTemporaryMood(action.mood, action.durationMs || 2200);
        } else if (action?.type === 'set_follow') {
          updatePrefs({ followEnabled: action.enabled });
        } else if (action?.type === 'set_locale') {
          setLocale(action.locale);
        } else if (action?.type === 'set_theme') {
          setTheme(action.theme);
        } else if (action?.type === 'close_panel') {
          setIsOpen(false);
        } else if (action?.type === 'navigate') {
          if (action.openDailyAutofill && pathname === '/daily-registrations') {
            window.dispatchEvent(new CustomEvent('fayda:open-daily-autofill'));
          } else {
            const target = action.openDailyAutofill ? `${action.href}?autofill=1` : action.href;
            router.push(target);
          }
          setIsOpen(false);
        } else if (action?.type === 'open_daily_autofill') {
          if (pathname === '/daily-registrations') {
            window.dispatchEvent(new CustomEvent('fayda:open-daily-autofill'));
          } else {
            router.push('/daily-registrations?autofill=1');
          }
          setIsOpen(false);
        } else if (action?.type === 'search') {
          const encoded = encodeURIComponent(action.query);
          const onSamePage =
            pathname === action.href ||
            (action.href === '/full-registration' && pathname === '/registrations');
          if (onSamePage) {
            window.dispatchEvent(
              new CustomEvent('fayda:apply-search', { detail: { query: action.query } })
            );
          } else {
            router.push(`${action.href}?search=${encoded}`);
          }
          showFloatingNotice(commandResult.reply, 3400);
          setIsOpen(false);
        } else if (action?.type === 'comm_call') {
          const qs = `call=${encodeURIComponent(action.target)}&callType=${action.callType}`;
          voiceModeRef.current = false;
          setIsVoiceMode(false);
          router.push(`/communication?${qs}`);
          showFloatingNotice(commandResult.reply, 3200);
          setIsOpen(false);
        } else if (action?.type === 'comm_chat') {
          const qs = `chat=${encodeURIComponent(action.target)}`;
          router.push(`/communication?${qs}`);
          showFloatingNotice(commandResult.reply, 3200);
          setIsOpen(false);
        }

        if (!isOpen) {
          showFloatingNotice(commandResult.reply, 3800);
        }

        const staysInPanel =
          action?.type !== 'close_panel' &&
          action?.type !== 'navigate' &&
          action?.type !== 'open_daily_autofill' &&
          action?.type !== 'comm_call' &&
          action?.type !== 'comm_chat';
        if (action?.type !== 'stop_speaking' && shouldSpeak) {
          speakMessage(commandResult.reply, replyId, {
            resumeVoice: resumeVoiceAfter && staysInPanel,
          });
        } else if (action?.type === 'stop_speaking') {
          voiceModeRef.current = false;
          setIsVoiceMode(false);
        } else if (!action) {
          triggerTemporaryMood('happy', 1500);
        }
        return;
      }

      const historyPayload = [...messages.filter((m) => !m.isError), userMsg]
        .slice(-12)
        .map((m) => ({ role: m.role, content: m.content }));

      setMessages((prev) => [...prev, userMsg]);
      setInput('');
      setIsSending(true);
      setManualMood(null);
      setIsSleepy(false);

      try {
        const idToken = await user.getIdToken();
        const res = await fetch('/api/ai-assistant', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            messages: historyPayload,
            locale,
            context: {
              route: pathname,
              role: profile?.role === 'admin' ? 'admin' : 'officer',
              userName: profile?.fullName || undefined,
              totalRegistrations: registrations ? stats.total : undefined,
              processed: registrations ? stats.processed : undefined,
              processing: registrations ? stats.processing : undefined,
              pendingReview: registrations ? stats.pendingReview : undefined,
              rejected: registrations ? stats.rejected : undefined,
              failed: registrations ? stats.failed : undefined,
              todayCount: registrations ? stats.todayCount : undefined,
            },
          }),
        });

        const payload = await res.json().catch(() => null);
        if (!res.ok || !payload?.reply) {
          throw new Error(payload?.error || t.aiAssistant.errorGeneric);
        }

        const replyId = `a-${Date.now()}`;
        const replyText = String(payload.reply);
        setMessages((prev) => [
          ...prev,
          {
            id: replyId,
            role: 'assistant',
            content: replyText,
          },
        ]);
        if (shouldSpeak) {
          speakMessage(replyText, replyId, { resumeVoice: resumeVoiceAfter });
        } else {
          triggerTemporaryMood('speaking', 2200);
        }
        if (!isOpen) {
          showFloatingNotice(replyText.length > 110 ? `${replyText.slice(0, 107)}...` : replyText, 4800);
        }
      } catch (err) {
        const errorText = err instanceof Error ? err.message : t.aiAssistant.errorGeneric;
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'assistant',
            content: errorText,
            isError: true,
            retryPrompt: text,
          },
        ]);
        if (!isOpen) {
          showFloatingNotice(errorText, 4200);
        }
        triggerTemporaryMood('alert', 3200);
      } finally {
        setIsSending(false);
      }
    },
    [
      isSending,
      user,
      messages,
      locale,
      pathname,
      profile,
      registrations,
      stats,
      t.aiAssistant.errorGeneric,
      triggerTemporaryMood,
      handleStopSpeaking,
      updatePrefs,
      setLocale,
      setTheme,
      router,
      voicePrefs.autoSpeak,
      speakMessage,
      isOpen,
      showFloatingNotice,
    ]
  );

  const toggleListening = useCallback(() => {
    setMicError(null);
    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
      setIsListening(false);
      setInterimTranscript('');
      return;
    }

    if (typeof window === 'undefined') return;
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
        onerror: ((e: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
        abort: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
        onerror: ((e: { error?: string }) => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
        abort: () => void;
      };
    };

    const RecognitionCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!RecognitionCtor) {
      setMicSupported(false);
      setMicError(t.aiAssistant.micUnsupported);
      return;
    }

    handleStopSpeaking();

    const startRecognition = (langOverride?: string) => {
      const recognition = new RecognitionCtor();
      const langMap: Record<typeof locale, string> = {
        en: 'en-US',
        am: 'am-ET',
        om: 'en-US', // Web Speech API widely rejects om-ET; default to en-US so listening works
        so: 'en-US', // Web Speech API widely rejects so-SO; default to en-US so listening works
      };
      const targetLang = langOverride || langMap[locale] || 'en-US';
      recognition.lang = targetLang;
      recognition.continuous = false;
      recognition.interimResults = true;

      let finalText = '';
      let lastTranscript = '';
      let retryingFallback = false;
      let hadError = false;

      recognition.onresult = (event) => {
        let interim = '';
        let finalChunk = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const res = event.results[i];
          const transcript = res[0]?.transcript || '';
          if (res.isFinal) finalChunk += transcript;
          else interim += transcript;
        }
        const combined = (finalChunk || interim).trim();
        if (finalChunk.trim()) finalText = finalChunk.trim();
        if (combined) lastTranscript = combined;
        setInterimTranscript(combined);
      };

      recognition.onerror = (event) => {
        const code = event.error || '';
        if (code === 'aborted') return;

        if (code === 'language-not-supported' && targetLang !== 'en-US') {
          retryingFallback = true;
          try {
            recognition.abort();
          } catch {
            // Ignore
          }
          startRecognition('en-US');
          return;
        }

        hadError = true;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          voiceModeRef.current = false;
          setIsVoiceMode(false);
          const msg =
            'Microphone access is blocked. Allow mic permission in your browser or open the app in a full tab.';
          setMicError(msg);
          showFloatingNotice(msg, 4500);
        } else if (code === 'no-speech') {
          if (voiceModeRef.current && mountedRef.current) {
            const msg = 'Still listening — go ahead and speak.';
            setMicError(msg);
            autoListenTimerRef.current = setTimeout(() => {
              if (voiceModeRef.current && mountedRef.current) {
                startListeningRef.current?.();
              }
            }, 450);
          } else {
            const msg = "I didn't hear anything — tap the mic and speak clearly.";
            setMicError(msg);
            showFloatingNotice(msg, 3600);
          }
        } else if (code === 'network') {
          voiceModeRef.current = false;
          setIsVoiceMode(false);
          const msg = 'Voice recognition needs internet access (try Chrome or Edge).';
          setMicError(msg);
          showFloatingNotice(msg, 4200);
        } else if (code === 'audio-capture') {
          voiceModeRef.current = false;
          setIsVoiceMode(false);
          const msg = 'No microphone detected. Check your device microphone and try again.';
          setMicError(msg);
          showFloatingNotice(msg, 4200);
        } else {
          setMicError(t.aiAssistant.micError);
          showFloatingNotice(t.aiAssistant.micError, 3600);
        }
        setIsListening(false);
        setInterimTranscript('');
      };

      recognition.onend = () => {
        if (retryingFallback) return;
        setIsListening(false);
        setInterimTranscript('');
        recognitionRef.current = null;
        const spoken = (finalText || lastTranscript).trim();
        if (spoken) {
          setInput('');
          setMicError(null);
          void sendMessage(spoken, { fromVoice: true });
        } else if (!hadError) {
          if (voiceModeRef.current && mountedRef.current) {
            autoListenTimerRef.current = setTimeout(() => {
              if (voiceModeRef.current && mountedRef.current) {
                startListeningRef.current?.();
              }
            }, 350);
          } else {
            const msg = "I didn't catch that — tap the mic and try speaking again.";
            setMicError(msg);
            showFloatingNotice(msg, 3400);
          }
        }
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      setInterimTranscript('');
      setIsSleepy(false);
      try {
        recognition.start();
      } catch {
        setIsListening(false);
        setMicError(t.aiAssistant.micError);
        showFloatingNotice(t.aiAssistant.micError, 3600);
      }
    };

    startRecognition();
  }, [
    isListening,
    locale,
    handleStopSpeaking,
    sendMessage,
    showFloatingNotice,
    t.aiAssistant.micUnsupported,
    t.aiAssistant.micError,
  ]);

  useEffect(() => {
    startListeningRef.current = () => {
      if (!isListening) {
        toggleListening();
      }
    };
  }, [isListening, toggleListening]);

  const toggleVoiceMode = useCallback(() => {
    if (isVoiceMode || voiceModeRef.current) {
      voiceModeRef.current = false;
      setIsVoiceMode(false);
      handleStopSpeaking();
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
      setIsListening(false);
      setInterimTranscript('');
      setMicError(null);
      return;
    }

    if (!micSupported) {
      setMicError(t.aiAssistant.micUnsupported);
      showFloatingNotice(t.aiAssistant.micUnsupported, 3800);
      return;
    }

    voiceModeRef.current = true;
    setIsVoiceMode(true);
    if (isOpen) {
      setActiveTab('chat');
    } else {
      showFloatingNotice('Hands-free on — try "search ...", "call ..." or "daily report".', 3600);
    }
    setMicError(null);
    updateVoicePrefs({ autoSpeak: true });
    if (!isListening) {
      toggleListening();
    }
  }, [
    isVoiceMode,
    micSupported,
    handleStopSpeaking,
    isListening,
    toggleListening,
    updateVoicePrefs,
    isOpen,
    showFloatingNotice,
    t.aiAssistant.micUnsupported,
  ]);

  const handleRetry = useCallback(
    (errorMsgId: string, prompt: string) => {
      setMessages((prev) => prev.filter((m) => m.id !== errorMsgId));
      void sendMessage(prompt);
    },
    [sendMessage]
  );

  const handleCopy = async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      triggerTemporaryMood('happy', 1400);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // Clipboard blocked
    }
  };

  const handleLauncherPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      baseOffsetX: prefs.offsetX,
      baseOffsetY: prefs.offsetY,
      moved: false,
    };
  };

  const handleLauncherPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const state = dragStateRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;
    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;
    if (!state.moved && Math.hypot(dx, dy) > 6) {
      state.moved = true;
      setIsDragging(true);
      setShowTipBubble(false);
      followGlideYRef.current = 0;
      setFollowGlideY(0);
    }
    if (state.moved) {
      const clamped = clampOffsets(state.baseOffsetX - dx, state.baseOffsetY - dy);
      dragLiveOffsetRef.current = clamped;
      if (launcherWrapRef.current) {
        launcherWrapRef.current.style.transform = `translate3d(${-clamped.offsetX}px, ${-clamped.offsetY}px, 0)`;
      }
    }
  };

  const handleLauncherPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const state = dragStateRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const wasDrag = state.moved;
    const finalOffset = dragLiveOffsetRef.current;
    state.active = false;
    state.moved = false;
    dragLiveOffsetRef.current = null;
    setIsDragging(false);

    if (wasDrag) {
      if (finalOffset) {
        updatePrefs(finalOffset);
      }
      triggerTemporaryMood('happy', 1000);
    } else {
      setShowTipBubble(false);
      setIsOpen(true);
      triggerTemporaryMood('wave', 1500);
    }
  };

  const handleSlipFileDropped = useCallback(
    async (file: File) => {
      if (!user || isProcessingSlip) return;
      if (!ACCEPTED_SLIP_IMAGE_TYPES.has((file.type || '').toLowerCase())) {
        showFloatingNotice('Drop a PNG, JPG, or WebP slip image.', 3500);
        toast({
          variant: 'destructive',
          title: 'Unsupported slip file',
          description: 'Please drop a PNG, JPG, or WebP image of the Fayda slip.',
        });
        return;
      }
      if (file.size > MAX_RAW_SLIP_BYTES) {
        showFloatingNotice('Slip image is too large (max 12 MB).', 3500);
        toast({
          variant: 'destructive',
          title: 'Image too large',
          description: 'Please choose a smaller Fayda slip image.',
        });
        return;
      }

      setIsProcessingSlip(true);
      setSlipStatusText('Reading slip...');
      setShowTipBubble(false);
      setIsSleepy(false);
      triggerTemporaryMood('thinking', 8000);

      try {
        const imageDataUrl = await prepareSlipImageForOcr(file);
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
        if (!res.ok || !payload?.data) {
          throw new Error(payload?.error || 'Could not extract details from that slip.');
        }

        const slip = payload.data as ExtractedFaydaSlip;
        setDroppedSlip(slip);
        setIsDroppedFormOpen(true);
        triggerTemporaryMood('happy', 2400);
        const who = slip.fullNameEnglish || slip.registrationNumber || 'new registration';
        showFloatingNotice(`Filled form for ${who}!`, 3200);
        toast({
          title: 'Slip scanned!',
          description: `Opened the registration form pre-filled for ${who}.`,
        });
        if (voiceModeRef.current || voicePrefs.autoSpeak) {
          speakMessage(`I scanned the slip and filled out the form for ${who}.`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not scan that slip image.';
        triggerTemporaryMood('alert', 2800);
        showFloatingNotice(msg, 4200);
        toast({
          variant: 'destructive',
          title: 'Slip scan failed',
          description: msg,
        });
      } finally {
        setIsProcessingSlip(false);
        setSlipStatusText(null);
      }
    },
    [user, isProcessingSlip, triggerTemporaryMood, showFloatingNotice, toast, voicePrefs.autoSpeak, speakMessage]
  );

  const handleLauncherDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    dragEnterDepthRef.current += 1;
    setIsSlipDragOver(true);
    setShowTipBubble(false);
  };

  const handleLauncherDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleLauncherDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragEnterDepthRef.current = Math.max(0, dragEnterDepthRef.current - 1);
    if (dragEnterDepthRef.current === 0) {
      setIsSlipDragOver(false);
    }
  };

  const handleLauncherDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragEnterDepthRef.current = 0;
    setIsSlipDragOver(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      void handleSlipFileDropped(file);
    }
  };

  if (isHiddenRoute || !user || !profile) {
    return null;
  }

  const lastMsg = messages[messages.length - 1];
  const activeMood: CompanionMood = isDragging
    ? 'drag'
    : isProcessingSlip
    ? 'thinking'
    : isSlipDragOver
    ? 'happy'
    : isSpeaking
    ? 'speaking'
    : isListening
    ? 'wave'
    : isSending
    ? 'thinking'
    : manualMood
    ? manualMood
    : isHovered && !isOpen
    ? 'wave'
    : !isOpen && lastMsg?.isError
    ? 'alert'
    : isSleepy
    ? 'sleepy'
    : 'idle';

  const quickPrompts = (() => {
    const base = [
      t.aiAssistant.promptSummarize,
      t.aiAssistant.promptVerifyRid,
      t.aiAssistant.promptResendFan,
      t.aiAssistant.promptDraftUpdate,
    ];
    if (pathname.startsWith('/status-check')) {
      return [base[1], base[0], base[2], base[3]];
    }
    if (pathname.startsWith('/resend')) {
      return [base[2], base[0], base[1], base[3]];
    }
    return base;
  })();

  const statusRows = [
    {
      key: 'pending',
      label: t.common.statusPendingReview,
      value: stats.pendingReview,
      barClass: 'bg-amber-500',
      textClass: 'text-amber-700 dark:text-amber-400',
      href: '/status-check',
    },
    {
      key: 'processing',
      label: t.common.statusProcessing,
      value: stats.processing,
      barClass: 'bg-sky-500',
      textClass: 'text-sky-700 dark:text-sky-400',
      href: '/status-check',
    },
    {
      key: 'processed',
      label: t.common.statusProcessed,
      value: stats.processed,
      barClass: 'bg-emerald-500',
      textClass: 'text-emerald-700 dark:text-emerald-400',
      href: '/printing',
    },
    {
      key: 'rejected',
      label: t.common.statusRejected,
      value: stats.rejected,
      barClass: 'bg-rose-500',
      textClass: 'text-rose-700 dark:text-rose-400',
      href: '/full-registration',
    },
    {
      key: 'failed',
      label: t.common.statusFailed,
      value: stats.failed,
      barClass: 'bg-slate-500',
      textClass: 'text-slate-700 dark:text-slate-300',
      href: '/full-registration',
    },
  ];

  const workspaceLinks = [
    { href: '/full-registration', label: t.aiAssistant.linkRegistry, icon: FileCheck },
    { href: '/status-check', label: t.aiAssistant.linkVerify, icon: Search },
    { href: '/resend', label: t.aiAssistant.linkResend, icon: SendHorizontal },
    { href: '/schools-students', label: t.aiAssistant.linkInstitutions, icon: Building2 },
    { href: '/printing', label: t.aiAssistant.linkPrinting, icon: Printer },
    { href: '/full-performance', label: t.aiAssistant.linkPerformance, icon: LineChart },
    { href: '/daily-registrations', label: t.aiAssistant.linkDaily, icon: CalendarPlus },
    ...(isAdmin
      ? [{ href: '/admin', label: t.aiAssistant.linkAdmin, icon: ShieldCheck }]
      : []),
  ];

  const moodButtons: Array<{ mood: CompanionMood; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { mood: 'wave', label: t.aiAssistant.moodWave, icon: Hand },
    { mood: 'happy', label: t.aiAssistant.moodHappy, icon: Smile },
    { mood: 'thinking', label: t.aiAssistant.moodThink, icon: Brain },
    { mood: 'sleepy', label: t.aiAssistant.moodSleep, icon: Moon },
  ];

  const isTipOnLeft =
    !prefsHydrated || typeof window === 'undefined' || prefs.offsetX < window.innerWidth / 2;

  return (
    <div className="no-print pointer-events-none">
      {!isOpen && (
        <div
          ref={launcherWrapRef}
          onDragEnter={handleLauncherDragEnter}
          onDragOver={handleLauncherDragOver}
          onDragLeave={handleLauncherDragLeave}
          onDrop={handleLauncherDrop}
          style={{
            transform: `translate3d(${-prefs.offsetX}px, ${-prefs.offsetY + followGlideY}px, 0)`,
            transition: isDragging
              ? 'none'
              : 'transform 380ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
          className="fixed bottom-[calc(7.5rem+env(safe-area-inset-bottom,0px))] lg:bottom-5 right-3.5 lg:right-5 z-40 flex items-end gap-2.5"
        >
          {(isSlipDragOver || isProcessingSlip || floatingNotice || isVoiceMode) && !isDragging && (
            <div
              className={cn(
                'pointer-events-none relative max-w-[235px] sm:max-w-[260px] rounded-2xl border bg-card/95 backdrop-blur-xl px-3.5 py-2 shadow-xl text-left animate-in fade-in slide-in-from-bottom-2 duration-200',
                isSlipDragOver || isProcessingSlip
                  ? 'border-accent/70'
                  : isVoiceMode && isListening
                  ? 'border-accent/60'
                  : 'border-border',
                !isTipOnLeft && 'order-2'
              )}
            >
              <p className="text-[11px] font-bold text-accent leading-tight flex items-center gap-1.5">
                {isProcessingSlip && <Loader2 className="h-3 w-3 animate-spin" />}
                {isSlipDragOver
                  ? 'Drop slip to fill form'
                  : isProcessingSlip
                  ? slipStatusText || 'Reading slip...'
                  : isListening
                  ? 'Listening...'
                  : isSpeaking
                  ? 'Speaking...'
                  : isVoiceMode
                  ? 'Hands-free active'
                  : t.aiAssistant.companionName}
              </p>
              <p className="text-[12px] text-foreground leading-snug mt-0.5">
                {isSlipDragOver
                  ? 'Release the Fayda slip image here'
                  : isProcessingSlip
                  ? 'Scanning details & opening registration form'
                  : isListening
                  ? interimTranscript || 'Say "search ...", "call ...", or "daily report"'
                  : floatingNotice || (isVoiceMode ? 'Tap mic button to pause hands-free' : '')}
              </p>
            </div>
          )}

          {showTipBubble &&
            !isDragging &&
            !isSlipDragOver &&
            !isProcessingSlip &&
            !floatingNotice &&
            !isVoiceMode && (
              <div
                className={cn(
                  'pointer-events-auto relative max-w-[235px] sm:max-w-[260px] rounded-2xl border border-border bg-card/95 backdrop-blur-xl px-3.5 py-2.5 shadow-xl text-left animate-in fade-in slide-in-from-bottom-2 duration-200',
                  !isTipOnLeft && 'order-2'
                )}
              >
                <button
                  type="button"
                  onClick={() => setShowTipBubble(false)}
                  aria-label={t.common.close}
                  className="absolute -top-2 -right-2 h-5 w-5 rounded-full border border-border bg-card text-muted-foreground hover:text-foreground flex items-center justify-center shadow-sm cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowTipBubble(false);
                    setIsOpen(true);
                    triggerTemporaryMood('wave', 1500);
                  }}
                  className="block w-full text-left cursor-pointer"
                >
                  <p className="text-[11px] font-bold text-accent leading-tight">
                    {t.aiAssistant.companionName}
                  </p>
                  <p className="text-[12px] text-foreground leading-snug mt-0.5">{currentTip}</p>
                </button>
              </div>
            )}

          <div className="pointer-events-auto relative flex flex-col items-center">
            {micSupported && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleVoiceMode();
                }}
                aria-label={isVoiceMode ? 'Stop hands-free voice' : 'Start hands-free voice'}
                title={isVoiceMode ? 'Stop hands-free voice' : 'Hands-free voice (no chat needed)'}
                className={cn(
                  'absolute -top-1.5 -left-1.5 z-10 h-7 w-7 rounded-full border flex items-center justify-center shadow-md transition-all cursor-pointer active:scale-95',
                  isVoiceMode
                    ? 'bg-accent text-accent-foreground border-accent scale-105'
                    : 'bg-card text-muted-foreground hover:text-foreground border-border hover:border-accent/60'
                )}
              >
                <AudioLines className={cn('h-3.5 w-3.5', isListening && 'animate-pulse')} />
              </button>
            )}

            {isSlipDragOver && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -inset-2 rounded-full border-2 border-dashed border-accent bg-accent/15 companion-drop-glow"
              />
            )}
            {isProcessingSlip && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -inset-1.5 rounded-full border-2 border-transparent border-t-sky-500 border-r-accent companion-slip-spin"
              />
            )}
            {isVoiceMode && isListening && !isSlipDragOver && !isProcessingSlip && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -inset-1 rounded-full border-2 border-accent/60 companion-voice-ring"
              />
            )}

            <button
              ref={launcherRef}
              type="button"
              onPointerDown={handleLauncherPointerDown}
              onPointerMove={handleLauncherPointerMove}
              onPointerUp={handleLauncherPointerUp}
              onPointerCancel={handleLauncherPointerUp}
              onPointerEnter={() => setIsHovered(true)}
              onPointerLeave={() => setIsHovered(false)}
              aria-label={t.aiAssistant.openBtn}
              title="Tap to chat · Drag to move · Drop a Fayda slip to auto-fill"
              className={cn(
                'group relative flex flex-col items-center justify-center touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background rounded-full',
                isDragging ? 'cursor-grabbing scale-105' : 'cursor-grab active:scale-95',
                isSlipDragOver
                  ? 'companion-slip-wobble'
                  : 'transition-transform duration-150'
              )}
            >
              <span
                className={cn(
                  'relative flex h-[62px] w-[62px] sm:h-[68px] sm:w-[68px] items-center justify-center rounded-full bg-card/90 dark:bg-card/85 backdrop-blur-md border shadow-[0_14px_32px_rgba(11,18,56,0.2)] dark:shadow-[0_16px_36px_rgba(0,0,0,0.55)] transition-colors',
                  isSlipDragOver || isProcessingSlip
                    ? 'border-accent ring-2 ring-accent/40'
                    : 'border-border/90 group-hover:border-accent/60'
                )}
              >
                <FaydaCompanionCharacter
                  mood={activeMood}
                  size="md"
                  lookX={lookTarget.x}
                  lookY={lookTarget.y}
                  className="-mt-1"
                />
              </span>
              <span className="hidden lg:inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-full bg-card/95 border border-border text-[10px] font-bold text-foreground shadow-sm opacity-90 group-hover:opacity-100 whitespace-nowrap">
                <Move className="h-2.5 w-2.5 text-accent" />
                {t.aiAssistant.companionName}
              </span>
            </button>
          </div>
        </div>
      )}

      {isOpen && (
        <section
          role="dialog"
          aria-modal="true"
          aria-label={t.aiAssistant.title}
          style={mobileViewportHeight ? { height: `${mobileViewportHeight}px` } : undefined}
          className="pointer-events-auto fixed inset-0 h-[100dvh] lg:inset-auto lg:bottom-5 lg:right-5 lg:w-[412px] lg:h-[min(640px,calc(100dvh-6.25rem))] z-[60] flex flex-col rounded-none lg:rounded-2xl border-0 lg:border border-border bg-card shadow-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-200"
        >
          <header className="flex items-center justify-between gap-2 px-4 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-2.5 lg:py-3 border-b border-border bg-muted/40 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                ref={headerCharRef}
                type="button"
                onClick={() =>
                  triggerTemporaryMood(manualMood === 'happy' ? 'wave' : 'happy', 1800)
                }
                aria-label={t.aiAssistant.tapToGreet}
                title={t.aiAssistant.tapToGreet}
                className="relative h-10 w-10 rounded-xl bg-background border border-border flex items-center justify-center shrink-0 hover:border-accent/50 transition-colors cursor-pointer"
              >
                <FaydaCompanionCharacter
                  mood={activeMood}
                  size="xs"
                  lookX={lookTarget.x}
                  lookY={lookTarget.y}
                />
              </button>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-foreground truncate leading-tight">
                  {t.aiAssistant.title}
                </h2>
                <p className="text-[11px] text-muted-foreground truncate leading-tight mt-0.5">
                  {t.aiAssistant.companionName}
                  <span aria-hidden="true"> · </span>
                  {t.aiAssistant.subtitle}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {micSupported && (
                <Button
                  type="button"
                  variant={isVoiceMode ? 'default' : 'ghost'}
                  size="icon"
                  onClick={toggleVoiceMode}
                  title={isVoiceMode ? 'Stop voice chat' : 'Start hands-free voice chat'}
                  aria-label={isVoiceMode ? 'Stop voice chat' : 'Start hands-free voice chat'}
                  className={cn(
                    'h-10 w-10 lg:h-8 lg:w-8 rounded-xl lg:rounded-lg',
                    isVoiceMode
                      ? 'bg-accent text-accent-foreground hover:bg-accent/90'
                      : 'text-muted-foreground hover:text-foreground hover:bg-background/80'
                  )}
                >
                  <AudioLines className={cn('h-4 w-4', isVoiceMode && 'animate-pulse')} />
                </Button>
              )}
              {isSpeaking ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleStopSpeaking}
                  title={t.aiAssistant.voiceStopBtn}
                  aria-label={t.aiAssistant.voiceStopBtn}
                  className="h-10 w-10 lg:h-8 lg:w-8 rounded-xl lg:rounded-lg text-accent hover:text-foreground hover:bg-background/80"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => updateVoicePrefs({ autoSpeak: !voicePrefs.autoSpeak })}
                  title={voicePrefs.autoSpeak ? t.aiAssistant.voiceAutoSpeakOn : t.aiAssistant.voiceAutoSpeakOff}
                  aria-label={voicePrefs.autoSpeak ? t.aiAssistant.voiceAutoSpeakOn : t.aiAssistant.voiceAutoSpeakOff}
                  className={cn(
                    'h-10 w-10 lg:h-8 lg:w-8 rounded-xl lg:rounded-lg hover:bg-background/80',
                    voicePrefs.autoSpeak ? 'text-accent' : 'text-muted-foreground'
                  )}
                >
                  {voicePrefs.autoSpeak ? (
                    <Volume2 className="h-4 w-4" />
                  ) : (
                    <VolumeX className="h-4 w-4" />
                  )}
                </Button>
              )}
              {activeTab === 'chat' && messages.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    handleStopSpeaking();
                    setMessages([]);
                    triggerTemporaryMood('wave', 1200);
                  }}
                  title={t.aiAssistant.clearBtn}
                  aria-label={t.aiAssistant.clearBtn}
                  className="h-10 w-10 lg:h-8 lg:w-8 rounded-xl lg:rounded-lg text-muted-foreground hover:text-foreground hover:bg-background/80"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setIsOpen(false)}
                aria-label={t.common.close}
                className="h-10 w-10 lg:h-8 lg:w-8 rounded-xl lg:rounded-lg text-muted-foreground hover:text-foreground hover:bg-background/80"
              >
                <X className="h-5 w-5 lg:h-4 lg:w-4" />
              </Button>
            </div>
          </header>

          <div className="px-3 py-2 border-b border-border bg-background/60 shrink-0">
            <div
              role="tablist"
              aria-label={t.aiAssistant.title}
              className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-muted/80 border border-border/70"
            >
              {(
                [
                  { id: 'chat', label: t.aiAssistant.tabChat, icon: MessageSquare },
                  { id: 'pulse', label: t.aiAssistant.tabPulse, icon: Activity },
                  { id: 'guide', label: t.aiAssistant.tabGuide, icon: Compass },
                ] as const
              ).map((tab) => {
                const selected = activeTab === tab.id;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => {
                      setActiveTab(tab.id);
                      if (tab.id === 'pulse') triggerTemporaryMood('thinking', 900);
                      else if (tab.id === 'guide') triggerTemporaryMood('happy', 1100);
                    }}
                    className={cn(
                      'inline-flex items-center justify-center gap-1.5 min-h-[38px] lg:min-h-[32px] px-2 rounded-lg text-[12px] lg:text-[11px] font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      selected
                        ? 'bg-card text-foreground shadow-sm border border-border/80'
                        : 'text-muted-foreground hover:text-foreground border border-transparent'
                    )}
                  >
                    <Icon className={cn('h-3.5 w-3.5 shrink-0', selected && 'text-accent')} />
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {activeTab === 'chat' && (
            <>
              <div
                ref={scrollContainerRef}
                role="tabpanel"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 py-3 space-y-3"
              >
                {messages.length === 0 ? (
                  <div className="space-y-4 py-1">
                    <div className="space-y-3">
                      <div className="flex items-center gap-3.5 rounded-2xl bg-muted/50 border border-border/80 p-3.5">
                        <button
                          type="button"
                          onClick={() =>
                            triggerTemporaryMood(manualMood === 'happy' ? 'wave' : 'happy', 1800)
                          }
                          aria-label={t.aiAssistant.tapToGreet}
                          className="shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-2xl"
                        >
                          <FaydaCompanionCharacter
                            mood={activeMood}
                            size="lg"
                            lookX={lookTarget.x}
                            lookY={lookTarget.y}
                          />
                        </button>
                        <div className="min-w-0 space-y-1">
                          <p className="text-sm font-bold text-foreground leading-tight">
                            {t.aiAssistant.welcomeTitle}
                          </p>
                          <p className="text-[12px] text-muted-foreground leading-relaxed">
                            {t.aiAssistant.welcomeDesc}
                          </p>
                          <p className="text-[11px] font-medium text-accent pt-0.5">
                            {t.aiAssistant.tapToGreet}
                          </p>
                        </div>
                      </div>

                      {micSupported && (
                        <button
                          type="button"
                          onClick={toggleVoiceMode}
                          className={cn(
                            'w-full flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer active:scale-[0.99] shadow-sm',
                            isVoiceMode
                              ? 'bg-accent text-accent-foreground hover:bg-accent/90'
                              : 'bg-primary text-primary-foreground hover:bg-primary/90'
                          )}
                        >
                          <AudioLines className={cn('h-4 w-4', isVoiceMode && 'animate-pulse')} />
                          <span>
                            {isVoiceMode ? 'Stop voice chat' : 'Talk to Faydi (listen & speak)'}
                          </span>
                        </button>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-muted-foreground px-1">
                        {t.aiAssistant.suggestionsLabel}
                      </p>
                      <div className="flex flex-col gap-1.5">
                        {quickPrompts.map((prompt) => (
                          <button
                            key={prompt}
                            type="button"
                            onClick={() => void sendMessage(prompt)}
                            className="w-full min-h-[44px] text-left text-[13px] lg:text-xs font-medium leading-snug text-foreground rounded-xl border border-border bg-background/90 hover:bg-muted/60 hover:border-accent/40 active:scale-[0.99] px-3.5 py-2.5 transition-all cursor-pointer"
                          >
                            {prompt}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={cn(
                        'flex flex-col gap-1',
                        msg.role === 'user' ? 'items-end' : 'items-start'
                      )}
                    >
                      <div
                        className={cn(
                          'max-w-[88%] rounded-2xl px-3.5 py-2.5 border',
                          msg.role === 'user'
                            ? 'bg-primary text-primary-foreground border-primary rounded-br-sm'
                            : msg.isError
                            ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30 rounded-bl-sm'
                            : 'bg-muted/60 text-foreground border-border/80 rounded-bl-sm'
                        )}
                      >
                        {msg.role === 'user' ? (
                          <p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words">
                            {msg.content}
                          </p>
                        ) : msg.isError ? (
                          <div className="flex items-start gap-2 text-xs font-medium leading-relaxed">
                            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                            <span className="min-w-0 break-words">{msg.content}</span>
                          </div>
                        ) : (
                          <FormattedAssistantText text={msg.content} />
                        )}
                      </div>

                      {msg.role === 'assistant' && msg.isError && msg.retryPrompt && (
                        <button
                          type="button"
                          disabled={isSending}
                          onClick={() => handleRetry(msg.id, msg.retryPrompt!)}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:underline cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>{t.sessionRecovery.retryBtn}</span>
                        </button>
                      )}

                      {msg.role === 'assistant' && !msg.isError && (
                        <div className="flex items-center gap-3 px-1">
                          <button
                            type="button"
                            onClick={() =>
                              speakingMsgId === msg.id
                                ? handleStopSpeaking()
                                : speakMessage(msg.content, msg.id)
                            }
                            className={cn(
                              'inline-flex items-center gap-1 py-0.5 text-[11px] font-semibold cursor-pointer transition-colors',
                              speakingMsgId === msg.id
                                ? 'text-accent'
                                : 'text-muted-foreground hover:text-foreground'
                            )}
                          >
                            {speakingMsgId === msg.id ? (
                              <>
                                <Square className="h-2.5 w-2.5 fill-current" />
                                <span>{t.aiAssistant.voiceStopBtn}</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="h-3 w-3" />
                                <span>{t.aiAssistant.voiceSpeakBtn}</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopy(msg.id, msg.content)}
                            className="inline-flex items-center gap-1 py-0.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-500" />
                                <span>{t.common.copied}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>{t.aiAssistant.copyBtn}</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}

                {isSending && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="inline-flex items-center gap-2 rounded-2xl border border-border/80 bg-muted/50 px-3 py-2 text-xs font-medium text-muted-foreground"
                  >
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-accent shrink-0" />
                    <span>{t.aiAssistant.thinking}</span>
                  </div>
                )}
              </div>

              {(isListening || micError) && (
                <div
                  className={cn(
                    'px-3.5 py-2 border-t text-[11px] font-semibold flex items-center justify-between gap-2 shrink-0',
                    micError
                      ? 'bg-rose-500/10 border-rose-500/20 text-rose-700 dark:text-rose-300'
                      : 'bg-accent/10 border-accent/25 text-foreground'
                  )}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {isListening && (
                      <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                    )}
                    <span className="truncate">
                      {micError
                        ? micError
                        : interimTranscript || t.aiAssistant.micListening}
                    </span>
                  </div>
                  {isListening && (
                    <button
                      type="button"
                      onClick={toggleListening}
                      className="text-[11px] font-bold text-accent shrink-0 cursor-pointer hover:underline"
                    >
                      {t.aiAssistant.voiceStopBtn}
                    </button>
                  )}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendMessage(input);
                }}
                className="px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] lg:pb-3 border-t border-border bg-background/95 flex items-end gap-1.5 shrink-0"
              >
                {micSupported && (
                  <Button
                    type="button"
                    size="icon"
                    variant={isListening ? 'default' : 'outline'}
                    onClick={toggleListening}
                    disabled={isSending}
                    aria-label={isListening ? t.aiAssistant.micStopLabel : t.aiAssistant.micStartLabel}
                    title={isListening ? t.aiAssistant.micStopLabel : t.aiAssistant.micStartLabel}
                    className={cn(
                      'h-11 w-11 lg:h-10 lg:w-10 rounded-xl shrink-0 transition-colors',
                      isListening
                        ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-600'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  </Button>
                )}
                <div className="flex-1 min-w-0 relative">
                  <textarea
                    ref={textareaRef}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void sendMessage(input);
                      }
                    }}
                    placeholder={isListening ? t.aiAssistant.micListening : t.aiAssistant.inputPlaceholder}
                    rows={1}
                    maxLength={2000}
                    disabled={isSending}
                    className="block w-full min-h-[44px] lg:min-h-[40px] max-h-[112px] overflow-y-auto resize-none rounded-xl border border-border bg-card px-3.5 py-2.5 text-[16px] lg:text-[13px] leading-5 text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  {input.length > 1600 && (
                    <span className="absolute -top-5 right-1 text-[10px] font-semibold tabular-nums text-muted-foreground">
                      {input.length}/2000
                    </span>
                  )}
                </div>
                <Button
                  type="submit"
                  size="icon"
                  disabled={isSending || !input.trim()}
                  aria-label={t.aiAssistant.sendBtn}
                  className="h-11 w-11 lg:h-10 lg:w-10 rounded-xl shrink-0 bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm"
                >
                  {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                </Button>
              </form>
            </>
          )}

          {activeTab === 'pulse' && (
            <div
              role="tabpanel"
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-5 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] lg:pb-4"
            >
              <div>
                <h3 className="text-sm font-bold text-foreground">{t.aiAssistant.pulseTitle}</h3>
                <p className="text-xs text-muted-foreground mt-0.5">{t.aiAssistant.pulseSubtitle}</p>
              </div>

              {isRegsLoading && !registrations ? (
                <div className="flex items-center gap-2 text-xs text-muted-foreground py-8 justify-center">
                  <Loader2 className="h-4 w-4 animate-spin text-accent" />
                  <span>{t.aiAssistant.pulseLoading}</span>
                </div>
              ) : !registrations || stats.total === 0 ? (
                <div className="rounded-2xl bg-muted/40 border border-border/80 p-5 text-center space-y-3">
                  <p className="text-xs text-muted-foreground">{t.aiAssistant.pulseEmpty}</p>
                  <Button asChild size="sm" variant="outline">
                    <Link href="/full-registration" onClick={() => setIsOpen(false)}>
                      {t.aiAssistant.linkRegistry}
                      <ArrowUpRight className="h-3.5 w-3.5 ml-1" />
                    </Link>
                  </Button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-3 divide-x divide-border py-2 border-y border-border">
                    <div className="pr-3">
                      <p className="text-[11px] text-muted-foreground">{t.common.total}</p>
                      <p className="text-xl font-extrabold tabular-nums text-foreground mt-0.5">
                        {formatNumber(stats.total)}
                      </p>
                    </div>
                    <div className="px-3">
                      <p className="text-[11px] text-muted-foreground">{t.aiAssistant.pulseToday}</p>
                      <p className="text-xl font-extrabold tabular-nums text-foreground mt-0.5">
                        {formatNumber(stats.todayCount)}
                      </p>
                    </div>
                    <div className="pl-3">
                      <p className="text-[11px] text-muted-foreground">{t.aiAssistant.pulseCompletion}</p>
                      <p className="text-xl font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                        {formatNumber(stats.completionPct)}%
                      </p>
                    </div>
                  </div>

                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted">
                    {statusRows.map((row) => {
                      if (row.value <= 0) return null;
                      const pct = (row.value / stats.total) * 100;
                      return (
                        <div
                          key={row.key}
                          style={{ width: `${pct}%` }}
                          className={cn('h-full transition-all duration-300', row.barClass)}
                          title={`${row.label}: ${row.value}`}
                        />
                      );
                    })}
                  </div>

                  <div className="divide-y divide-border/80">
                    {statusRows.map((row) => {
                      const pct = stats.total > 0 ? Math.round((row.value / stats.total) * 100) : 0;
                      return (
                        <div
                          key={row.key}
                          className="py-3 flex items-center justify-between gap-3"
                        >
                          <Link
                            href={row.href}
                            onClick={() => setIsOpen(false)}
                            className="min-w-0 flex-1 group"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className={cn('text-xs font-semibold truncate group-hover:underline', row.textClass)}>
                                {row.label}
                              </span>
                              <span className="text-xs font-bold tabular-nums text-foreground shrink-0">
                                {formatNumber(row.value)}
                                <span className="text-muted-foreground font-medium ml-1.5">
                                  ({formatNumber(pct)}%)
                                </span>
                              </span>
                            </div>
                          </Link>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              const prompt = t.aiAssistant.pulsePromptTemplate
                                .replace('{status}', row.label)
                                .replace('{count}', String(row.value));
                              void sendMessage(prompt);
                            }}
                            className="h-8 px-2.5 text-[11px] font-semibold shrink-0 whitespace-nowrap"
                          >
                            {t.aiAssistant.pulseAskAbout}
                          </Button>
                        </div>
                      );
                    })}
                  </div>

                  <Button
                    type="button"
                    onClick={() => void sendMessage(t.aiAssistant.promptSummarize)}
                    className="w-full h-auto min-h-[42px] py-2.5 px-4 whitespace-normal leading-snug text-center bg-primary hover:bg-primary/90 text-primary-foreground text-xs font-bold"
                  >
                    {t.aiAssistant.promptSummarize}
                  </Button>
                </>
              )}
            </div>
          )}

          {activeTab === 'guide' && (
            <div
              role="tabpanel"
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-5 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] lg:pb-4"
            >
              <div className="space-y-1.5 pb-4 border-b border-border">
                <p className="text-[11px] font-semibold text-accent">
                  {t.aiAssistant.guideCurrentPage}
                </p>
                <p className="text-[13px] text-foreground leading-relaxed">{currentTip}</p>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-bold text-foreground">{t.aiAssistant.guideTitle}</h3>
                <div className="grid grid-cols-2 gap-2">
                  {workspaceLinks.map((item) => {
                    const Icon = item.icon;
                    const active = pathname === item.href;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setIsOpen(false)}
                        className={cn(
                          'flex items-center gap-2 min-h-[42px] px-3 py-2 rounded-xl border text-xs font-semibold transition-colors',
                          active
                            ? 'border-accent/50 bg-accent/10 text-foreground'
                            : 'border-border bg-background/80 text-foreground hover:border-accent/40 hover:bg-muted/60'
                        )}
                      >
                        <Icon className={cn('h-3.5 w-3.5 shrink-0', active ? 'text-accent' : 'text-muted-foreground')} />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3 pt-4 border-t border-border">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Volume2 className="h-3.5 w-3.5 text-accent" />
                    {t.aiAssistant.voicePackTitle}
                  </h3>
                  <span
                    className={cn(
                      'text-[10px] font-bold px-2 py-0.5 rounded-md',
                      kokoroStatus === 'ready'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : kokoroStatus === 'downloading'
                        ? 'bg-accent/15 text-accent'
                        : 'bg-muted text-muted-foreground'
                    )}
                  >
                    {kokoroStatus === 'ready'
                      ? t.aiAssistant.voiceStatusReady
                      : kokoroStatus === 'downloading'
                      ? `${kokoroProgress}%`
                      : t.aiAssistant.voiceStatusBrowser}
                  </span>
                </div>

                <p className="text-[11px] text-muted-foreground leading-snug">
                  {t.aiAssistant.voicePackDesc}
                </p>

                <div className="flex items-center justify-between gap-3 py-0.5">
                  <span className="text-xs font-semibold text-foreground">
                    {t.aiAssistant.voiceAutoSpeakLabel}
                  </span>
                  <Switch
                    checked={voicePrefs.autoSpeak}
                    onCheckedChange={(checked) => {
                      updateVoicePrefs({ autoSpeak: checked });
                      if (!checked) handleStopSpeaking();
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-semibold text-muted-foreground block">
                      {t.aiAssistant.voiceSelectLabel}
                    </label>
                    <span className="text-[10px] font-medium text-muted-foreground">
                      {KOKORO_VOICES.length} voices
                    </span>
                  </div>
                  <select
                    value={voicePrefs.voiceId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      updateVoicePrefs({ voiceId: nextId });
                      if (kokoroStatus === 'ready') {
                        preloadKokoroVoice(nextId);
                      }
                    }}
                    className="w-full h-9 rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <optgroup label="US English · Female">
                      {KOKORO_VOICES.filter((v) => v.accent === 'US' && v.gender === 'female').map(
                        (v) => (
                          <option key={v.id} value={v.id}>
                            {v.label} (US · Female)
                          </option>
                        )
                      )}
                    </optgroup>
                    <optgroup label="US English · Male">
                      {KOKORO_VOICES.filter((v) => v.accent === 'US' && v.gender === 'male').map(
                        (v) => (
                          <option key={v.id} value={v.id}>
                            {v.label} (US · Male)
                          </option>
                        )
                      )}
                    </optgroup>
                    <optgroup label="UK English · Female">
                      {KOKORO_VOICES.filter((v) => v.accent === 'UK' && v.gender === 'female').map(
                        (v) => (
                          <option key={v.id} value={v.id}>
                            {v.label} (UK · Female)
                          </option>
                        )
                      )}
                    </optgroup>
                    <optgroup label="UK English · Male">
                      {KOKORO_VOICES.filter((v) => v.accent === 'UK' && v.gender === 'male').map(
                        (v) => (
                          <option key={v.id} value={v.id}>
                            {v.label} (UK · Male)
                          </option>
                        )
                      )}
                    </optgroup>
                  </select>
                  {lastEngineUsed && (
                    <p className="text-[10px] text-muted-foreground">
                      Last reply engine:{' '}
                      <span className="font-semibold text-foreground">
                        {lastEngineUsed === 'kokoro'
                          ? 'Kokoro neural (streamed)'
                          : 'Browser voice fallback'}
                      </span>
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-muted-foreground">Speed</span>
                  <div className="flex items-center gap-1">
                    {KOKORO_SPEED_OPTIONS.map((opt) => {
                      const active = Math.abs((voicePrefs.speed || 1.05) - opt.value) < 0.02;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => updateVoicePrefs({ speed: opt.value })}
                          className={cn(
                            'h-7 px-2 rounded-lg border text-[11px] font-semibold tabular-nums transition-colors cursor-pointer',
                            active
                              ? 'border-accent bg-accent/15 text-foreground'
                              : 'border-border bg-background text-muted-foreground hover:text-foreground'
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {kokoroStatus === 'downloading' && (
                  <div className="space-y-1">
                    <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full bg-accent transition-all duration-300"
                        style={{ width: `${kokoroProgress}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-muted-foreground truncate tabular-nums">
                      {kokoroFileLabel || t.aiAssistant.voiceDownloading}
                    </p>
                  </div>
                )}

                {kokoroError && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400">{kokoroError}</p>
                )}

                <div className="flex flex-wrap gap-2">
                  {kokoroStatus === 'downloading' ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleCancelKokoro}
                      className="flex-1 h-9 rounded-xl text-xs font-semibold border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                    >
                      <X className="h-3.5 w-3.5 mr-1.5" />
                      {t.common.cancel}
                    </Button>
                  ) : kokoroStatus !== 'ready' ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleDownloadKokoro()}
                      className="flex-1 h-9 rounded-xl text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground"
                    >
                      <Download className="h-3.5 w-3.5 mr-1.5" />
                      {t.aiAssistant.voiceDownloadBtn}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleClearKokoro()}
                      className="flex-1 h-9 rounded-xl text-xs font-semibold"
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                      {t.aiAssistant.voiceClearBtn}
                    </Button>
                  )}

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      isSpeaking
                        ? handleStopSpeaking()
                        : speakMessage(t.aiAssistant.voiceTestSample)
                    }
                    className="h-9 px-3 rounded-xl text-xs font-semibold"
                  >
                    {isSpeaking ? (
                      <>
                        <Square className="h-3 w-3 mr-1.5 fill-current" />
                        {t.aiAssistant.voiceStopBtn}
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5 mr-1.5" />
                        {t.aiAssistant.voiceTestBtn}
                      </>
                    )}
                  </Button>
                </div>
              </div>

              <div className="space-y-2 pt-4 border-t border-border">
                <h3 className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-accent" />
                  {t.aiAssistant.commandsTitle}
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Auto-fill daily report',
                    'Status summary',
                    'Open verification',
                    'Open printing',
                    'Dark mode',
                    'Light mode',
                  ].map((cmd) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => void sendMessage(cmd)}
                      className="px-2.5 py-1.5 rounded-lg border border-border bg-background/80 hover:border-accent/50 hover:bg-muted/60 text-[11px] font-semibold text-foreground transition-colors cursor-pointer"
                    >
                      {cmd}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3 pt-4 border-t border-border">
                <h3 className="text-xs font-bold text-foreground">
                  {t.aiAssistant.guideControlsTitle}
                </h3>

                <div className="flex items-center justify-between gap-3 py-1">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-foreground">
                      {t.aiAssistant.followToggleLabel}
                    </p>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      {t.aiAssistant.followToggleDesc}
                    </p>
                  </div>
                  <Switch
                    checked={prefs.followEnabled}
                    onCheckedChange={(checked) => updatePrefs({ followEnabled: checked })}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 py-1">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-foreground">
                      {t.aiAssistant.tipsToggleLabel}
                    </p>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      {t.aiAssistant.tipsToggleDesc}
                    </p>
                  </div>
                  <Switch
                    checked={prefs.tipsEnabled}
                    onCheckedChange={(checked) => updatePrefs({ tipsEnabled: checked })}
                  />
                </div>

                <div className="space-y-1.5 pt-1">
                  <p className="text-[11px] font-semibold text-muted-foreground">
                    {t.aiAssistant.moodTestLabel}
                  </p>
                  <div className="grid grid-cols-4 gap-1.5">
                    {moodButtons.map((btn) => {
                      const Icon = btn.icon;
                      const isCurrent = activeMood === btn.mood;
                      return (
                        <button
                          key={btn.mood}
                          type="button"
                          onClick={() => triggerTemporaryMood(btn.mood, btn.mood === 'sleepy' ? 4000 : 2200)}
                          className={cn(
                            'flex flex-col items-center justify-center gap-1 min-h-[48px] rounded-xl border text-[11px] font-semibold transition-all cursor-pointer active:scale-95',
                            isCurrent
                              ? 'border-accent/60 bg-accent/10 text-foreground'
                              : 'border-border bg-background/80 text-muted-foreground hover:text-foreground hover:border-border'
                          )}
                        >
                          <Icon className={cn('h-3.5 w-3.5', isCurrent && 'text-accent')} />
                          <span className="truncate max-w-full px-1">{btn.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {(prefs.offsetX !== 0 || prefs.offsetY !== 0) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      updatePrefs({ offsetX: 0, offsetY: 0 });
                      triggerTemporaryMood('happy', 1200);
                    }}
                    className="w-full h-9 text-xs font-semibold"
                  >
                    <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                    {t.aiAssistant.resetPosBtn}
                  </Button>
                )}
              </div>
            </div>
          )}
        </section>
      )}
      <RegistrationFormModal
        mode="add"
        hideTrigger
        externalOpen={isDroppedFormOpen}
        onExternalOpenChange={(nextOpen) => {
          setIsDroppedFormOpen(nextOpen);
          if (!nextOpen) setDroppedSlip(null);
        }}
        initialSlip={droppedSlip}
      />
    </div>
  );
}
