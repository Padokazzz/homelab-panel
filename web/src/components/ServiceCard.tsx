import { useState } from 'react';
import type { ServiceActionKind, ServiceStatusDto } from '../types';
import { formatBytes, formatPercent, formatUptime, getLoadLevel, translateServiceState } from '../lib/format';
import {
  IconChevronDown,
  IconContainer,
  IconExternal,
  IconFolder,
  IconPlay,
  IconPower,
  IconProxy,
  IconPulse,
  IconRefresh,
  IconServer,
  IconShield,
  IconTerminal,
} from './Icons';

interface ServiceCardProps {
  service: ServiceStatusDto;
  onAction: (service: ServiceStatusDto, action: ServiceActionKind) => void;
  onOpenLogs: (serviceName: string) => void;
  busyAction?: ServiceActionKind | null;
  index?: number;
}

export function ServiceCard({
  service,
  onAction,
  onOpenLogs,
  busyAction = null,
  index = 0,
}: ServiceCardProps) {
  const [expanded, setExpanded] = useState(false);
  const isMissing = service.state === 'missing';
  const statusColor = busyAction
    ? 'bg-amber-400'
    : service.running
      ? 'bg-emerald-500'
      : isMissing
        ? 'bg-red-500'
        : 'bg-amber-500';
  const statusTextColor = service.running && !busyAction
    ? 'text-emerald-400'
    : isMissing
      ? 'text-red-400'
      : 'text-amber-400';
  const cpuLevel = getLoadLevel(service.cpuPercent);
  const cpuBarColor =
    cpuLevel === 'critical' ? 'bg-red-500' : cpuLevel === 'warning' ? 'bg-amber-500' : 'bg-zinc-400';
  const memoryBarColor =
    service.memoryPercent > 90 ? 'bg-red-500' : service.memoryPercent >= 85 ? 'bg-amber-500' : 'bg-zinc-300';
  const ServiceIcon =
    {
      'uptime-kuma': IconPulse,
      adguardhome: IconShield,
      'nginx-proxy-manager': IconProxy,
      portainer: IconContainer,
      samba: IconFolder,
    }[service.name] ?? IconServer;
  const statusText = busyAction
    ? busyAction === 'restart'
      ? 'Reiniciando…'
      : busyAction === 'stop'
        ? 'Parando…'
        : 'Iniciando…'
    : translateServiceState(service);
  const progressWidth = (value: number) => `${Math.min(100, Math.max(0, value))}%`;

  return (
    <article
      className="service-card card-enter min-w-0 rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#15151a] to-[#0d0e12] p-4 shadow-[0_12px_35px_-24px_rgba(0,0,0,0.9)] transition duration-200 hover:border-white/[0.14] sm:p-5"
      style={{ animationDelay: `${Math.min(index, 6) * 55}ms` }}
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={`${expanded ? 'Recolher' : 'Expandir'} detalhes de ${service.displayName}`}
        onClick={() => setExpanded((value) => !value)}
        className="flex min-h-11 w-full items-center gap-3 rounded-xl text-left active:scale-[0.99]"
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-red-900/30 bg-red-950/20 text-red-300">
          <ServiceIcon className="h-5 w-5" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-zinc-100">{service.displayName}</span>
          <span className="mt-0.5 block truncate font-mono text-xs text-zinc-400">{service.name}</span>
        </span>
        <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border border-white/[0.08] bg-black/30 px-2.5 py-1 text-[11px] font-medium ${statusTextColor}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${busyAction ? 'animate-pulse' : ''} ${statusColor}`} />
          {statusText}
        </span>
        <IconChevronDown className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      <div className="mt-4 grid min-w-0 grid-cols-2 gap-3 border-y border-white/[0.07] py-3.5">
        <div>
          <div className="flex items-center justify-between gap-2 text-[11px] uppercase tracking-wider text-zinc-400">
            <span>CPU</span>
            <span className="tabular-nums font-medium text-zinc-200">{formatPercent(service.cpuPercent)}</span>
          </div>
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-zinc-900">
            <div
              className={`h-full rounded-full transition-[width] duration-500 ${cpuBarColor}`}
              style={{ width: progressWidth(service.cpuPercent) }}
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 text-[11px] uppercase tracking-wider text-zinc-400">
            <span>RAM</span>
            <span className="tabular-nums font-medium text-zinc-200">{formatPercent(service.memoryPercent)}</span>
          </div>
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-zinc-900">
            <div
              className={`h-full rounded-full transition-[width] duration-500 ${memoryBarColor}`}
              style={{ width: progressWidth(service.memoryPercent) }}
            />
          </div>
        </div>
      </div>

      {expanded && (
        <div className="card-details mt-4 grid grid-cols-2 gap-3 rounded-xl border border-white/[0.06] bg-black/20 p-3 text-xs">
          <div>
            <p className="text-zinc-500">Tempo ativo</p>
            <p className="mt-1 tabular-nums text-zinc-200">
              {service.running ? formatUptime(service.uptimeSeconds) : 'Parado'}
            </p>
          </div>
          <div>
            <p className="text-zinc-500">Memória usada</p>
            <p className="mt-1 tabular-nums text-zinc-200">
              {formatBytes(service.memoryUsageBytes)}
              {service.memoryLimitBytes > 0 && ` / ${formatBytes(service.memoryLimitBytes)}`}
            </p>
          </div>
          <div className="col-span-2 min-w-0">
            <p className="text-zinc-500">Acesso interno</p>
            <p className="mt-1 truncate font-mono text-zinc-200">
              {service.internalUrl ?? 'Sem link interno configurado'}
            </p>
          </div>
        </div>
      )}

      {expanded && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {service.internalUrl && (
            <a
              href={service.internalUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Abrir ${service.displayName}`}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.07] active:scale-[0.98]"
            >
              <IconExternal className="h-4 w-4" aria-hidden="true" />
              Abrir
            </a>
          )}

          <button
            type="button"
            onClick={() => onAction(service, 'restart')}
            disabled={isMissing || busyAction !== null}
            aria-label={`Reiniciar ${service.displayName}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.07] active:scale-[0.98] disabled:opacity-40"
          >
            <IconRefresh className={`h-4 w-4 ${busyAction === 'restart' ? 'animate-spin' : ''}`} aria-hidden="true" />
            Reiniciar
          </button>

          {service.running ? (
            <button
              type="button"
              onClick={() => onAction(service, 'stop')}
              disabled={busyAction !== null}
              aria-label={`Parar ${service.displayName}`}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-transparent bg-transparent px-3 text-xs font-medium text-zinc-400 transition hover:border-red-900/50 hover:bg-red-950/30 hover:text-red-300 active:scale-[0.98] disabled:opacity-40"
            >
              <IconPower className="h-4 w-4" aria-hidden="true" />
              Parar
            </button>
          ) : (
            <button
              type="button"
              disabled={isMissing || busyAction !== null}
              onClick={() => onAction(service, 'start')}
              aria-label={`Iniciar ${service.displayName}`}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/[0.09] bg-white/[0.03] px-3 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.07] active:scale-[0.98] disabled:opacity-40"
            >
              <IconPlay className="h-4 w-4" aria-hidden="true" />
              Iniciar
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenLogs(service.name)}
            aria-label={`Abrir logs de ${service.displayName}`}
            className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-xs font-medium text-zinc-400 transition hover:bg-white/[0.05] hover:text-zinc-200 active:scale-[0.98]"
          >
            <IconTerminal className="h-4 w-4" aria-hidden="true" />
            Logs
          </button>
        </div>
      )}
    </article>
  );
}

export function PanelServiceCard({ index = 0 }: { index?: number }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <article
      className="service-card card-enter min-w-0 rounded-2xl border border-emerald-500/15 bg-gradient-to-br from-[#151a18] to-[#0d0e12] p-4 shadow-[0_12px_35px_-24px_rgba(0,0,0,0.9)] sm:p-5"
      style={{ animationDelay: `${Math.min(index, 6) * 55}ms` }}
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={`${expanded ? 'Recolher' : 'Expandir'} detalhes do Homelab Panel`}
        onClick={() => setExpanded((value) => !value)}
        className="flex min-h-11 w-full items-center gap-3 rounded-xl text-left active:scale-[0.99]"
      >
        <img src="/logo-512.png" alt="" className="h-11 w-11 rounded-xl" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-zinc-100">Homelab Panel</span>
          <span className="mt-0.5 block truncate text-xs text-zinc-400">Serviço do sistema</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/[0.06] px-2.5 py-1 text-[11px] font-medium text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
          Ativo
        </span>
        <IconChevronDown className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>

      {expanded && (
        <div className="card-details mt-4 grid grid-cols-2 gap-3 rounded-xl border border-white/[0.06] bg-black/20 p-3 text-xs">
          <div>
            <p className="text-zinc-500">Conexão</p>
            <p className="mt-1 text-zinc-200">Autenticada · SSE</p>
          </div>
          <div>
            <p className="text-zinc-500">Controle</p>
            <p className="mt-1 text-zinc-200">Sem ações Docker próprias</p>
          </div>
        </div>
      )}
    </article>
  );
}
