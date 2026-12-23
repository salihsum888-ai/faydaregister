import type { CompanionMood } from '@/components/ai/fayda-companion-character';
import type { Locale } from '@/i18n/config';

export interface CommandStatsSnapshot {
  total: number;
  processed: number;
  processing: number;
  pendingReview: number;
  rejected: number;
  failed: number;
  todayCount: number;
}

export type FaydiCommandAction =
  | { type: 'navigate'; href: string; openDailyAutofill?: boolean }
  | { type: 'open_daily_autofill' }
  | { type: 'search'; href: '/full-registration' | '/resend'; query: string }
  | { type: 'comm_call'; target: string; callType: 'voice' | 'video' }
  | { type: 'comm_chat'; target: string }
  | { type: 'switch_tab'; tab: 'chat' | 'pulse' | 'guide' }
  | { type: 'set_mood'; mood: CompanionMood; durationMs?: number }
  | { type: 'set_follow'; enabled: boolean }
  | { type: 'set_locale'; locale: Locale }
  | { type: 'set_theme'; theme: 'light' | 'dark' }
  | { type: 'clear_chat' }
  | { type: 'stop_speaking' }
  | { type: 'close_panel' };

export type FaydiCommandResult =
  | { matched: false }
  | { matched: true; reply: string; action?: FaydiCommandAction };

const NAV_RULES: Array<{ patterns: RegExp; href: string; label: string; adminOnly?: boolean }> = [
  {
    patterns: /\b(daily report|daily registration|daily registrations|daily log)\b/i,
    href: '/daily-registrations',
    label: 'Daily Reports',
  },
  {
    patterns: /\b(status check|verification terminal|verify queue|verify records?)\b/i,
    href: '/status-check',
    label: 'Verification Terminal',
  },
  {
    patterns: /\b(resend fan|resend|fayda fan)\b/i,
    href: '/resend',
    label: 'Resend FAN',
  },
  {
    patterns: /\b(print queue|printing|print cards?)\b/i,
    href: '/printing',
    label: 'Printing Queue',
  },
  {
    patterns: /\b(schools?|institutions?|students?)\b/i,
    href: '/schools-students',
    label: 'Institutions & Schools',
  },
  {
    patterns: /\b(full registration|new registration|add registration|registrations?|records?)\b/i,
    href: '/full-registration',
    label: 'Registration Records',
  },
  {
    patterns: /\b(performance|analytics|charts?|trends?)\b/i,
    href: '/full-performance',
    label: 'Performance',
  },
  {
    patterns: /\b(team chat|communication|messages?|calls?)\b/i,
    href: '/communication',
    label: 'Team Chat',
  },
  {
    patterns: /\b(meetings?|briefings?|exams?)\b/i,
    href: '/meetings',
    label: 'Meetings & Exams',
  },
  {
    patterns: /\b(officers?|staff)\b/i,
    href: '/admin/officers',
    label: 'Officers Management',
    adminOnly: true,
  },
  {
    patterns: /\b(audit ledger|audit log)\b/i,
    href: '/admin/audit-ledger',
    label: 'Audit Ledger',
    adminOnly: true,
  },
  {
    patterns: /\b(admin settings?|system settings?)\b/i,
    href: '/admin/settings',
    label: 'Admin Settings',
    adminOnly: true,
  },
  {
    patterns: /\b(admin console|admin dashboard|admin)\b/i,
    href: '/admin',
    label: 'Admin Console',
    adminOnly: true,
  },
  {
    patterns: /\b(reports?|export)\b/i,
    href: '/reports',
    label: 'Reports',
  },
  {
    patterns: /\b(support|help desk|ticket)\b/i,
    href: '/support',
    label: 'Support',
  },
  {
    patterns: /\b(profile|my account)\b/i,
    href: '/profile',
    label: 'Profile',
  },
  {
    patterns: /\b(dashboard|home|overview)\b/i,
    href: '/dashboard',
    label: 'Dashboard',
  },
];

/**
 * Matches direct natural-language voice or text commands so Faydi can perform real app tasks instantly.
 * Returns { matched: false } for general questions so they flow into Groq AI chat.
 */
export function matchFaydiCommand(
  rawText: string,
  stats: CommandStatsSnapshot,
  isAdmin: boolean
): FaydiCommandResult {
  const text = rawText.trim().replace(/[.!?]+$/g, '');
  if (!text) return { matched: false };

  // Stop talking
  if (/^(stop talking|stop speaking|be quiet|silence|mute|shh|quiet)\b/i.test(text)) {
    return {
      matched: true,
      reply: 'Okay, I stopped speaking.',
      action: { type: 'stop_speaking' },
    };
  }

  // Friendly greetings & quick conversational checks (work instantly even without Groq AI key)
  if (/^(hi|hello|hey|selam|salam|yo|good morning|good afternoon|good evening|hi there|hello there)$/i.test(text)) {
    const summaryHint =
      stats.total > 0
        ? ` You have ${stats.total} registrations (${stats.pendingReview} pending review, ${stats.todayCount} today).`
        : '';
    return {
      matched: true,
      reply: `Hello! I'm Faydi and I'm listening.${summaryHint} Ask me for a status summary, say "auto-fill daily report", or tell me which page to open.`,
      action: { type: 'set_mood', mood: 'wave', durationMs: 2200 },
    };
  }

  if (/^(how are you|how r u|are you there|can you hear me|you listening|are you listening|testing|test)$/i.test(text)) {
    return {
      matched: true,
      reply: 'Yes, I can hear you loud and clear! Tell me a task like "status summary", "open verification", "dark mode", or "auto-fill daily report".',
      action: { type: 'set_mood', mood: 'happy', durationMs: 2000 },
    };
  }

  if (/^(who are you|what is your name|what(?:'s| is) your name)$/i.test(text)) {
    return {
      matched: true,
      reply: "I'm Faydi, your FaydaTrack assistant. I can navigate pages, check live stats, auto-fill daily reports, switch theme or language, and read replies aloud.",
      action: { type: 'set_mood', mood: 'happy', durationMs: 2000 },
    };
  }

  if (/^(help|what can you do|commands|voice commands|show commands)$/i.test(text)) {
    return {
      matched: true,
      reply:
        'Try saying: "search <name>", "search resend <id>", "call <colleague>", "video call <colleague>", "message <colleague>", "status summary", "auto-fill daily report", "open verification", "dark mode", or "clear chat".',
      action: { type: 'set_mood', mood: 'wave', durationMs: 2000 },
    };
  }

  if (/^(thanks|thank you|thank you very much|thx|great|awesome|nice|cool|ok|okay)$/i.test(text)) {
    return {
      matched: true,
      reply: "You're welcome! Let me know if you need anything else.",
      action: { type: 'set_mood', mood: 'happy', durationMs: 1800 },
    };
  }

  // Daily report autofill / missing days command
  if (
    /\b(auto ?fill|missing day|missing dates?|sync daily|check missing)\b/i.test(text) &&
    /\b(daily|report|reports|date|dates|day|days|missing|records?)\b/i.test(text)
  ) {
    return {
      matched: true,
      reply: 'Opening Daily Reports and checking all registrations for missing dates by phone number.',
      action: { type: 'navigate', href: '/daily-registrations', openDailyAutofill: true },
    };
  }

  // Clear chat
  if (/^(clear chat|clear conversation|reset chat|new chat)$/i.test(text)) {
    return {
      matched: true,
      reply: 'Chat cleared. What can I help you do next?',
      action: { type: 'clear_chat' },
    };
  }

  // Close assistant
  if (/^(close|hide assistant|bye faydi|goodbye)$/i.test(text)) {
    return {
      matched: true,
      reply: 'See you around! Tap me anytime.',
      action: { type: 'close_panel' },
    };
  }

  // Theme switch
  if (/\b(dark mode|turn on dark|enable dark|switch to dark)\b/i.test(text)) {
    return {
      matched: true,
      reply: 'Switched to dark mode.',
      action: { type: 'set_theme', theme: 'dark' },
    };
  }
  if (/\b(light mode|turn on light|enable light|switch to light)\b/i.test(text)) {
    return {
      matched: true,
      reply: 'Switched to light mode.',
      action: { type: 'set_theme', theme: 'light' },
    };
  }

  // Language switching
  if (/\b(switch|change|set)\b.*\bamharic\b|^amharic$/i.test(text)) {
    return {
      matched: true,
      reply: 'Switched app language to Amharic.',
      action: { type: 'set_locale', locale: 'am' },
    };
  }
  if (/\b(switch|change|set)\b.*\benglish\b|^english$/i.test(text)) {
    return {
      matched: true,
      reply: 'Switched app language to English.',
      action: { type: 'set_locale', locale: 'en' },
    };
  }
  if (/\b(switch|change|set)\b.*\boromo\b|^oromo$/i.test(text)) {
    return {
      matched: true,
      reply: 'Switched app language to Afaan Oromo.',
      action: { type: 'set_locale', locale: 'om' },
    };
  }
  if (/\b(switch|change|set)\b.*\bsomali\b|^somali$/i.test(text)) {
    return {
      matched: true,
      reply: 'Switched app language to Somali.',
      action: { type: 'set_locale', locale: 'so' },
    };
  }

  // Companion follow controls
  if (/\b(stop following|stay still|stay there|dont follow|don't follow)\b/i.test(text)) {
    return {
      matched: true,
      reply: 'Okay, I will stay right here instead of following your cursor.',
      action: { type: 'set_follow', enabled: false },
    };
  }
  if (/\b(follow me|start following|enable follow)\b/i.test(text)) {
    return {
      matched: true,
      reply: 'Follow mode is back on! I will glide along with you.',
      action: { type: 'set_follow', enabled: true },
    };
  }

  // Companion moods
  if (/^(wave|say hi|hello faydi|hi faydi)$/i.test(text)) {
    return {
      matched: true,
      reply: 'Hey there! Ready for your next command.',
      action: { type: 'set_mood', mood: 'wave', durationMs: 2200 },
    };
  }
  if (/\b(go to sleep|take a nap|sleep)\b/i.test(text) && text.split(/\s+/).length <= 5) {
    return {
      matched: true,
      reply: 'Taking a quick nap. Tap me when you need me!',
      action: { type: 'set_mood', mood: 'sleepy', durationMs: 6000 },
    };
  }

  // Switch assistant tabs
  if (/\b(live pulse|open pulse|show pulse|show stats tab)\b/i.test(text)) {
    return {
      matched: true,
      reply: 'Opening Live Pulse so you can inspect your current registration counts.',
      action: { type: 'switch_tab', tab: 'pulse' },
    };
  }
  if (/\b(open guide|voice settings?|download voice|kokoro settings?|show guide)\b/i.test(text)) {
    return {
      matched: true,
      reply: 'Opening Guide where you can download Kokoro voice, adjust settings, and browse shortcuts.',
      action: { type: 'switch_tab', tab: 'guide' },
    };
  }

  // Live spoken stats (instant, zero API call!)
  if (
    /\b(how many|what(?:'s| is) (?:my|the)|give me|show me|tell me)\b.*\b(pending|review)\b/i.test(
      text
    )
  ) {
    return {
      matched: true,
      reply: `You currently have ${stats.pendingReview} registrations pending review out of ${stats.total} total.`,
    };
  }
  if (/\b(how many|what(?:'s| is))\b.*\b(processed|verified|completed)\b/i.test(text)) {
    const pct = stats.total > 0 ? Math.round((stats.processed / stats.total) * 100) : 0;
    return {
      matched: true,
      reply: `${stats.processed} registrations are processed (${pct}% of ${stats.total} total).`,
    };
  }
  if (/\b(how many|what(?:'s| is))\b.*\b(today|added today)\b/i.test(text)) {
    return {
      matched: true,
      reply: `You have ${stats.todayCount} registrations logged today.`,
    };
  }
  if (/\b(how many|what(?:'s| is))\b.*\b(rejected|failed)\b/i.test(text)) {
    return {
      matched: true,
      reply: `There are ${stats.rejected} rejected and ${stats.failed} failed registrations right now.`,
    };
  }
  if (
    /\b(status summary|quick summary|read stats|count registrations|how many registrations)\b/i.test(
      text
    )
  ) {
    const pct = stats.total > 0 ? Math.round((stats.processed / stats.total) * 100) : 0;
    return {
      matched: true,
      reply: `Here is your live summary: ${stats.total} total registrations, ${stats.processed} processed (${pct}%), ${stats.processing} processing, ${stats.pendingReview} pending review, ${stats.rejected} rejected, and ${stats.todayCount} added today.`,
    };
  }

  // Video call command (in Team Chat & Calls)
  const videoCallMatch =
    /^(?:video\s*call|face\s*call|start\s+video\s+call(?:\s+with)?)\s+(.+)$/i.exec(text);
  if (videoCallMatch) {
    const target = videoCallMatch[1].trim().replace(/^(with|to)\s+/i, '');
    if (target) {
      return {
        matched: true,
        reply: `Starting a video call with ${target}.`,
        action: { type: 'comm_call', target, callType: 'video' },
      };
    }
  }

  // Voice call command (in Team Chat & Calls)
  const voiceCallMatch =
    /^(?:voice\s*call|audio\s*call|call|ring|dial|phone)\s+(.+)$/i.exec(text);
  if (voiceCallMatch) {
    const target = voiceCallMatch[1].trim().replace(/^(with|to)\s+/i, '');
    if (target && !/^(the|a|an|my)\s+(dashboard|report|page|app)$/i.test(target)) {
      return {
        matched: true,
        reply: `Calling ${target} in Team Calls.`,
        action: { type: 'comm_call', target, callType: 'voice' },
      };
    }
  }

  // Direct message / chat command
  const commChatMatch =
    /^(?:message|text|dm|chat\s+with|send\s+(?:a\s+)?message\s+to)\s+(.+)$/i.exec(text);
  if (commChatMatch) {
    const target = commChatMatch[1].trim().replace(/^(with|to)\s+/i, '');
    if (target && !/^(assistant|faydi|ai)$/i.test(target)) {
      return {
        matched: true,
        reply: `Opening chat with ${target}.`,
        action: { type: 'comm_chat', target },
      };
    }
  }

  // Resend FAN search command
  const resendSearchMatch =
    /^(?:search\s+resend(?:\s+fan)?|find\s+in\s+resend|look\s+up\s+resend)\s+(?:for\s+)?(.+)$/i.exec(
      text
    );
  if (resendSearchMatch) {
    const query = resendSearchMatch[1].trim();
    if (query) {
      return {
        matched: true,
        reply: `Searching Resend FAN for "${query}".`,
        action: { type: 'search', href: '/resend', query },
      };
    }
  }

  // Registration records search command
  const searchMatch =
    /^(?:search(?:\s+(?:for|registrations?|records?))?|find(?:\s+(?:registration|record))?|look\s*up)\s+(?:for\s+)?(.+)$/i.exec(
      text
    );
  if (searchMatch) {
    const query = searchMatch[1].trim().replace(/\s+in\s+resend(?:\s+fan)?$/i, '');
    if (query) {
      const isResendTarget = /\bin\s+resend(?:\s+fan)?$/i.test(searchMatch[1]);
      return {
        matched: true,
        reply: isResendTarget
          ? `Searching Resend FAN for "${query}".`
          : `Searching registrations for "${query}".`,
        action: {
          type: 'search',
          href: isResendTarget ? '/resend' : '/full-registration',
          query,
        },
      };
    }
  }

  // Navigation commands (only trigger when framed as an action verb + short phrase)
  const navIntent = /^(?:open|go to|navigate to|take me to|show|visit|jump to)\s+(.+)$/i.exec(text);
  if (navIntent) {
    const target = navIntent[1].trim();
    for (const rule of NAV_RULES) {
      if (rule.patterns.test(target)) {
        if (rule.adminOnly && !isAdmin) {
          return {
            matched: true,
            reply: `${rule.label} is only available to administrators.`,
          };
        }
        return {
          matched: true,
          reply: `Opening ${rule.label}.`,
          action: { type: 'navigate', href: rule.href },
        };
      }
    }
  }

  return { matched: false };
}
