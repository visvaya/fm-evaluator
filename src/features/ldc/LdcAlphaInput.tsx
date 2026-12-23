import { useState, type InputHTMLAttributes } from 'react';

interface LdcAlphaInputProps extends InputHTMLAttributes<HTMLInputElement> {
  onCommit: (alpha: number) => void;
  range: { max: number; min: number };
  value: number;
}

/** Holds the typed text until blur or Enter, so that "0.5" is not rewritten after its "0". */
export function LdcAlphaInput({ onCommit, range, value, ...inputProps }: LdcAlphaInputProps) {
  const [draft, setDraft] = useState<null | string>(null);

  const commit = () => {
    if (draft === null) {
      return;
    }

    setDraft(null);
    const typed = Number.parseFloat(draft);
    const alpha = Math.min(range.max, Math.max(range.min, typed));
    if (!Number.isNaN(alpha) && alpha !== value) {
      onCommit(alpha);
    }
  };

  return (
    <input
      {...inputProps}
      max={range.max}
      min={range.min}
      onBlur={commit}
      onChange={(event) => setDraft(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          commit();
        }
      }}
      step="0.1"
      type="number"
      value={draft ?? String(value)}
    />
  );
}
