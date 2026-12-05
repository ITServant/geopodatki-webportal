"use client"

import { forwardRef } from "react"

import { cn } from "@/lib/styles"

interface GlassInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string
  error?: string
}

export const GlassInput = forwardRef<HTMLInputElement, GlassInputProps>(
  ({ className, label, error, id, ...props }, ref) => {
    return (
      <div className="space-y-1.5">
        {label && (
          <label
            htmlFor={id}
            className="text-foreground/80 text-sm font-medium"
          >
            {label}
          </label>
        )}
        <input
          id={id}
          ref={ref}
          className={cn(
            "w-full rounded-xl border px-4 py-2.5 text-sm shadow-sm transition-all duration-200",
            "bg-white/10 dark:bg-black/10",
            "border-white/20 dark:border-white/10",
            "backdrop-blur-md",
            "placeholder:text-muted-foreground/50",
            "focus:border-brand-500/50 focus:ring-brand-500/50 focus:ring-2 focus:outline-none",
            error && "border-red-500/50 ring-2 ring-red-500/50",
            className
          )}
          {...props}
        />
        {error && <p className="text-xs text-red-400">{error}</p>}
      </div>
    )
  }
)
GlassInput.displayName = "GlassInput"

interface GlassTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string
  error?: string
}

export const GlassTextarea = forwardRef<
  HTMLTextAreaElement,
  GlassTextareaProps
>(({ className, label, error, id, ...props }, ref) => {
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="text-foreground/80 text-sm font-medium">
          {label}
        </label>
      )}
      <textarea
        id={id}
        ref={ref}
        className={cn(
          "w-full rounded-xl border px-4 py-2.5 text-sm shadow-sm transition-all duration-200",
          "bg-white/10 dark:bg-black/10",
          "border-white/20 dark:border-white/10",
          "backdrop-blur-md",
          "placeholder:text-muted-foreground/50",
          "focus:border-brand-500/50 focus:ring-brand-500/50 focus:ring-2 focus:outline-none",
          "min-h-[100px] resize-y",
          error && "border-red-500/50 ring-2 ring-red-500/50",
          className
        )}
        {...props}
      />
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  )
})
GlassTextarea.displayName = "GlassTextarea"

interface GlassSelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string
  error?: string
  options: { value: string; label: string }[]
}

export const GlassSelect = forwardRef<HTMLSelectElement, GlassSelectProps>(
  ({ className, label, error, id, options, ...props }, ref) => {
    return (
      <div className="space-y-1.5">
        {label && (
          <label
            htmlFor={id}
            className="text-foreground/80 text-sm font-medium"
          >
            {label}
          </label>
        )}
        <select
          id={id}
          ref={ref}
          className={cn(
            "w-full rounded-xl border px-4 py-2.5 text-sm shadow-sm transition-all duration-200",
            "bg-white/10 dark:bg-black/10",
            "border-white/20 dark:border-white/10",
            "backdrop-blur-md",
            "focus:border-brand-500/50 focus:ring-brand-500/50 focus:ring-2 focus:outline-none",
            error && "border-red-500/50 ring-2 ring-red-500/50",
            className
          )}
          {...props}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        {error && <p className="text-xs text-red-400">{error}</p>}
      </div>
    )
  }
)
GlassSelect.displayName = "GlassSelect"
