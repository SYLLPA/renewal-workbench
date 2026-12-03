import type { ReactNode } from 'react';

/** Label + control + field-level error, wired for screen readers (aria-invalid / aria-describedby set by the caller via id). */
export function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      {children}
      {error ? (
        <div className="err" id={`${id}-err`} role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
