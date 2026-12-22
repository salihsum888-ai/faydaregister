'use client';

import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

export type CompanionMood =
  | 'idle'
  | 'wave'
  | 'thinking'
  | 'speaking'
  | 'happy'
  | 'sleepy'
  | 'drag'
  | 'alert';

interface FaydaCompanionCharacterProps {
  mood?: CompanionMood;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  lookX?: number;
  lookY?: number;
  className?: string;
  decorative?: boolean;
}

const SIZE_PX: Record<NonNullable<FaydaCompanionCharacterProps['size']>, number> = {
  xs: 34,
  sm: 44,
  md: 64,
  lg: 88,
};

/**
 * Faydi — FaydaTrack's expressive vector companion.
 * Reacts to cursor gaze, blinking, hover, drag, thinking, speaking, and alerts.
 * All animations are compositor-only and honor prefers-reduced-motion.
 */
export function FaydaCompanionCharacter({
  mood = 'idle',
  size = 'md',
  lookX = 0,
  lookY = 0,
  className,
  decorative = true,
}: FaydaCompanionCharacterProps) {
  const [isBlinking, setIsBlinking] = useState(false);

  useEffect(() => {
    if (mood === 'sleepy' || mood === 'happy') {
      setIsBlinking(false);
      return;
    }

    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let blinkEndId: ReturnType<typeof setTimeout> | null = null;

    const scheduleBlink = () => {
      const waitMs = 2600 + Math.random() * 2800;
      timeoutId = setTimeout(() => {
        setIsBlinking(true);
        blinkEndId = setTimeout(() => {
          setIsBlinking(false);
          scheduleBlink();
        }, 150);
      }, waitMs);
    };

    scheduleBlink();
    return () => {
      if (timeoutId) clearTimeout(timeoutId);
      if (blinkEndId) clearTimeout(blinkEndId);
    };
  }, [mood]);

  const clampedX = Math.max(-1, Math.min(1, lookX));
  const clampedY = Math.max(-1, Math.min(1, lookY));

  const eyeShiftX = mood === 'thinking' ? 2.6 : clampedX * 3.1;
  const eyeShiftY = mood === 'thinking' ? -2.2 : mood === 'sleepy' ? 1.4 : clampedY * 2.2;
  const headRotate =
    mood === 'drag'
      ? clampedX * 10
      : mood === 'thinking'
      ? -5
      : mood === 'wave'
      ? 4
      : clampedX * 3.5;

  const px = SIZE_PX[size];

  const eyeFill =
    mood === 'alert'
      ? '#F43F5E'
      : mood === 'happy' || mood === 'speaking'
      ? '#EC4899'
      : mood === 'thinking'
      ? '#38BDF8'
      : '#0F172A';

  const eyeGlow =
    mood === 'alert'
      ? '#FDA4AF'
      : mood === 'thinking'
      ? '#7DD3FC'
      : '#F9A8D4';

  const bodyAnimClass =
    mood === 'wave'
      ? 'companion-anim-wave'
      : mood === 'happy'
      ? 'companion-anim-hop'
      : mood === 'thinking'
      ? 'companion-anim-think'
      : mood === 'speaking'
      ? 'companion-anim-talk'
      : mood === 'drag'
      ? ''
      : mood === 'sleepy'
      ? 'companion-anim-sleep'
      : 'companion-anim-float';

  return (
    <div
      aria-hidden={decorative ? true : undefined}
      style={{ width: px, height: px }}
      className={cn(
        'relative inline-flex items-center justify-center select-none shrink-0',
        bodyAnimClass,
        className
      )}
    >
      <svg
        viewBox="0 0 100 100"
        width={px}
        height={px}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="overflow-visible drop-shadow-[0_6px_12px_rgba(11,18,56,0.22)] dark:drop-shadow-[0_8px_16px_rgba(0,0,0,0.5)]"
      >
        <ellipse
          cx="50"
          cy="93"
          rx={mood === 'drag' ? '15' : '22'}
          ry="4.2"
          fill="#0B1238"
          opacity={mood === 'drag' ? '0.09' : '0.16'}
          className="transition-all duration-200"
        />

        <g
          style={{
            transform: `rotate(${headRotate}deg)`,
            transformOrigin: '50px 58px',
            transition: 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
        >
          <g
            className={cn(
              mood === 'wave' || mood === 'happy' ? 'companion-arm-wave' : 'companion-arm-idle-l'
            )}
            style={{ transformOrigin: '20px 62px' }}
          >
            <path
              d="M21 57 C11 54, 7 62, 11 71 C14 77, 20 75, 23 68 Z"
              fill="#1E2B6B"
              stroke="#FFFFFF"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <circle cx="13" cy="65" r="2.2" fill="#EC4899" />
          </g>

          <g
            className={cn(mood === 'speaking' ? 'companion-arm-wave-r' : 'companion-arm-idle-r')}
            style={{ transformOrigin: '80px 62px' }}
          >
            <path
              d="M79 57 C89 54, 93 62, 89 71 C86 77, 80 75, 77 68 Z"
              fill="#1E2B6B"
              stroke="#FFFFFF"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            <circle cx="87" cy="65" r="2.2" fill="#EC4899" />
          </g>

          <path
            d="M32 69 C32 82, 39 88, 50 88 C61 88, 68 82, 68 69 Z"
            fill="#0B1238"
            stroke="#FFFFFF"
            strokeWidth="2.4"
          />
          <path
            d="M44 76 L50 81 L56 76"
            stroke="#EC4899"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          <path
            d="M31 28 L24 12 C24 10, 27 9, 29 11 L40 23 Z"
            fill="#EC4899"
            stroke="#FFFFFF"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M69 28 L76 12 C76 10, 73 9, 71 11 L60 23 Z"
            fill="#EC4899"
            stroke="#FFFFFF"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />

          <line
            x1="50"
            y1="21"
            x2="50"
            y2="11"
            stroke="#0B1238"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <circle
            cx="50"
            cy="9"
            r="5"
            fill={mood === 'alert' ? '#F43F5E' : mood === 'thinking' ? '#38BDF8' : '#EC4899'}
            stroke="#FFFFFF"
            strokeWidth="2"
            className={cn(mood === 'thinking' || mood === 'alert' ? 'companion-crest-pulse' : '')}
          />

          <rect
            x="19"
            y="22"
            width="62"
            height="50"
            rx="23"
            fill="#0B1238"
            stroke="#FFFFFF"
            strokeWidth="2.8"
          />

          <path
            d="M31 28 C39 24.5, 61 24.5, 69 28"
            stroke="#FFFFFF"
            strokeWidth="2.6"
            strokeLinecap="round"
            opacity="0.32"
          />

          <rect
            x="14.5"
            y="40"
            width="6"
            height="14"
            rx="3"
            fill="#1E2B6B"
            stroke="#FFFFFF"
            strokeWidth="1.8"
          />
          <rect
            x="79.5"
            y="40"
            width="6"
            height="14"
            rx="3"
            fill="#1E2B6B"
            stroke="#FFFFFF"
            strokeWidth="1.8"
          />

          <rect
            x="25.5"
            y="30"
            width="49"
            height="34"
            rx="15"
            fill="#F8FAFC"
            stroke="#CBD5E1"
            strokeWidth="1.2"
          />

          {(mood === 'happy' || mood === 'wave' || mood === 'speaking') && (
            <>
              <ellipse cx="34" cy="52" rx="4.2" ry="2.2" fill="#EC4899" opacity="0.28" />
              <ellipse cx="66" cy="52" rx="4.2" ry="2.2" fill="#EC4899" opacity="0.28" />
            </>
          )}

          <g
            style={{
              transform: `translate(${eyeShiftX}px, ${eyeShiftY}px)`,
              transition: 'transform 110ms ease-out',
            }}
          >
            {mood === 'happy' ? (
              <>
                <path
                  d="M34 47 Q39.5 40 45 47"
                  stroke="#EC4899"
                  strokeWidth="3.8"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d="M55 47 Q60.5 40 66 47"
                  stroke="#EC4899"
                  strokeWidth="3.8"
                  strokeLinecap="round"
                  fill="none"
                />
              </>
            ) : mood === 'sleepy' ? (
              <>
                <path
                  d="M34 46.5 Q39.5 50 45 46.5"
                  stroke="#475569"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  fill="none"
                />
                <path
                  d="M55 46.5 Q60.5 50 66 46.5"
                  stroke="#475569"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  fill="none"
                />
              </>
            ) : isBlinking ? (
              <>
                <line
                  x1="34"
                  y1="45"
                  x2="45"
                  y2="45"
                  stroke={eyeFill}
                  strokeWidth="3.2"
                  strokeLinecap="round"
                />
                <line
                  x1="55"
                  y1="45"
                  x2="66"
                  y2="45"
                  stroke={eyeFill}
                  strokeWidth="3.2"
                  strokeLinecap="round"
                />
              </>
            ) : mood === 'drag' ? (
              <>
                <circle cx="39.5" cy="44.5" r="5.6" fill="#0F172A" />
                <circle cx="60.5" cy="44.5" r="5.6" fill="#0F172A" />
                <circle cx="38" cy="42.5" r="2.2" fill="#FFFFFF" />
                <circle cx="59" cy="42.5" r="2.2" fill="#FFFFFF" />
              </>
            ) : (
              <>
                <rect x="35" y="38.5" width="9" height="12.5" rx="4.5" fill={eyeFill} />
                <rect x="56" y="38.5" width="9" height="12.5" rx="4.5" fill={eyeFill} />
                <circle cx="38" cy="41.8" r="2.1" fill="#FFFFFF" />
                <circle cx="59" cy="41.8" r="2.1" fill="#FFFFFF" />
                <circle cx="41.2" cy="47.2" r="1.1" fill={eyeGlow} opacity="0.85" />
                <circle cx="62.2" cy="47.2" r="1.1" fill={eyeGlow} opacity="0.85" />
              </>
            )}

            {mood === 'speaking' ? (
              <rect x="44" y="54" width="12" height="4.8" rx="2.4" fill="#EC4899" />
            ) : mood === 'drag' ? (
              <circle cx="50" cy="56.5" r="2.6" fill="#EC4899" />
            ) : mood === 'thinking' ? (
              <line
                x1="46"
                y1="56"
                x2="54"
                y2="55"
                stroke="#38BDF8"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
            ) : mood === 'alert' ? (
              <path
                d="M45 57.5 Q50 53.5 55 57.5"
                stroke="#F43F5E"
                strokeWidth="2.6"
                strokeLinecap="round"
                fill="none"
              />
            ) : mood === 'sleepy' ? (
              <path
                d="M47 56 Q50 57.2 53 56"
                stroke="#64748B"
                strokeWidth="2.2"
                strokeLinecap="round"
                fill="none"
              />
            ) : (
              <path
                d="M45 54.5 Q50 59.5 55 54.5"
                stroke="#0F172A"
                strokeWidth="2.6"
                strokeLinecap="round"
                fill="none"
              />
            )}
          </g>
        </g>

        {mood === 'sleepy' && (
          <text
            x="78"
            y="21"
            fill="#64748B"
            fontSize="11"
            fontWeight="700"
            fontFamily="system-ui, sans-serif"
            className="companion-zzz"
          >
            z
          </text>
        )}
      </svg>
    </div>
  );
}
