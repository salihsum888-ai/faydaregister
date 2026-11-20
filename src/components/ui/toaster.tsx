"use client"

import { useToast } from "@/hooks/use-toast"
import { useBranding } from "@/components/branding/branding-provider"
import { cn } from "@/lib/utils"
import type { ToastStyle } from "@/lib/types"
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProgressBar,
  ToastProvider,
  ToastStatusIcon,
  ToastTitle,
  ToastVariant,
  ToastViewport,
} from "@/components/ui/toast"

export function resolveToastVariant(
  variant?: ToastVariant | null,
  title?: React.ReactNode
): ToastVariant {
  if (variant && variant !== "default") return variant
  if (typeof title === "string") {
    const lower = title.toLowerCase()
    if (
      lower.includes("error") ||
      lower.includes("fail") ||
      lower.includes("purge") ||
      lower.includes("removed") ||
      lower.includes("revoked") ||
      lower.includes("offline") ||
      lower.includes("invalid") ||
      lower.includes("denied")
    ) {
      return "destructive"
    }
    if (
      lower.includes("warn") ||
      lower.includes("caution") ||
      lower.includes("pending") ||
      lower.includes("limit") ||
      lower.includes("duplicate")
    ) {
      return "warning"
    }
    if (
      lower.includes("info") ||
      lower.includes("sync") ||
      lower.includes("copied") ||
      lower.includes("notice") ||
      lower.includes("filtered") ||
      lower.includes("located") ||
      lower.includes("transmission")
    ) {
      return "info"
    }
  }
  return "success"
}

const SOLID_BANNER_CLASSES: Record<ToastVariant, string> = {
  default: "bg-emerald-600 border-emerald-500 text-white",
  success: "bg-emerald-600 border-emerald-500 text-white",
  info: "bg-blue-600 border-blue-500 text-white",
  warning: "bg-amber-500 border-amber-400 text-slate-950",
  destructive: "bg-rose-600 border-rose-500 text-white",
}

const MINIMAL_ACCENT_BAR: Record<ToastVariant, string> = {
  default: "#2EB85C",
  success: "#2EB85C",
  info: "#0066FF",
  warning: "#F59E0B",
  destructive: "#E54D2E",
}

export function Toaster() {
  const { toasts } = useToast()
  const { branding } = useBranding()

  const toastStyle: ToastStyle = branding.toastStyle || "striped-bar"
  const toastPosition = branding.toastPosition || "bottom-right"
  const durationMs = branding.toastDurationMs || 4500
  const showProgress = branding.toastShowProgress !== false

  return (
    <ToastProvider duration={durationMs}>
      {toasts.map(function ({ id, title, description, action, variant, ...props }) {
        const resolvedVariant = resolveToastVariant(variant, title)

        if (toastStyle === "frosted-glass") {
          return (
            <Toast key={id} variant={resolvedVariant} duration={durationMs} {...props}>
              <div className="relative w-full overflow-hidden rounded-2xl border border-white/80 dark:border-white/15 bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl shadow-[0_18px_40px_-10px_rgba(15,23,42,0.22)] dark:shadow-[0_22px_48px_-10px_rgba(0,0,0,0.65)]">
                <div className="flex w-full items-center justify-between gap-3.5 px-4 py-3.5">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <ToastStatusIcon variant={resolvedVariant} />
                    <div className="flex flex-col min-w-0 flex-1">
                      {title && <ToastTitle className="font-semibold">{title}</ToastTitle>}
                      {description && <ToastDescription>{description}</ToastDescription>}
                    </div>
                  </div>
                  {action}
                  <ToastClose />
                </div>
                {showProgress && (
                  <div className="px-3 pb-2">
                    <ToastProgressBar variant={resolvedVariant} durationMs={durationMs} />
                  </div>
                )}
              </div>
            </Toast>
          )
        }

        if (toastStyle === "solid-banner") {
          const isWarning = resolvedVariant === "warning"
          return (
            <Toast key={id} variant={resolvedVariant} duration={durationMs} {...props}>
              <div
                className={cn(
                  "relative w-full overflow-hidden rounded-xl border shadow-xl",
                  SOLID_BANNER_CLASSES[resolvedVariant]
                )}
              >
                <div className="flex w-full items-center justify-between gap-3.5 px-4 py-3.5">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="rounded-full ring-2 ring-white/30 shrink-0">
                      <ToastStatusIcon variant={resolvedVariant} />
                    </div>
                    <div className="flex flex-col min-w-0 flex-1">
                      {title && (
                        <ToastTitle
                          className={cn(
                            "font-bold",
                            isWarning ? "text-slate-950 dark:text-slate-950" : "text-white dark:text-white"
                          )}
                        >
                          {title}
                        </ToastTitle>
                      )}
                      {description && (
                        <ToastDescription
                          className={cn(
                            isWarning
                              ? "text-slate-900/80 dark:text-slate-900/80"
                              : "text-white/85 dark:text-white/85"
                          )}
                        >
                          {description}
                        </ToastDescription>
                      )}
                    </div>
                  </div>
                  {action}
                  <ToastClose
                    className={cn(
                      isWarning
                        ? "text-slate-900 hover:text-slate-950"
                        : "text-white/80 hover:text-white dark:text-white/80 dark:hover:text-white"
                    )}
                  />
                </div>
                {showProgress && (
                  <div className="h-[4px] w-full bg-black/20 overflow-hidden">
                    <div
                      className="h-full bg-white/85"
                      style={{
                        width: "100%",
                        animation: `toast-countdown ${durationMs}ms linear forwards`,
                      }}
                    />
                  </div>
                )}
              </div>
            </Toast>
          )
        }

        if (toastStyle === "minimal-clean") {
          return (
            <Toast key={id} variant={resolvedVariant} duration={durationMs} {...props}>
              <div className="relative w-full overflow-hidden rounded-xl border border-border bg-card shadow-md">
                {showProgress && (
                  <div className="h-[3px] w-full bg-muted overflow-hidden">
                    <div
                      className="h-full"
                      style={{
                        backgroundColor: MINIMAL_ACCENT_BAR[resolvedVariant],
                        width: "100%",
                        animation: `toast-countdown ${durationMs}ms linear forwards`,
                      }}
                    />
                  </div>
                )}
                <div className="flex w-full items-center justify-between gap-3 px-3.5 py-3">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <ToastStatusIcon variant={resolvedVariant} />
                    <div className="flex flex-col min-w-0 flex-1">
                      {title && <ToastTitle className="font-semibold text-[13px]">{title}</ToastTitle>}
                      {description && <ToastDescription className="text-[11.5px]">{description}</ToastDescription>}
                    </div>
                  </div>
                  {action}
                  <ToastClose />
                </div>
              </div>
            </Toast>
          )
        }

        // Default: striped-bar (Option A)
        return (
          <Toast key={id} variant={resolvedVariant} duration={durationMs} {...props}>
            <div className="flex w-full items-center justify-between gap-3.5 rounded-[8px] border border-slate-100 bg-white px-4 py-3.5 text-[#1E293B] shadow-[0_2px_10px_rgba(15,23,42,0.06)] dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <ToastStatusIcon variant={resolvedVariant} />
                <div className="flex flex-col min-w-0 flex-1">
                  {title && <ToastTitle>{title}</ToastTitle>}
                  {description && <ToastDescription>{description}</ToastDescription>}
                </div>
              </div>
              {action}
              <ToastClose />
            </div>
            {showProgress && (
              <ToastProgressBar variant={resolvedVariant} durationMs={durationMs} />
            )}
          </Toast>
        )
      })}
      <ToastViewport position={toastPosition} />
    </ToastProvider>
  )
}
