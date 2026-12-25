import type React from 'react';

/**
 * Formats text into Turkish Title Case: first letter of every word uppercase,
 * remaining letters lowercase using Turkish locale rules (i -> İ, ı -> I).
 * Preserves whitespace and Turkish apostrophe suffixes (e.g. "ali'nin" -> "Ali'nin").
 */
export function toTurkishTitleCase(value: string): string {
  if (!value) return '';
  return value.replace(/\p{L}+(?:['’]\p{L}+)*/gu, (word) => {
    const lower = word.toLocaleLowerCase('tr-TR');
    return lower.charAt(0).toLocaleUpperCase('tr-TR') + lower.slice(1);
  });
}

/**
 * Formats an input or textarea event value to Turkish Title Case live as the
 * user types while preserving cursor selection position when editing mid-string.
 */
export function formatInputTitleCase(
  e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
): string {
  const el = e.target;
  const raw = el.value;
  const formatted = toTurkishTitleCase(raw);
  if (formatted !== raw) {
    const start = el.selectionStart;
    const end = el.selectionEnd;
    if (start !== null && end !== null) {
      requestAnimationFrame(() => {
        if (document.activeElement === el) {
          try {
            el.setSelectionRange(start, end);
          } catch {
            // Some input types do not support setSelectionRange
          }
        }
      });
    }
  }
  return formatted;
}
