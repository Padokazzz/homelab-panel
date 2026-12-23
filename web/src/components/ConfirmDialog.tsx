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
  if (!service || !action) return null;

  const isDestructive = action === 'stop';
  const label = translateActionLabel(action);

  const description =
    action === 'stop'
      ? `O container "${service.name}" será parado e ficará indisponível até ser iniciado novamente.`
      : action === 'restart'
        ? `O container "${service.name}" será reiniciado e pode ficar fora do ar por alguns segundos.`
        : `O container "${service.name}" será iniciado.`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-title"
    >
      <div className="w-full max-w-md rounded-xl border border-zinc-800 bg-[#0d0e12] p-6 shadow-2xl">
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
              Confirmar: {label} {service.displayName}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{description}</p>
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
            className="rounded-lg border border-zinc-800 px-4 py-2 text-sm font-medium text-zinc-300 transition hover:bg-zinc-900 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`rounded-lg px-4 py-2 text-sm font-medium text-white transition disabled:opacity-50 ${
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
