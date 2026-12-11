import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, ChevronDown, ChevronUp, X } from 'lucide-react';
import {
  APP_UPDATE_DATE_LABEL,
  APP_UPDATE_VERSION,
  getReleaseUpdates,
} from '../data/releaseUpdates';

const MUTED_VERSION_KEY = 'karideshane_muted_update_version';
const AUTO_DISMISS_MS = 8500;
const TICK_INTERVAL_MS = 100;
const INITIAL_VISIBLE_ITEMS = 3;
const PROGRESS_WIDTH_CLASSES = [
  'w-0',
  'w-[10%]',
  'w-[20%]',
  'w-[30%]',
  'w-[40%]',
  'w-[50%]',
  'w-[60%]',
  'w-[70%]',
  'w-[80%]',
  'w-[90%]',
  'w-full',
] as const;

interface UpdateNotificationToastProps {
  active: boolean;
  canUseGoogleDrive: boolean;
}

function isCurrentVersionMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTED_VERSION_KEY) === APP_UPDATE_VERSION;
  } catch {
    return false;
  }
}

function muteCurrentVersion(): void {
  try {
    window.localStorage.setItem(MUTED_VERSION_KEY, APP_UPDATE_VERSION);
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function UpdateNotificationToast({
  active,
  canUseGoogleDrive,
}: UpdateNotificationToastProps) {
  const [phase, setPhase] = useState<'idle' | 'visible' | 'closing' | 'done'>('idle');
  const [expanded, setExpanded] = useState(false);
  const [paused, setPaused] = useState(false);
  const [remainingMs, setRemainingMs] = useState(AUTO_DISMISS_MS);

  const triggeredOnceRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);

  const updates = useMemo(
    () => getReleaseUpdates(canUseGoogleDrive),
    [canUseGoogleDrive]
  );

  const beginClose = useCallback(() => {
    setPhase((prev) => {
      if (prev === 'closing' || prev === 'done') return prev;
      return 'closing';
    });
  }, []);

  // Trigger exactly once per app open when landing on the opening page
  useEffect(() => {
    if (!active || triggeredOnceRef.current) return;

    if (isCurrentVersionMuted()) {
      triggeredOnceRef.current = true;
      setPhase('done');
      return;
    }

    const enterTimer = window.setTimeout(() => {
      triggeredOnceRef.current = true;
      setRemainingMs(AUTO_DISMISS_MS);
      setPhase('visible');
    }, 350);

    return () => window.clearTimeout(enterTimer);
  }, [active]);

  // Close immediately if user navigates away from the opening page
  useEffect(() => {
    if (!active && phase === 'visible') {
      beginClose();
    }
  }, [active, phase, beginClose]);

  // Auto-dismiss countdown (pauses while hovering or expanded)
  useEffect(() => {
    if (phase !== 'visible' || paused || expanded) return;

    const interval = window.setInterval(() => {
      setRemainingMs((prev) => {
        const next = Math.max(0, prev - TICK_INTERVAL_MS);
        if (next === 0) {
          beginClose();
        }
        return next;
      });
    }, TICK_INTERVAL_MS);

    return () => window.clearInterval(interval);
  }, [phase, paused, expanded, beginClose]);

  // Complete unmount after fade-out animation
  useEffect(() => {
    if (phase !== 'closing') return;
    closeTimerRef.current = window.setTimeout(() => {
      setPhase('done');
    }, 240);

    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, [phase]);

  if (phase === 'idle' || phase === 'done') {
    return null;
  }

  const visibleItems = expanded ? updates : updates.slice(0, INITIAL_VISIBLE_ITEMS);
  const hiddenCount = Math.max(0, updates.length - INITIAL_VISIBLE_ITEMS);
  const progressStep = expanded
    ? PROGRESS_WIDTH_CLASSES.length - 1
    : Math.max(
        0,
        Math.min(
          PROGRESS_WIDTH_CLASSES.length - 1,
          Math.ceil((remainingMs / AUTO_DISMISS_MS) * (PROGRESS_WIDTH_CLASSES.length - 1))
        )
      );
  const progressWidthClass = PROGRESS_WIDTH_CLASSES[progressStep];

  const handleMuteForever = () => {
    muteCurrentVersion();
    beginClose();
  };

  return (
    <aside
      role="status"
      aria-live="polite"
      aria-label="Son güncellemeler bildirimi"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className={`fixed top-16 left-3.5 right-3.5 sm:left-auto sm:right-6 sm:w-[396px] z-40 overflow-hidden rounded-xl bg-white/98 backdrop-blur-md border border-teal-200/90 shadow-lg shadow-slate-900/10 transition-all duration-200 ease-out ${
        phase === 'visible'
          ? 'opacity-100 translate-y-0'
          : 'opacity-0 -translate-y-2 pointer-events-none'
      }`}
    >
      <div className="px-4 pt-3.5 pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-teal-50 border border-teal-100 flex items-center justify-center shrink-0">
              <Bell className="w-3.5 h-3.5 text-teal-700" />
            </span>
            <div className="min-w-0">
              <h2 className="text-xs font-semibold text-slate-900 leading-tight">
                Son Güncellemeler
              </h2>
              <p className="text-[11px] text-slate-500 leading-tight mt-0.5">
                {APP_UPDATE_DATE_LABEL}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={beginClose}
            aria-label="Bildirimi kapat"
            className="-mr-1 -mt-1 p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <ul className="mt-3 space-y-2 max-h-[48vh] overflow-y-auto pr-0.5">
          {visibleItems.map((item) => (
            <li key={item.id} className="flex items-start gap-2 text-xs leading-snug">
              <span className="w-1.5 h-1.5 rounded-full bg-teal-600 mt-1.5 shrink-0" />
              <div className="min-w-0">
                <span className="font-semibold text-slate-800">{item.title}: </span>
                <span className="text-slate-600">{item.description}</span>
              </div>
            </li>
          ))}
        </ul>

        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:text-teal-800 transition-colors"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Daha az göster</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Diğer {hiddenCount} güncellemeyi gör</span>
              </>
            )}
          </button>
        )}

        <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleMuteForever}
            className="text-[11px] font-medium text-slate-500 hover:text-slate-800 transition-colors"
          >
            Bu sürümde tekrar gösterme
          </button>
          <button
            type="button"
            onClick={beginClose}
            className="px-2.5 py-1 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors"
          >
            Tamam
          </button>
        </div>
      </div>

      {/* Auto-dismiss progress bar */}
      <div className="h-0.5 w-full bg-slate-100">
        <div
          className={`h-full bg-teal-600 transition-[width] duration-700 ease-linear ${progressWidthClass}`}
        />
      </div>
    </aside>
  );
}
