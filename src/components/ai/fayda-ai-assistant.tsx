'use client';

import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Sparkles,
  X,
  Send,
  Loader2,
  Copy,
  Check,
  Trash2,
  AlertCircle,
  ArrowUpRight,
  RotateCcw,
} from 'lucide-react';
import { collection, doc, limit, query, where } from 'firebase/firestore';
import { Button } from '@/components/ui/button';
import { useUser, useFirestore, useDoc, useCollection, useMemoFirebase } from '@/firebase';
import { Registration, UserProfile } from '@/lib/types';
import { useTranslation } from '@/i18n/language-provider';
import { cn, safeParseDate } from '@/lib/utils';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  isError?: boolean;
  retryPrompt?: string;
}

/**
 * Safely renders inline **bold** and `code` tokens as React elements.
 * Never injects raw HTML.
 */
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

/**
 * Safely renders assistant replies with headings, rules, paragraphs,
 * bullets, and numbered lists purely via React nodes.
 */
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
              <span className="mt-2 h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
              <span className="min-w-0 flex-1">{renderInlineTokens(clean, `li-${idx}`)}</span>
            </div>
          );
        }
        const numbered = line.match(/^(\d+)\.\s+(.*)$/);
        if (numbered) {
          return (
            <div key={`ol-${idx}`} className="flex items-start gap-2 pl-0.5">
              <span className="font-bold text-primary shrink-0 tabular-nums text-[12px] leading-relaxed">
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
  const { user } = useUser();
  const db = useFirestore();
  const { t, locale, formatNumber } = useTranslation();

  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [mobileViewportHeight, setMobileViewportHeight] = useState<number | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Hide on public landing/login and on /communication where the team chat composer occupies bottom-right
  const isHiddenRoute =
    pathname === '/' || pathname === '/login' || pathname.startsWith('/communication');

  const userProfileRef = useMemoFirebase(() => {
    if (!db || !user?.uid || isHiddenRoute) return null;
    return doc(db, 'users', user.uid);
  }, [db, user?.uid, isHiddenRoute]);
  const { data: profile } = useDoc<UserProfile>(userProfileRef);

  const isAdmin = profile?.role === 'admin';

  // Only query registration counts while the assistant drawer is open
  const registrationsQuery = useMemoFirebase(() => {
    if (!db || !user || !isOpen || !profile || isHiddenRoute) return null;
    if (isAdmin) {
      return query(collection(db, 'registrations'), limit(5000));
    }
    return query(
      collection(db, 'registrations'),
      where('assignedReviewerId', '==', user.uid),
      limit(5000)
    );
  }, [db, user, isOpen, profile, isAdmin, isHiddenRoute]);

  const { data: registrations } = useCollection<Registration>(registrationsQuery);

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

    return {
      total: regs.length,
      processed,
      processing,
      pendingReview,
      rejected,
      failed,
      todayCount,
    };
  }, [registrations]);

  // Keep textarea auto-sized smoothly between 40px and 112px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 40), 112)}px`;
  }, [input, isOpen]);

  // Scroll only the internal chat body (never jumps the underlying page)
  useEffect(() => {
    if (!isOpen) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages, isSending, isOpen]);

  // Close on Escape; lock background scroll & track virtual keyboard height on mobile/tablet
  useEffect(() => {
    if (!isOpen) {
      setMobileViewportHeight(null);
      return;
    }

    const isDesktop =
      typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches;

    const timer = isDesktop ? setTimeout(() => textareaRef.current?.focus(), 140) : null;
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
  }, [isOpen]);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || isSending || !user) return;

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: text,
      };

      const historyPayload = [...messages.filter((m) => !m.isError), userMsg]
        .slice(-12)
        .map((m) => ({ role: m.role, content: m.content }));

      setMessages((prev) => [...prev, userMsg]);
      setInput('');
      setIsSending(true);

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

        const assistantMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: String(payload.reply),
        };
        setMessages((prev) => [...prev, assistantMsg]);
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
      } finally {
        setIsSending(false);
      }
    },
    [isSending, user, messages, locale, pathname, profile, registrations, stats, t.aiAssistant.errorGeneric]
  );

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
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1600);
    } catch {
      // Clipboard blocked
    }
  };

  if (isHiddenRoute || !user || !profile) {
    return null;
  }

  const quickPrompts = [
    t.aiAssistant.promptSummarize,
    t.aiAssistant.promptVerifyRid,
    t.aiAssistant.promptResendFan,
    t.aiAssistant.promptDraftUpdate,
  ];

  const metricItems = [
    {
      key: 'total',
      label: t.common.total,
      value: stats.total,
      colorClass: 'text-muted-foreground',
    },
    {
      key: 'pending',
      label: t.common.statusPendingReview,
      value: stats.pendingReview,
      colorClass: 'text-amber-600 dark:text-amber-400',
    },
    {
      key: 'processing',
      label: t.common.statusProcessing,
      value: stats.processing,
      colorClass: 'text-sky-600 dark:text-sky-400',
    },
    {
      key: 'processed',
      label: t.common.statusProcessed,
      value: stats.processed,
      colorClass: 'text-emerald-600 dark:text-emerald-400',
    },
  ];

  return (
    <div className="no-print pointer-events-none">
      {/* Floating Launcher Button — clears all mobile/tablet bottom docks including clay-dock */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label={t.aiAssistant.openBtn}
          className="pointer-events-auto fixed bottom-[calc(7.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-6 right-4 lg:right-6 z-40 inline-flex items-center justify-center gap-2 rounded-2xl bg-primary w-12 h-12 sm:w-auto sm:px-4 text-primary-foreground shadow-lg shadow-primary/30 hover:bg-primary/90 active:scale-95 transition-all cursor-pointer border border-white/15"
        >
          <Sparkles className="h-5 w-5 sm:h-4 sm:w-4 shrink-0" />
          <span className="hidden sm:inline text-xs font-bold tracking-tight whitespace-nowrap">
            {t.aiAssistant.openBtn}
          </span>
        </button>
      )}

      {/* Assistant Panel — full-viewport native sheet on mobile/tablet, docked card on desktop */}
      {isOpen && (
        <section
          role="dialog"
          aria-modal="true"
          aria-label={t.aiAssistant.title}
          style={mobileViewportHeight ? { height: `${mobileViewportHeight}px` } : undefined}
          className="pointer-events-auto fixed inset-0 h-[100dvh] lg:inset-auto lg:bottom-6 lg:right-6 lg:w-[400px] lg:h-[min(600px,calc(100dvh-7.5rem))] z-[60] flex flex-col rounded-none lg:rounded-2xl border-0 lg:border border-border/90 bg-card lg:bg-card/95 lg:backdrop-blur-xl shadow-2xl lg:ring-1 lg:ring-black/5 dark:lg:ring-white/10 overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-200"
        >
          {/* Header */}
          <header className="flex items-center justify-between gap-2 px-4 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-3 lg:py-3 border-b border-border bg-muted/50 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shrink-0 shadow-sm">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-foreground truncate leading-tight">
                  {t.aiAssistant.title}
                </h2>
                <p className="text-[11px] text-muted-foreground truncate leading-tight mt-0.5">
                  {t.aiAssistant.subtitle}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {messages.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setMessages([])}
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

          {/* Compact Live Workspace Counts Strip */}
          {registrations && (
            <div className="grid grid-cols-4 divide-x divide-border/70 py-2 border-b border-border bg-background/70 text-center shrink-0">
              {metricItems.map((metric) => (
                <div key={metric.key} className="min-w-0 px-1.5" title={metric.label}>
                  <p className={cn('text-[10px] font-semibold truncate leading-tight', metric.colorClass)}>
                    {metric.label}
                  </p>
                  <p className="text-xs font-extrabold tabular-nums text-foreground mt-0.5">
                    {formatNumber(metric.value)}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Messages Body */}
          <div
            ref={scrollContainerRef}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 py-3 space-y-3"
          >
            {messages.length === 0 ? (
              <div className="space-y-4 py-1">
                <div className="rounded-2xl bg-muted/50 border border-border/80 p-3.5 space-y-1">
                  <p className="text-xs font-bold text-foreground">{t.aiAssistant.welcomeTitle}</p>
                  <p className="text-[12px] text-muted-foreground leading-relaxed">
                    {t.aiAssistant.welcomeDesc}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1">
                    {t.aiAssistant.suggestionsLabel}
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {quickPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void sendMessage(prompt)}
                        className="w-full min-h-[44px] text-left text-[13px] lg:text-xs font-medium leading-snug text-foreground rounded-xl border border-border bg-background/90 hover:bg-primary/5 hover:border-primary/40 active:scale-[0.99] px-3.5 py-2.5 transition-all cursor-pointer"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5 pt-0.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-1">
                    {t.aiAssistant.quickLinksLabel}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <Link
                      href="/full-registration"
                      onClick={() => setIsOpen(false)}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-background/90 px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:border-primary/40 hover:text-primary transition-colors"
                    >
                      {t.aiAssistant.linkRegistry}
                      <ArrowUpRight className="h-3 w-3 shrink-0" />
                    </Link>
                    <Link
                      href="/status-check"
                      onClick={() => setIsOpen(false)}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-background/90 px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:border-primary/40 hover:text-primary transition-colors"
                    >
                      {t.aiAssistant.linkVerify}
                      <ArrowUpRight className="h-3 w-3 shrink-0" />
                    </Link>
                    <Link
                      href="/resend"
                      onClick={() => setIsOpen(false)}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-background/90 px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:border-primary/40 hover:text-primary transition-colors"
                    >
                      {t.aiAssistant.linkResend}
                      <ArrowUpRight className="h-3 w-3 shrink-0" />
                    </Link>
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
                        : 'bg-muted/70 text-foreground border-border/80 rounded-bl-sm'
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
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300 hover:underline cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>{t.sessionRecovery.retryBtn}</span>
                    </button>
                  )}

                  {msg.role === 'assistant' && !msg.isError && (
                    <button
                      type="button"
                      onClick={() => void handleCopy(msg.id, msg.content)}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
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
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />
                <span>{t.aiAssistant.thinking}</span>
              </div>
            )}
          </div>

          {/* Input Composer — safe-area padded and 16px on mobile to prevent iOS auto-zoom */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
            className="px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] lg:pb-3 border-t border-border bg-background/95 flex items-end gap-2 shrink-0"
          >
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
                placeholder={t.aiAssistant.inputPlaceholder}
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
        </section>
      )}
    </div>
  );
}
