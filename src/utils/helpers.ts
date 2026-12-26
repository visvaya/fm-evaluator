// Phase 5A: Utility functions migrated from main.js

export function debounce<T extends (...args: any[]) => any>(
  func: T,
  wait: number
): (...args: Parameters<T>) => void {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  return function executedFunction(...args: Parameters<T>) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

// Each unit is picked after rounding, so no value shows as 1000.0K or 1000.00M.
function formatMillions(num: number): string {
  const millions = (num / 1_000_000).toFixed(2);
  return Number(millions) >= 1000 ? `${(num / 1_000_000_000).toFixed(2)}B` : `${millions}M`;
}

export function formatPlayerValue(val: any): string {
  if (val === null || val === undefined || val === '-') return '-';
  if (
    typeof val === 'string' && // Already a formatted string or range: return it as is
    (val.includes('–') ||
      val.includes('-') ||
      val.includes('\u2014') ||
      /[KkM]/.test(val) ||
      val.includes('€') ||
      val.includes('$'))
  ) {
    return val;
  }
  const num = Number(val);
  if (isNaN(num)) return String(val);
  // Number('') is 0, but an empty cell holds no amount.
  if (!Number.isFinite(num) || String(val).trim() === '') return '-';
  if (num >= 1_000_000) return formatMillions(num);
  if (num >= 1000) {
    const k = (num / 1000).toFixed(1);
    if (Number(k) >= 1000) return formatMillions(num);
    return `${k}K`;
  }
  return num.toString();
}

export function getFeetStars(value: null | number | undefined): string {
  if (value === null || value === undefined || value === 0) return '-';
  return '★'.repeat(value);
}

export function normalizeDiacritics(str: null | string | undefined): null | string | undefined {
  if (!str || typeof str !== 'string') return str;
  return str.normalize('NFD').replaceAll(/[\u0300-\u036F]/g, '');
}
