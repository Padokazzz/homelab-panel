import { formatBytes, formatPercent, formatRate } from '../lib/format';
import type { DiskUsageSnapshot, ServiceStatusDto, SystemMetricsSnapshot } from '../types';
import { IconExternal, IconHardDrive, IconNetwork } from './Icons';

function DiskCard({ title, disk }: { title: string; disk: DiskUsageSnapshot }) {
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#15151a] to-[#0d0e12] p-5 sm:p-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <IconHardDrive className="h-5 w-5 text-zinc-400" />
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
            <p className="font-mono text-xs text-zinc-500">{disk.path}</p>
          </div>
        </div>
        <span className="tabular-nums text-lg font-semibold text-zinc-100">
          {disk.available ? formatPercent(disk.usedPercent) : '—'}
        </span>
      </div>

      {disk.available ? (
        <>
          <div className="mt-4 h-1 w-full overflow-hidden rounded-full bg-zinc-900">
            <div
              className={`h-full rounded-full transition-all ${
                disk.usedPercent > 90 ? 'bg-red-500' : disk.usedPercent >= 85 ? 'bg-amber-500' : 'bg-zinc-400'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, disk.usedPercent))}%` }}
            />
          </div>
          <dl className="mt-4 grid grid-cols-3 gap-3 text-xs">
            <div>
              <dt className="text-zinc-500">Usado</dt>
              <dd className="mt-0.5 tabular-nums font-medium text-zinc-200">{formatBytes(disk.usedBytes)}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">Livre</dt>
              <dd className="mt-0.5 tabular-nums font-medium text-zinc-200">{formatBytes(disk.freeBytes)}</dd>
            </div>
            <div>
              <dt className="text-zinc-500">Total</dt>
              <dd className="mt-0.5 tabular-nums font-medium text-zinc-200">{formatBytes(disk.totalBytes)}</dd>
            </div>
          </dl>
        </>
      ) : (
        <p className="mt-4 text-sm text-zinc-500">Volume não disponível neste ambiente.</p>
      )}
    </div>
  );
}

export function FilesView({ system }: { system: SystemMetricsSnapshot | null }) {
  return (
    <section className="space-y-5">
      <div className="grid gap-5 md:grid-cols-2">
        {system && (
          <>
            <DiskCard title="Disco do sistema" disk={system.systemDisk} />
            <DiskCard title="HD externo (homelab)" disk={system.externalDisk} />
          </>
        )}
      </div>

      <div className="rounded-2xl border border-white/[0.08] bg-[#0d0e12] p-5 text-sm text-zinc-400">
        Por segurança, o painel não permite navegar nem alterar arquivos arbitrários do host.
        O acesso a arquivos compartilhados continua sendo feito diretamente pelo serviço <span className="font-mono text-zinc-200">samba</span> na rede privada.
      </div>
    </section>
  );
}

export function NetworkView({
  system,
  services,
}: {
  system: SystemMetricsSnapshot | null;
  services: ServiceStatusDto[];
}) {
  const linkedServices = services.filter((s) => Boolean(s.internalUrl));

  return (
    <section className="space-y-5">
      {system && (
        <div className="grid min-w-0 grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-5">
            <p className="text-xs uppercase tracking-wider text-zinc-500">Download atual</p>
            <p className="mt-2 tabular-nums text-xl font-semibold text-zinc-100">
              {formatRate(system.networkRxBytesPerSec)}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-5">
            <p className="text-xs uppercase tracking-wider text-zinc-500">Upload atual</p>
            <p className="mt-2 tabular-nums text-xl font-semibold text-zinc-100">
              {formatRate(system.networkTxBytesPerSec)}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-5">
            <p className="text-xs uppercase tracking-wider text-zinc-500">Total recebido</p>
            <p className="mt-2 tabular-nums text-xl font-semibold text-zinc-100">
              {formatBytes(system.networkRxBytes)}
            </p>
          </div>
          <div className="rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-5">
            <p className="text-xs uppercase tracking-wider text-zinc-500">Total enviado</p>
            <p className="mt-2 tabular-nums text-xl font-semibold text-zinc-100">
              {formatBytes(system.networkTxBytes)}
            </p>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-white/[0.08] bg-[#0d0e12] p-5">
        <div className="mb-4 flex items-center gap-2">
          <IconNetwork className="h-4 w-4 text-zinc-400" />
          <h2 className="text-sm font-semibold text-zinc-100">Endereços internos (.home.arpa)</h2>
        </div>

        <div className="divide-y divide-zinc-800/70">
          {linkedServices.length > 0 ? linkedServices.map((service) => (
            <div key={service.name} className="flex min-w-0 items-center justify-between gap-3 py-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium text-zinc-200">{service.displayName}</p>
                <p className="truncate font-mono text-xs text-zinc-500">{service.internalUrl}</p>
              </div>
              <a
                href={service.internalUrl!}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Abrir ${service.displayName}`}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-zinc-800 px-3 text-xs text-zinc-300 transition hover:bg-zinc-900 active:scale-[0.98]"
              >
                <IconExternal className="h-3.5 w-3.5" />
                Abrir
              </a>
            </div>
          )) : (
            <p className="py-6 text-sm text-zinc-400">Nenhum serviço possui endereço web interno configurado.</p>
          )}
        </div>
      </div>
    </section>
  );
}
