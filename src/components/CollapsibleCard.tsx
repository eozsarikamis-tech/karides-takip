import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';

interface CollapsibleCardProps {
  title: string;
  subtitle?: string;
  summary?: React.ReactNode;
  headerRight?: React.ReactNode;
  defaultOpen?: boolean;
  noPadding?: boolean;
  className?: string;
  children: React.ReactNode;
}

export function CollapsibleCard({
  title,
  subtitle,
  summary,
  headerRight,
  defaultOpen = true,
  noPadding = false,
  className = '',
  children,
}: CollapsibleCardProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className={`bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col ${className}`}>
      <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 bg-white min-h-[52px]">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex-1 flex items-center justify-between gap-3 text-left min-w-0 min-h-[40px] group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 rounded active:opacity-80"
        >
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-semibold text-slate-900 group-hover:text-teal-800 transition-colors truncate">
              {title}
            </h2>
            {subtitle && open && (
              <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{subtitle}</p>
            )}
          </div>
          {!open && summary && (
            <div className="text-xs font-mono tabular-nums font-semibold text-slate-700 shrink-0">
              {summary}
            </div>
          )}
        </button>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {open && headerRight}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-label={open ? `${title} bölümünü daralt` : `${title} bölümünü genişlet`}
            aria-expanded={open}
            className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 active:bg-slate-200 rounded-lg transition-colors"
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
            />
          </button>
        </div>
      </div>

      {open && (
        <div
          className={
            noPadding
              ? 'border-t border-slate-100 flex-1'
              : 'px-4 sm:px-5 pb-4 sm:pb-5 pt-3 border-t border-slate-100 flex-1'
          }
        >
          {children}
        </div>
      )}
    </section>
  );
}

interface CollapsibleKpiCardProps {
  label: string;
  meta?: React.ReactNode;
  value: React.ReactNode;
  valueClassName?: string;
  footer?: React.ReactNode;
  defaultOpen?: boolean;
}

export function CollapsibleKpiCard({
  label,
  meta,
  value,
  valueClassName = 'text-slate-900',
  footer,
  defaultOpen = true,
}: CollapsibleKpiCardProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between transition-colors">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full min-h-[32px] flex items-center justify-between gap-2 text-left group focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 rounded active:opacity-80"
      >
        <span className="text-xs font-medium text-slate-500 group-hover:text-slate-800 transition-colors truncate">
          {label}
        </span>
        <span className="inline-flex items-center gap-1.5 shrink-0">
          {!open && (
            <span className={`font-mono tabular-nums text-xs font-semibold ${valueClassName}`}>
              {value}
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 text-slate-400 transition-transform duration-150 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </span>
      </button>

      {open && (
        <div className="mt-2 space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <div className={`font-mono tabular-nums text-2xl font-semibold ${valueClassName}`}>
              {value}
            </div>
            {meta && <div className="text-xs shrink-0">{meta}</div>}
          </div>
          {footer && <div className="text-xs text-slate-500">{footer}</div>}
        </div>
      )}
    </div>
  );
}
