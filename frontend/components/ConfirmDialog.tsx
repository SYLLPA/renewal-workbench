'use client';

import { useEffect, useRef } from 'react';

/** Small modal confirm. Focus starts on Cancel (the safe choice), Tab is trapped, Esc cancels. */
export default function ConfirmDialog({ title, text, confirmLabel, busy, onCancel, onConfirm }: {
  title: string; text: string; confirmLabel: string; busy?: boolean; onCancel: () => void; onConfirm: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = root.current!;
    el.querySelector<HTMLElement>('[data-cancel]')?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') { e.stopPropagation(); onCancel(); }
      if (e.key !== 'Tab') return;
      const f = Array.from(el.querySelectorAll<HTMLElement>('button:not([disabled])'));
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); prev?.focus(); };
  }, [onCancel]);
  return (
    <div className="ov" style={{ zIndex: 60 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="md" style={{ maxWidth: 460, height: 'auto' }} role="alertdialog" aria-modal="true" aria-labelledby="cf-title" aria-describedby="cf-text" ref={root}>
        <div className="ms" style={{ border: 0 }}>
          <h2 id="cf-title" style={{ fontFamily: 'Georgia,serif', fontWeight: 400, fontSize: 22, margin: '0 0 8px' }}>{title}</h2>
          <p id="cf-text" style={{ margin: 0 }}>{text}</p>
          <button className="gbtn" data-cancel type="button" style={{ marginTop: 16 }} onClick={onCancel}>Cancel</button>
          <button className="pbtn" type="button" disabled={busy} onClick={onConfirm}>{busy ? 'Working…' : confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
