import { useCallback, useEffect, useMemo, useState, type ComponentType, type SVGProps } from 'react';
import { ApiError, api } from './lib/api';
import {
  buildAlerts,
  formatBytes,
  formatDateTime,
  formatPercent,
  formatRate,
  formatUptime,
  getLoadLevel,
  translateAuditAction,
} from './lib/format';
import type {
  AuditLogDto,
  AuthUserDto,
  NavSection,
  PanelEventSnapshot,
  ServiceActionKind,
  ServiceStatusDto,
  SystemMetricsSnapshot,
} from './types';
import { ConfirmDialog } from './components/ConfirmDialog';
import {
  IconAlert,
  IconFolder,
  IconGrid,
  IconHardDrive,
  IconLogout,
  IconNetwork,
  IconServer,
  IconSettings,
  IconTerminal,
} from './components/Icons';
import { LoginView } from './components/LoginView';
import { LogsView } from './components/LogsView';
import { FilesView, NetworkView } from './components/SecondaryViews';
import { ServiceCard } from './components/ServiceCard';
import { SettingsView } from './components/SettingsView';
import { Sparkline } from './components/Sparkline';

const NAV_ITEMS: { id: NavSection; label: string; icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { id: 'overview', label: 'Visão geral', icon: IconGrid },
  { id: 'services', label: 'Serviços', icon: IconServer },
  { id: 'logs', label: 'Logs', icon: IconTerminal },
  { id: 'files', label: 'Arquivos', icon: IconFolder },
  { id: 'network', label: 'Rede', icon: IconNetwork },
  { id: 'settings', label: 'Configurações', icon: IconSettings },
];

const MAX_HISTORY_POINTS = 24;

function MetricSkeleton({ className = 'h-7 w-16' }: { className?: string }) {
  return <span aria-hidden="true" className={`inline-block animate-pulse rounded bg-zinc-800/80 ${className}`} />;
}

function PercentValue({ value }: { value: number }) {
  const formatted = formatPercent(value);
  return (
    <>
      {formatted.slice(0, -1)}
      <span className="text-sm font-medium text-zinc-400">%</span>
    </>
  );
}

function ServiceSkeleton() {
  return (
    <div aria-hidden="true" className="rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-5">
      <div className="flex items-center gap-3">
        <MetricSkeleton className="h-9 w-9" />
        <div className="space-y-2">
          <MetricSkeleton className="h-4 w-28" />
          <MetricSkeleton className="h-3 w-20" />
        </div>
      </div>
      <div className="mt-6 space-y-3">
        <MetricSkeleton className="h-1 w-full" />
        <MetricSkeleton className="h-1 w-full" />
      </div>
    </div>
  );
}

export default function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [section, setSection] = useState<NavSection>('overview');

  const [system, setSystem] = useState<SystemMetricsSnapshot | null>(null);
  const [services, setServices] = useState<ServiceStatusDto[]>([]);
  const [audit, setAudit] = useState<AuditLogDto[]>([]);
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [memHistory, setMemHistory] = useState<number[]>([]);
  const [networkHistory, setNetworkHistory] = useState<number[]>([]);
  const [streamStatus, setStreamStatus] = useState<'connecting' | 'live' | 'reconnecting'>('connecting');

  const [logService, setLogService] = useState('uptime-kuma');
  const [serviceFilter, setServiceFilter] = useState<'all' | 'running' | 'stopped'>('all');

  const [pendingAction, setPendingAction] = useState<{
    service: ServiceStatusDto;
    action: ServiceActionKind;
  } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const showToast = useCallback((kind: 'ok' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((current) => (current?.text === text ? null : current));
    }, 4500);
  }, []);

  const loadAudit = useCallback(async () => {
    try {
      const entries = await api.audit(12);
      setAudit(entries);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
      }
    }
  }, []);

  // Checa sessão existente no boot
  useEffect(() => {
    let active = true;
    api
      .me()
      .then((me) => {
        if (active) setUser(me);
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Carrega dados iniciais + assina SSE enquanto autenticado
  useEffect(() => {
    if (!user) return;

    void loadAudit();
    setStreamStatus('connecting');

    const source = new EventSource('/api/events', { withCredentials: true });

    const onMetrics = (event: MessageEvent<string>) => {
      try {
        const snapshot = JSON.parse(event.data) as PanelEventSnapshot;
        setSystem(snapshot.system);
        setServices(snapshot.services);
        setCpuHistory((prev) => [...prev.slice(-(MAX_HISTORY_POINTS - 1)), snapshot.system.cpuPercent]);
        setMemHistory((prev) => [...prev.slice(-(MAX_HISTORY_POINTS - 1)), snapshot.system.memoryUsedPercent]);
        setNetworkHistory((prev) => [
          ...prev.slice(-(MAX_HISTORY_POINTS - 1)),
          snapshot.system.networkRxBytesPerSec + snapshot.system.networkTxBytesPerSec,
        ]);
        setStreamStatus('live');
      } catch {
        // ignora evento malformado
      }
    };

    source.addEventListener('metrics', onMetrics as EventListener);
    source.onopen = () => setStreamStatus('live');
    source.onerror = () => {
      setStreamStatus('reconnecting');
      // Confirma se a sessão ainda é válida
      api.me().catch((err) => {
        if (err instanceof ApiError && err.status === 401) {
          source.close();
          setUser(null);
        }
      });
    };

    return () => {
      source.removeEventListener('metrics', onMetrics as EventListener);
      source.close();
    };
  }, [user, loadAudit]);

  const handleLogout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // mesmo em erro de rede, limpa sessão local
    }
    setUser(null);
    setSystem(null);
    setServices([]);
    setAudit([]);
    setCpuHistory([]);
    setMemHistory([]);
    setNetworkHistory([]);
  }, []);

  const handleConfirmAction = useCallback(async () => {
    if (!pendingAction) return;
    setActionBusy(true);
    try {
      const result = await api.serviceAction(pendingAction.service.name, pendingAction.action);
      setServices((prev) =>
        prev.map((item) => (item.name === result.service.name ? result.service : item)),
      );
      showToast('ok', result.message);
      void loadAudit();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
      } else {
        showToast('error', err instanceof ApiError ? err.message : 'Falha ao executar ação no serviço.');
        void loadAudit();
      }
    } finally {
      setActionBusy(false);
      setPendingAction(null);
    }
  }, [pendingAction, showToast, loadAudit]);

  const handleOpenLogs = useCallback((name: string) => {
    setLogService(name);
    setSection('logs');
  }, []);

  const runningCount = useMemo(() => services.filter((s) => s.running).length, [services]);
  const alerts = useMemo(() => buildAlerts(system, services, user), [system, services, user]);
  const filteredServices = useMemo(() => {
    if (serviceFilter === 'running') return services.filter((s) => s.running);
    if (serviceFilter === 'stopped') return services.filter((s) => !s.running);
    return services;
  }, [services, serviceFilter]);

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0a0a0b] text-sm text-zinc-500">
        Carregando painel…
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        onSuccess={(authenticated) => {
          setUser(authenticated);
          setSection('overview');
        }}
      />
    );
  }

  const allHealthy = services.length > 0 && runningCount === services.length;

  return (
    <div className="min-h-screen bg-[#0a0a0b] text-zinc-100">
      {/* Barra superior */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-[#0a0a0b]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <img src="/logo-512.png" alt="" className="h-9 w-9 rounded-lg" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold tracking-tight text-zinc-100">Homelab Panel</h1>
                {system?.source === 'mock' && (
                  <span className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                    mock
                  </span>
                )}
              </div>
              <p className="text-[11px] text-zinc-500">
                Positivo Smash · Debian 13 ·{' '}
                <span
                  role="status"
                  className={`inline-flex items-center gap-1.5 ${streamStatus === 'live' ? 'text-emerald-400' : 'text-amber-400'}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${streamStatus === 'live' ? 'animate-pulse bg-emerald-500' : 'bg-amber-500'}`} />
                  {streamStatus === 'live' ? 'Ao vivo' : streamStatus === 'connecting' ? 'Conectando…' : 'Reconectando…'}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`hidden items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium sm:inline-flex ${
                allHealthy
                  ? 'border-zinc-800 bg-zinc-950 text-zinc-200'
                  : services.length === 0
                    ? 'border-zinc-800 bg-zinc-950 text-zinc-400'
                    : 'border-red-900/60 bg-red-950/30 text-red-300'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${services.length === 0 ? 'bg-zinc-500' : allHealthy ? 'bg-emerald-500' : 'bg-red-500'}`} />
              {services.length > 0 ? `${runningCount}/${services.length} ativos` : system ? 'Sem serviços' : 'Carregando…'}
            </span>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-900"
            >
              <IconLogout className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          </div>
        </div>

        {/* Navegação */}
        <nav className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 pb-2 sm:px-6" aria-label="Seções">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'border border-red-900/60 bg-red-950/30 text-zinc-100'
                    : 'border border-transparent text-zinc-400 hover:bg-zinc-900/80 hover:text-zinc-200'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-red-500' : 'text-zinc-500'}`} />
                {label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {user.mustChangePassword && section !== 'settings' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-900/60 bg-amber-950/25 px-4 py-3 text-sm text-amber-200">
            <div className="flex items-center gap-2.5">
              <IconAlert className="h-4 w-4 shrink-0 text-amber-400" />
              <span>A senha inicial do administrador ainda está ativa. Troque agora em Configurações.</span>
            </div>
            <button
              type="button"
              onClick={() => setSection('settings')}
              className="rounded-lg border border-amber-800/70 bg-amber-950/50 px-3 py-1 text-xs font-medium text-amber-100 hover:bg-amber-900/50"
            >
              Ir para Configurações
            </button>
          </div>
        )}

        {/* Visão geral */}
        {section === 'overview' && (
          <>
            {/* Cabeçalho de métricas */}
            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6" aria-busy={!system}>
              <div className="rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-4">
                <p className="text-[11px] uppercase tracking-wider text-zinc-400">CPU</p>
                <p className="mt-1 tabular-nums text-2xl font-semibold text-zinc-100">
                  {system ? <PercentValue value={system.cpuPercent} /> : <MetricSkeleton />}
                </p>
                <div className="mt-2">
                  <Sparkline
                    values={cpuHistory}
                    max={100}
                    accent={
                      getLoadLevel(system?.cpuPercent ?? 0) === 'critical'
                        ? '#ef4444'
                        : getLoadLevel(system?.cpuPercent ?? 0) === 'warning'
                          ? '#f59e0b'
                          : '#a1a1aa'
                    }
                  />
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-4">
                <p className="text-[11px] uppercase tracking-wider text-zinc-400">Memória RAM</p>
                <p className="mt-1 tabular-nums text-2xl font-semibold text-zinc-100">
                  {system ? <PercentValue value={system.memoryUsedPercent} /> : <MetricSkeleton />}
                </p>
                <p className="mt-0.5 tabular-nums text-[11px] text-zinc-400">
                  {system ? `${formatBytes(system.memoryUsedBytes)} / ${formatBytes(system.memoryTotalBytes)}` : <MetricSkeleton className="h-3 w-24" />}
                </p>
                <div className="mt-1">
                  <Sparkline
                    values={memHistory}
                    max={100}
                    accent={system && system.memoryUsedPercent > 90 ? '#ef4444' : system && system.memoryUsedPercent >= 85 ? '#f59e0b' : '#a1a1aa'}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-4">
                <p className="text-[11px] uppercase tracking-wider text-zinc-400">Disco sistema</p>
                <p className="mt-1 tabular-nums text-2xl font-semibold text-zinc-100">
                  {system ? system.systemDisk.available ? <PercentValue value={system.systemDisk.usedPercent} /> : '—' : <MetricSkeleton />}
                </p>
                <p className="mt-1 tabular-nums text-[11px] text-zinc-400">
                  {system?.systemDisk.available
                    ? `${formatBytes(system.systemDisk.freeBytes)} livres`
                    : system ? 'Indisponível' : <MetricSkeleton className="h-3 w-20" />}
                </p>
              </div>

              <div className="rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-4">
                <p className="text-[11px] uppercase tracking-wider text-zinc-400">HD externo</p>
                <p className="mt-1 tabular-nums text-2xl font-semibold text-zinc-100">
                  {system ? system.externalDisk.available ? <PercentValue value={system.externalDisk.usedPercent} /> : '—' : <MetricSkeleton />}
                </p>
                <p className="mt-1 tabular-nums text-[11px] text-zinc-400">
                  {system?.externalDisk.available
                    ? `${formatBytes(system.externalDisk.freeBytes)} livres`
                    : system ? '/mnt/homelab' : <MetricSkeleton className="h-3 w-24" />}
                </p>
              </div>

              <div className="rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-4">
                <p className="text-[11px] uppercase tracking-wider text-zinc-400">Uptime</p>
                <p className="mt-1 tabular-nums text-2xl font-semibold text-zinc-100">
                  {system ? formatUptime(system.uptimeSeconds) : <MetricSkeleton className="w-24" />}
                </p>
                <p className="mt-1 text-[11px] text-zinc-400">Sem reinicialização</p>
              </div>

              <div className="rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-4">
                <p className="text-[11px] uppercase tracking-wider text-zinc-400">Rede</p>
                <p className="mt-1 tabular-nums text-sm font-semibold text-zinc-100">
                  ↓ {system ? formatRate(system.networkRxBytesPerSec) : <MetricSkeleton className="inline-block h-4 w-16 align-middle" />}
                </p>
                <p className="mt-0.5 tabular-nums text-sm font-medium text-zinc-400">
                  ↑ {system ? formatRate(system.networkTxBytesPerSec) : <MetricSkeleton className="inline-block h-4 w-16 align-middle" />}
                </p>
                <div className="mt-1">
                  <Sparkline values={networkHistory} accent="#a1a1aa" />
                </div>
                <p className="mt-1 text-[11px] text-zinc-500">Via Tailscale</p>
              </div>
            </section>

            {/* Cards dos 6 serviços */}
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-200">Serviços do homelab</h2>
                <span className="tabular-nums text-xs text-zinc-500">
                  {runningCount} de {services.length || 6} em execução
                </span>
              </div>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {services.length > 0 ? services.map((service) => (
                  <ServiceCard
                    key={service.name}
                    service={service}
                    onAction={(svc, action) => setPendingAction({ service: svc, action })}
                    onOpenLogs={handleOpenLogs}
                  />
                )) : system ? (
                  <p className="col-span-full rounded-xl border border-dashed border-zinc-800 bg-[#0d0e12] px-5 py-8 text-center text-sm text-zinc-400">
                    Nenhum serviço foi informado pelo monitoramento.
                  </p>
                ) : (
                  Array.from({ length: 3 }, (_, index) => (
                    <ServiceSkeleton key={index} />
                  ))
                )}
              </div>
            </section>

            {/* Alertas, Backup e Auditoria */}
            <section className="grid gap-4 lg:grid-cols-3">
              {/* Alertas */}
              <div className="rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-5">
                <div className="mb-3 flex items-center gap-2">
                  <IconAlert className="h-4 w-4 text-red-500" />
                  <h2 className="text-sm font-semibold text-zinc-100">Alertas recentes</h2>
                </div>
                {alerts.length === 0 ? (
                  <p className="text-sm text-zinc-500">Tudo operando dentro do esperado.</p>
                ) : (
                  <ul className="space-y-2.5">
                    {alerts.map((alert) => (
                      <li
                        key={alert.id}
                        className={`rounded-lg border px-3 py-2.5 text-xs ${
                          alert.severity === 'critical'
                            ? 'border-red-900/60 bg-red-950/25 text-red-200'
                            : 'border-amber-900/50 bg-amber-950/20 text-amber-200'
                        }`}
                      >
                        <p className="font-medium">{alert.title}</p>
                        <p className="mt-0.5 text-zinc-400">{alert.detail}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Backup diário */}
              <div className="rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-5">
                <div className="mb-3 flex items-center gap-2">
                  <IconHardDrive className="h-4 w-4 text-zinc-400" />
                  <h2 className="text-sm font-semibold text-zinc-100">Backup diário</h2>
                </div>
                <p className="text-sm text-zinc-300">Aguardando integração com o timer de backup.</p>
                <p className="mt-2 text-xs leading-relaxed text-zinc-500">
                  Assim que a rotina diária do homelab gravar um arquivo de status em{' '}
                  <span className="font-mono text-zinc-400">/mnt/homelab</span>, o último resultado aparecerá aqui.
                </p>
              </div>

              {/* Histórico de ações */}
              <div className="rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-5">
                <h2 className="mb-3 text-sm font-semibold text-zinc-100">Histórico de ações</h2>
                {audit.length === 0 ? (
                  <p className="text-sm text-zinc-500">Nenhuma ação registrada ainda.</p>
                ) : (
                  <ul className="max-h-60 space-y-2 overflow-y-auto pr-1">
                    {audit.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-start justify-between gap-2 border-b border-zinc-800/60 pb-2 text-xs last:border-b-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-zinc-200">
                            {translateAuditAction(item.action)}
                            {item.target ? <span className="font-mono text-zinc-400"> · {item.target}</span> : null}
                          </p>
                          <p className="mt-0.5 text-zinc-500">
                            {item.actor} · {formatDateTime(item.createdAtUtc)}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium uppercase ${
                            item.result === 'success'
                              ? 'bg-emerald-950/60 text-emerald-400'
                              : 'bg-red-950/60 text-red-400'
                          }`}
                        >
                          {item.result === 'success' ? 'ok' : item.result}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </>
        )}

        {/* Serviços */}
        {section === 'services' && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-zinc-200">Todos os serviços gerenciados</h2>
              <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#0d0e12] p-1 text-xs">
                {(
                  [
                    ['all', 'Todos'],
                    ['running', 'Ativos'],
                    ['stopped', 'Parados'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setServiceFilter(key)}
                    className={`rounded-md px-3 py-1 transition ${
                      serviceFilter === key ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filteredServices.length > 0 ? filteredServices.map((service) => (
                <ServiceCard
                  key={service.name}
                  service={service}
                  onAction={(svc, action) => setPendingAction({ service: svc, action })}
                  onOpenLogs={handleOpenLogs}
                />
              )) : (
                <p className="col-span-full rounded-xl border border-dashed border-zinc-800 bg-[#0d0e12] px-5 py-8 text-center text-sm text-zinc-400">
                  {services.length === 0 ? 'Aguardando dados dos serviços…' : 'Nenhum serviço nesta categoria.'}
                </p>
              )}
            </div>
          </section>
        )}

        {/* Logs */}
        {section === 'logs' && (
          <LogsView
            services={services}
            selectedService={logService}
            onSelectService={setLogService}
          />
        )}

        {/* Arquivos */}
        {section === 'files' && <FilesView system={system} />}

        {/* Rede */}
        {section === 'network' && <NetworkView system={system} services={services} />}

        {/* Configurações */}
        {section === 'settings' && (
          <SettingsView
            user={user}
            sourceMode={system?.source ?? 'mock'}
            onUserUpdated={setUser}
            onLogout={() => void handleLogout()}
          />
        )}
      </main>

      <ConfirmDialog
        service={pendingAction?.service ?? null}
        action={pendingAction?.action ?? null}
        busy={actionBusy}
        onConfirm={() => void handleConfirmAction()}
        onCancel={() => setPendingAction(null)}
      />

      {toast && (
        <div
          className={`fixed right-4 bottom-4 z-50 rounded-xl border px-4 py-3 text-sm shadow-xl ${
            toast.kind === 'ok'
              ? 'border-zinc-700 bg-[#13151b] text-zinc-100'
              : 'border-red-900/70 bg-red-950/90 text-red-100'
          }`}
          role="status"
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
