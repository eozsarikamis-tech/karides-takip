import { useMemo, useState } from 'react';
import { type PurchaseShortcut, SCHEMA_LIMITS } from '../types';
import {
  createPurchaseShortcut,
  deletePurchaseShortcut,
} from '../services/hatcheryService';
import { formatInputTitleCase, toTurkishTitleCase } from '../utils/textFormat';
import { Plus, X } from 'lucide-react';

interface PurchaseSourceFieldProps {
  uid: string;
  value: string;
  onChange: (nextValue: string) => void;
  shortcuts: PurchaseShortcut[];
  placeholder?: string;
  inputClassName?: string;
}

export function PurchaseSourceField({
  uid,
  value,
  onChange,
  shortcuts,
  placeholder = 'Kişi, üretici, petshop veya mağaza adı yazın...',
  inputClassName = 'w-full min-h-[42px] sm:min-h-0 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600',
}: PurchaseSourceFieldProps) {
  const [addingOpen, setAddingOpen] = useState(false);
  const [draftLabel, setDraftLabel] = useState('');
  const [savingShortcut, setSavingShortcut] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const sortedShortcuts = useMemo(
    () => [...shortcuts].sort((a, b) => a.label.localeCompare(b.label, 'tr')),
    [shortcuts]
  );

  const handleOpenAdd = () => {
    setFeedback(null);
    if (!addingOpen) {
      const current = value.trim();
      const alreadyExists =
        current.length > 0 &&
        sortedShortcuts.some(
          (s) => s.label.toLocaleLowerCase('tr-TR') === current.toLocaleLowerCase('tr-TR')
        );
      setDraftLabel(alreadyExists ? '' : toTurkishTitleCase(current));
    }
    setAddingOpen((prev) => !prev);
  };

  const handleSaveShortcut = async () => {
    const formatted = toTurkishTitleCase(draftLabel.trim()).slice(
      0,
      SCHEMA_LIMITS.PURCHASE_SOURCE_MAX
    );
    if (!formatted) return;

    const existing = sortedShortcuts.find(
      (s) => s.label.toLocaleLowerCase('tr-TR') === formatted.toLocaleLowerCase('tr-TR')
    );
    if (existing) {
      onChange(existing.label);
      setFeedback('Bu kısayol zaten ekli.');
      return;
    }

    setSavingShortcut(true);
    setFeedback(null);
    try {
      await createPurchaseShortcut(uid, formatted);
      onChange(formatted);
      setDraftLabel('');
      setAddingOpen(false);
    } finally {
      setSavingShortcut(false);
    }
  };

  const handleDeleteShortcut = async (shortcut: PurchaseShortcut) => {
    setDeletingId(shortcut.id);
    try {
      await deletePurchaseShortcut(shortcut.id);
    } finally {
      setDeletingId((prev) => (prev === shortcut.id ? null : prev));
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-medium text-slate-700">Kimden Alındı</label>
        <div className="flex items-center gap-2">
          {value.trim() && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
            >
              Temizle
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenAdd}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border transition-colors ${
              addingOpen
                ? 'bg-slate-100 border-slate-300 text-slate-700'
                : 'bg-teal-50 border-teal-200 text-teal-700 hover:bg-teal-100'
            }`}
          >
            <Plus className="w-3 h-3" />
            <span>Kısayol Ekle</span>
          </button>
        </div>
      </div>

      {addingOpen && (
        <div className="p-2.5 bg-slate-50 border border-teal-200 rounded-lg space-y-2">
          <div className="flex items-center gap-2">
            <input
              type="text"
              autoFocus
              maxLength={SCHEMA_LIMITS.PURCHASE_SOURCE_MAX}
              value={draftLabel}
              onChange={(e) => {
                setFeedback(null);
                setDraftLabel(formatInputTitleCase(e));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSaveShortcut();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setAddingOpen(false);
                  setFeedback(null);
                }
              }}
              placeholder="Yeni kısayol adı yazın..."
              className="flex-1 min-w-0 min-h-[38px] sm:min-h-0 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
            />
            <button
              type="button"
              disabled={savingShortcut || !draftLabel.trim()}
              onClick={() => void handleSaveShortcut()}
              className="min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              {savingShortcut ? 'Ekleniyor...' : 'Ekle'}
            </button>
            <button
              type="button"
              onClick={() => {
                setAddingOpen(false);
                setFeedback(null);
              }}
              aria-label="Kısayol eklemeyi kapat"
              className="min-w-[34px] min-h-[38px] sm:min-h-0 flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {feedback && <p className="text-[11px] text-amber-700">{feedback}</p>}
        </div>
      )}

      {sortedShortcuts.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {sortedShortcuts.map((shortcut) => {
            const selected =
              value.trim().toLocaleLowerCase('tr-TR') ===
              shortcut.label.toLocaleLowerCase('tr-TR');
            const isDeleting = deletingId === shortcut.id;
            return (
              <div
                key={shortcut.id}
                className={`inline-flex items-center max-w-full rounded-lg border transition-colors ${
                  selected
                    ? 'bg-teal-50 border-teal-700 text-teal-900'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onChange(selected ? '' : shortcut.label)}
                  aria-pressed={selected}
                  className={`min-h-[36px] pl-2.5 pr-1.5 py-1 text-xs text-left truncate ${
                    selected ? 'font-semibold' : 'font-medium'
                  }`}
                >
                  {shortcut.label}
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => void handleDeleteShortcut(shortcut)}
                  aria-label={`${shortcut.label} kısayolunu sil`}
                  title="Kısayolu sil"
                  className="min-w-[28px] min-h-[36px] pr-1 flex items-center justify-center text-slate-400 hover:text-rose-600 disabled:opacity-40 transition-colors shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <input
        maxLength={SCHEMA_LIMITS.PURCHASE_SOURCE_MAX}
        value={value}
        onChange={(e) => onChange(formatInputTitleCase(e))}
        placeholder={placeholder}
        className={inputClassName}
      />
    </div>
  );
}
