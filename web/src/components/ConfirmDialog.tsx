import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { ServiceActionKind, ServiceStatusDto } from '../types';
import { translateActionLabel } from '../lib/format';
import { IconAlert } from './Icons';

interface ConfirmDialogProps {
  service: ServiceStatusDto | null;
  action: ServiceActionKind | null;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ service, action, busy, onConfirm, onCancel }: ConfirmDialogProps) {
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!service || !action) return;

    const activeElement = document.activeElement;
    previousFocusRef.current = activeElement instanceof HTMLElement ? activeElement : null;
    cancelButtonRef.current?.focus();
    return () => previousFocusRef.current?.focus();
  }, [service?.name, action]);

  if (!service || !action) return null;

  const isDestructive = action === 'stop';
  const label = translateActionLabel(action);

  const description =
    action === 'stop'
      ? `O container "${service.name}" será parado e ficará indisponível até ser iniciado novamente.`
      : action === 'restart'
        ? `O container "${service.name}" será reiniciado e pode ficar fora do ar por alguns segundos.`
        : `O container "${service.name}" será iniciado.`;

  const trapFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && !busy) {
      event.preventDefault();
      onCancel();
      return;
    }

    if (event.key !== 'Tab') return;

    const controls = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled)'),
    );
    if (controls.length === 0) return;

    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className="dialog-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-description"
      aria-busy={busy}
      onKeyDown={trapFocus}
    >
      <div className="dialog-panel w-full max-w-lg rounded-t-3xl border border-white/[0.09] bg-[#111115] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-2xl sm:p-6">
        <div className="mx-auto mb-5 h-1 w-10 rounded-full bg-zinc-700 sm:hidden" aria-hidden="true" />
        <div className="flex items-start gap-3">
          <div
            className={`mt-0.5 rounded-lg p-2 ${
              isDestructive ? 'bg-red-950/70 text-red-400' : 'bg-zinc-900 text-zinc-300'
            }`}
          >
            <IconAlert className="h-5 w-5" />
          </div>
          <div>
            <h2 id="confirm-title" className="text-base font-semibold text-zinc-100">
              {label} {service.displayName}?
            </h2>
            <p id="confirm-description" className="mt-1.5 text-sm leading-relaxed text-zinc-400">
              {description}
            </p>
            <p className="mt-2 text-xs text-zinc-500">
              Esta ação será registrada no histórico de auditoria.
            </p>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            ref={cancelButtonRef}
            className="min-h-11 flex-1 rounded-xl border border-zinc-800 px-4 text-sm font-medium text-zinc-300 transition hover:bg-zinc-900 active:scale-[0.98] disabled:opacity-50 sm:flex-none"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`min-h-11 flex-1 rounded-xl px-4 text-sm font-medium text-white transition active:scale-[0.98] disabled:opacity-50 sm:flex-none ${
              isDestructive
                ? 'bg-red-700 hover:bg-red-600'
                : 'bg-zinc-100 text-zinc-950 hover:bg-white'
            }`}
          >
            {busy ? 'Executando…' : `${label} agora`}
          </button>
        </div>
      </div>
    </div>
  );
}
