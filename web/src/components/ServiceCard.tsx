import type { ServiceActionKind, ServiceStatusDto } from '../types';
import { formatBytes, formatPercent, formatUptime, translateServiceState } from '../lib/format';
import { IconExternal, IconPlay, IconPower, IconRefresh, IconTerminal } from './Icons';

interface ServiceCardProps {
  service: ServiceStatusDto;
  onAction: (service: ServiceStatusDto, action: ServiceActionKind) => void;
  onOpenLogs: (serviceName: string) => void;
}

export function ServiceCard({ service, onAction, onOpenLogs }: ServiceCardProps) {
  const isMissing = service.state === 'missing';
  const statusColor = service.running
    ? 'bg-emerald-500'
    : isMissing
      ? 'bg-red-500'
      : 'bg-amber-500';

  const statusTextColor = service.running
    ? 'text-emerald-400'
    : isMissing
      ? 'text-red-400'
      : 'text-amber-400';

  const hostLabel = service.internalUrl?.replace(/^https?:\/\//, '') ?? 'sem link externo';

  return (
    <article className="flex flex-col justify-between rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-5 transition hover:border-zinc-700/80">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-zinc-100">{service.displayName}</h3>
            <p className="mt-0.5 truncate font-mono text-xs text-zinc-500">{service.name}</p>
          </div>
          <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-950/80 px-2.5 py-0.5 text-xs font-medium ${statusTextColor}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${statusColor}`} />
            {translateServiceState(service)}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 border-y border-zinc-800/70 py-3.5">
          <div>
            <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-zinc-500">
              <span>CPU</span>
              <span className="tabular-nums font-medium text-zinc-200">{formatPercent(service.cpuPercent)}</span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
              <div
                className="h-full rounded-full bg-red-600 transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, service.cpuPercent))}%` }}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-zinc-500">
              <span>RAM</span>
              <span className="tabular-nums font-medium text-zinc-200">{formatPercent(service.memoryPercent)}</span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
              <div
                className="h-full rounded-full bg-zinc-300 transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(0, service.memoryPercent))}%` }}
              />
            </div>
          </div>
        </div>

        <dl className="mt-3 flex items-center justify-between text-xs text-zinc-400">
          <div>
            <dt className="sr-only">Memória usada</dt>
            <dd className="tabular-nums">
              {formatBytes(service.memoryUsageBytes)}
              {service.memoryLimitBytes > 0 && (
                <span className="text-zinc-600"> / {formatBytes(service.memoryLimitBytes)}</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="sr-only">Tempo ligado</dt>
            <dd className="tabular-nums text-zinc-500">
              {service.running ? `Up ${formatUptime(service.uptimeSeconds)}` : service.status}
            </dd>
          </div>
        </dl>

        <p className="mt-2 truncate font-mono text-[11px] text-zinc-500">{hostLabel}</p>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-1.5 pt-2">
        {service.internalUrl && (
          <a
            href={service.internalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/60 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-900"
          >
            <IconExternal className="h-3.5 w-3.5" />
            Abrir
          </a>
        )}

        <button
          type="button"
          onClick={() => onAction(service, 'restart')}
          disabled={isMissing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/60 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-900 disabled:opacity-40"
        >
          <IconRefresh className="h-3.5 w-3.5" />
          Reiniciar
        </button>

        {service.running ? (
          <button
            type="button"
            onClick={() => onAction(service, 'stop')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-900/50 bg-red-950/20 px-2.5 py-1.5 text-xs font-medium text-red-400 transition hover:border-red-800 hover:bg-red-950/40"
          >
            <IconPower className="h-3.5 w-3.5" />
            Parar
          </button>
        ) : (
          <button
            type="button"
            disabled={isMissing}
            onClick={() => onAction(service, 'start')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-100 transition hover:bg-zinc-800 disabled:opacity-40"
          >
            <IconPlay className="h-3.5 w-3.5" />
            Iniciar
          </button>
        )}

        <button
          type="button"
          onClick={() => onOpenLogs(service.name)}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-transparent px-2.5 py-1.5 text-xs font-medium text-zinc-400 transition hover:border-zinc-800 hover:bg-zinc-900 hover:text-zinc-200"
        >
          <IconTerminal className="h-3.5 w-3.5" />
          Logs
        </button>
      </div>
    </article>
  );
}
