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
import { appendMetricHistory, type MetricHistoryPoint } from './lib/metricHistory';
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
  IconMore,
  IconServer,
  IconSettings,
  IconTerminal,
} from './components/Icons';
import { LoginView } from './components/LoginView';
import { LogsView } from './components/LogsView';
import { FilesView, NetworkView } from './components/SecondaryViews';
import { PanelServiceCard, ServiceCard } from './components/ServiceCard';
import { SettingsView } from './components/SettingsView';
import { MetricHistoryChart } from './components/MetricHistoryChart';

const NAV_ITEMS: { id: NavSection; label: string; icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { id: 'overview', label: 'Visão geral', icon: IconGrid },
  { id: 'services', label: 'Serviços', icon: IconServer },
  { id: 'logs', label: 'Logs', icon: IconTerminal },
  { id: 'files', label: 'Arquivos', icon: IconFolder },
  { id: 'network', label: 'Rede', icon: IconNetwork },
  { id: 'settings', label: 'Configurações', icon: IconSettings },
];

function MetricSkeleton({ className = 'h-7 w-16' }: { className?: string }) {
  return <span aria-hidden="true" className={`inline-block animate-pulse rounded bg-zinc-800/80 ${className}`} />;
}

function MemoryRing({ percent }: { percent: number }) {
  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  const normalized = Math.min(100, Math.max(0, percent));
  const strokeColor = percent > 90 ? '#ef4444' : percent >= 85 ? '#f59e0b' : '#34d399';

  return (
    <svg viewBox="0 0 52 52" className="h-14 w-14 shrink-0" role="img" aria-label={`Memória usada em ${formatPercent(percent)}`}>
      <circle cx="26" cy="26" r={radius} fill="none" stroke="#27272a" strokeWidth="4" />
      <circle
        cx="26"
        cy="26"
        r={radius}
        fill="none"
        stroke={strokeColor}
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - normalized / 100)}
        transform="rotate(-90 26 26)"
        className="transition-[stroke-dashoffset,stroke] duration-700"
      />
    </svg>
  );
}

function CompactMetricSparkline({
  points,
  kind,
  accent,
}: {
  points: MetricHistoryPoint[];
  kind: 'cpu' | 'memory';
  accent: string;
}) {
  const width = 180;
  const height = 36;
  const padding = 3;
  const values = points.map((point) =>
    kind === 'cpu' ? point.cpuPercent : point.memoryUsedPercent,
  );
  const visibleValues = values.slice(-24);
  const coordinates = visibleValues.map((value, index) => ({
    x: padding + (index / Math.max(1, visibleValues.length - 1)) * (width - padding * 2),
    y: height - padding - (Math.min(100, Math.max(0, value)) / 100) * (height - padding * 2),
  }));
  const linePath = coordinates
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
    .join(' ');
  const areaPath =
    coordinates.length > 1
      ? `${linePath} L ${coordinates.at(-1)?.x ?? width - padding} ${height - padding} L ${padding} ${height - padding} Z`
      : '';

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="mt-3 h-9 w-full"
      role="img"
      aria-label={`Histórico recente de ${kind === 'cpu' ? 'CPU' : 'memória'} nos últimos eventos`}
    >
      {[0.25, 0.75].map((fraction) => (
        <line
          key={fraction}
          x1={padding}
          x2={width - padding}
          y1={height * fraction}
          y2={height * fraction}
          stroke="#27272a"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {areaPath && <path d={areaPath} fill={accent} fillOpacity="0.09" />}
      {linePath && (
        <path
          d={linePath}
          fill="none"
          stroke={accent}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {coordinates.length > 0 && (
        <circle
          cx={coordinates.at(-1)?.x ?? width - padding}
          cy={coordinates.at(-1)?.y ?? height - padding}
          r="3"
          fill={accent}
          stroke="#0d0e12"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}

function DiskProgress({ percent }: { percent: number }) {
  const color = percent > 90 ? 'bg-red-500' : percent >= 85 ? 'bg-amber-500' : 'bg-emerald-500/80';
  return (
    <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-zinc-900">
      <div
        className={`h-full rounded-full transition-[width] duration-700 ${color}`}
        style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
      />
    </div>
  );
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
  const [history, setHistory] = useState<MetricHistoryPoint[]>([]);
  const [streamStatus, setStreamStatus] = useState<'connecting' | 'live' | 'reconnecting'>('connecting');
  const [moreOpen, setMoreOpen] = useState(false);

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
        setHistory((prev) =>
          appendMetricHistory(prev, {
            timestampUtc: snapshot.timestampUtc,
            cpuPercent: snapshot.system.cpuPercent,
            memoryUsedPercent: snapshot.system.memoryUsedPercent,
            networkRxBytesPerSec: snapshot.system.networkRxBytesPerSec,
            networkTxBytesPerSec: snapshot.system.networkTxBytesPerSec,
          }),
        );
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
    setHistory([]);
    setMoreOpen(false);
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
    setMoreOpen(false);
  }, []);
  const selectSection = (nextSection: NavSection) => {
    setSection(nextSection);
    setMoreOpen(false);
  };

  const runningCount = useMemo(() => services.filter((s) => s.running).length, [services]);
  const alerts = useMemo(() => buildAlerts(system, services, user), [system, services, user]);
  const filteredServices = useMemo(() => {
    if (serviceFilter === 'running') return services.filter((s) => s.running);
    if (serviceFilter === 'stopped') return services.filter((s) => !s.running);
    return services;
  }, [services, serviceFilter]);

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#09090b] px-4" role="status" aria-busy="true">
        <div className="flex w-full max-w-sm items-center gap-4 rounded-2xl border border-white/[0.08] bg-[#111115] p-5">
          <img src="/logo-512.png" alt="" className="h-12 w-12 rounded-xl" />
          <div className="space-y-2">
            <p className="text-sm font-medium text-zinc-300">Preparando seu painel</p>
            <MetricSkeleton className="h-3 w-36" />
          </div>
        </div>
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
    <div className="min-h-screen bg-[#09090b] pb-28 text-zinc-100 md:pb-0">
      {/* Barra superior */}
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#09090b]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <img src="/logo-512.png" alt="" className="h-9 w-9 rounded-lg" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="whitespace-nowrap text-sm font-semibold tracking-tight text-zinc-100">Homelab Panel</h1>
                {system?.source === 'mock' && (
                  <span className="hidden rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-zinc-400 min-[360px]:inline">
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
              className={`hidden items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium md:inline-flex ${
                allHealthy
                  ? 'border-emerald-500/20 bg-emerald-500/[0.05] text-emerald-300'
                  : services.length === 0
                    ? 'border-zinc-800 bg-zinc-950 text-zinc-400'
                    : 'border-red-900/60 bg-red-950/30 text-red-300'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${services.length === 0 ? 'bg-zinc-500' : allHealthy ? 'bg-emerald-500' : 'bg-red-500'}`} />
              {system ? `${runningCount + 1}/${services.length + 1} ativos` : 'Carregando…'}
            </span>

            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Sair do painel"
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] px-3 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.05] active:scale-[0.98]"
            >
              <IconLogout className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Sair</span>
            </button>
          </div>
        </div>

        {/* Navegação */}
        <nav className="mx-auto hidden max-w-7xl gap-1 overflow-x-auto px-4 pb-3 md:flex sm:px-6" aria-label="Navegação principal">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => selectSection(id)}
                className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-xs font-medium transition active:scale-[0.98] ${
                  active
                    ? 'border border-red-500/20 bg-red-500/[0.08] text-zinc-100'
                    : 'border border-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${active ? 'text-red-500' : 'text-zinc-500'}`} />
                {label}
              </button>
            );
          })}
        </nav>
      </header>

      <nav
        className="mobile-nav fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-3 right-3 z-40 mx-auto max-w-lg rounded-2xl border border-white/[0.12] bg-[#141419]/90 p-1.5 shadow-[0_16px_50px_-24px_rgba(0,0,0,0.95)] backdrop-blur-2xl md:hidden"
        aria-label="Navegação mobile"
        onKeyDown={(event) => {
          if (event.key === 'Escape') setMoreOpen(false);
        }}
      >
        <div
          id="mobile-more-menu"
          aria-hidden={!moreOpen}
          className={`absolute bottom-[calc(100%+0.75rem)] right-0 min-w-48 gap-1 rounded-2xl border border-white/[0.1] bg-[#141419]/95 p-2 shadow-2xl backdrop-blur-md ${
            moreOpen ? 'grid' : 'hidden'
          }`}
        >
            {([
              ['files', 'Arquivos', IconFolder],
              ['network', 'Rede', IconNetwork],
              ['settings', 'Configurações', IconSettings],
            ] as const).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => selectSection(id)}
                className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-left text-sm text-zinc-300 transition hover:bg-white/[0.06] active:scale-[0.98]"
              >
                <Icon className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                {label}
              </button>
            ))}
        </div>
        <div className="grid grid-cols-4 gap-1">
          {([
            ['overview', 'Visão geral', IconGrid],
            ['services', 'Serviços', IconServer],
            ['logs', 'Logs', IconTerminal],
          ] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-current={section === id ? 'page' : undefined}
              onClick={() => selectSection(id)}
              className={`flex min-h-12 flex-col items-center justify-center gap-1 whitespace-nowrap rounded-xl text-[9px] font-medium transition active:scale-[0.97] sm:text-[10px] ${
                section === id
                  ? 'bg-red-500/[0.11] text-red-200'
                  : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          ))}
          <button
            type="button"
            aria-expanded={moreOpen}
            aria-controls="mobile-more-menu"
            onClick={() => setMoreOpen((open) => !open)}
            className={`flex min-h-12 flex-col items-center justify-center gap-1 whitespace-nowrap rounded-xl text-[9px] font-medium transition active:scale-[0.97] sm:text-[10px] ${
              moreOpen || ['files', 'network', 'settings'].includes(section)
                ? 'bg-red-500/[0.11] text-red-200'
                : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
            }`}
          >
            <IconMore className="h-4 w-4" aria-hidden="true" />
            Mais
          </button>
        </div>
      </nav>

      <main className="mx-auto min-w-0 max-w-7xl px-4 py-5 sm:px-6 md:space-y-6 md:py-7">
        <div key={section} className="section-enter space-y-6">
        {user.mustChangePassword && section !== 'settings' && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-900/60 bg-amber-950/25 px-3 py-2.5 text-xs text-amber-200 sm:px-4 sm:py-3 sm:text-sm">
            <div className="flex items-center gap-2.5">
              <IconAlert className="h-4 w-4 shrink-0 text-amber-400" />
              <span>A senha inicial do administrador ainda está ativa. Troque agora em Configurações.</span>
            </div>
            <button
              type="button"
              onClick={() => selectSection('settings')}
              className="rounded-lg border border-amber-800/70 bg-amber-950/50 px-3 py-1 text-xs font-medium text-amber-100 hover:bg-amber-900/50"
            >
              Ir para Configurações
            </button>
          </div>
        )}

        {/* Visão geral */}
        {section === 'overview' && (
          <>
            <section className="hero-panel relative isolate min-w-0 overflow-hidden rounded-[1.75rem] border border-red-500/15 bg-gradient-to-br from-[#1a1115] via-[#111014] to-[#0c0c10] p-4 shadow-[0_28px_90px_-56px_rgba(153,27,27,0.65)] sm:p-8">
              <div className="pointer-events-none absolute -right-20 -top-32 -z-10 h-72 w-72 rounded-full bg-red-600/[0.09] blur-3xl" />
              <div className="flex min-w-0 items-center gap-3 sm:gap-6">
                <img
                  src="/logo-512.png"
                  alt="Banguela, mascote do Homelab Panel"
                  className="h-14 w-14 shrink-0 rounded-2xl border border-white/[0.08] shadow-[0_0_28px_rgba(220,38,38,0.18)] sm:h-20 sm:w-20"
                />
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-red-300/80">Homelab · controle central</p>
                  <h2 className="mt-1 max-w-[240px] text-base font-semibold tracking-tight text-white min-[360px]:text-lg sm:max-w-none sm:text-3xl">
                    Cinco serviços. Uma tela.
                  </h2>
                  <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-zinc-400 sm:text-sm">
                    Infraestrutura da casa, em tempo real e sob seu controle.
                  </p>
                </div>
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-white/[0.07] pt-4 text-xs text-zinc-400">
                <span className="inline-flex items-center gap-2">
                  <span className={`h-1.5 w-1.5 rounded-full ${streamStatus === 'live' ? 'animate-pulse bg-emerald-400' : 'bg-amber-400'}`} />
                  {streamStatus === 'live' ? 'Fluxo de métricas ativo' : 'Reconectando ao fluxo de métricas'}
                </span>
                {system && <span className="tabular-nums">{services.length + 1} serviços monitorados</span>}
              </div>
            </section>

            <section className="grid min-w-0 grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-6" aria-busy={!system}>
              <div className="metric-card min-w-0 rounded-2xl border border-white/[0.07] bg-gradient-to-br from-[#16161b] to-[#0e0e12] p-4">
                <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-zinc-400">CPU</p>
                <p className="mt-2 tabular-nums text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                  {system ? <PercentValue value={system.cpuPercent} /> : <MetricSkeleton />}
                </p>
                {history.length > 0 && (
                  <div className="md:hidden" aria-label="Gráfico compacto de CPU">
                    <CompactMetricSparkline
                      points={history}
                      kind="cpu"
                      accent={
                        getLoadLevel(system?.cpuPercent ?? 0) === 'critical'
                          ? '#ef4444'
                          : getLoadLevel(system?.cpuPercent ?? 0) === 'warning'
                            ? '#f59e0b'
                            : '#a1a1aa'
                      }
                    />
                  </div>
                )}
                <p className="mt-1 text-xs text-zinc-500">Processador do host</p>
              </div>

              <div className="metric-card min-w-0 rounded-2xl border border-white/[0.07] bg-gradient-to-br from-[#16161b] to-[#0e0e12] p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-zinc-400">Memória</p>
                    <p className="mt-2 tabular-nums text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                      {system ? <PercentValue value={system.memoryUsedPercent} /> : <MetricSkeleton />}
                    </p>
                  </div>
                  {system && <span className="hidden sm:block"><MemoryRing percent={system.memoryUsedPercent} /></span>}
                </div>
                <p className="mt-1 truncate text-xs tabular-nums text-zinc-500">
                  {system ? `${formatBytes(system.memoryUsedBytes)} / ${formatBytes(system.memoryTotalBytes)}` : 'Aguardando'}
                </p>
                {history.length > 0 && (
                  <div className="md:hidden" aria-label="Gráfico compacto de memória">
                    <CompactMetricSparkline
                      points={history}
                      kind="memory"
                      accent={
                        (system?.memoryUsedPercent ?? 0) > 90
                          ? '#ef4444'
                          : (system?.memoryUsedPercent ?? 0) >= 85
                            ? '#f59e0b'
                            : '#34d399'
                      }
                    />
                  </div>
                )}
              </div>

              <div className="metric-card min-w-0 rounded-2xl border border-white/[0.07] bg-gradient-to-br from-[#16161b] to-[#0e0e12] p-4">
                <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-zinc-400">Disco sistema</p>
                <p className="mt-2 tabular-nums text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                  {system ? system.systemDisk.available ? <PercentValue value={system.systemDisk.usedPercent} /> : '—' : <MetricSkeleton />}
                </p>
                <p className="mt-1 truncate text-xs text-zinc-500">
                  {system ? system.systemDisk.available ? `${formatBytes(system.systemDisk.freeBytes)} livres` : 'Indisponível' : 'Aguardando'}
                </p>
                {system?.systemDisk.available && <DiskProgress percent={system.systemDisk.usedPercent} />}
              </div>

              <div className="metric-card min-w-0 rounded-2xl border border-white/[0.07] bg-gradient-to-br from-[#16161b] to-[#0e0e12] p-4">
                <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-zinc-400">HD externo</p>
                <p className="mt-2 tabular-nums text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                  {system ? system.externalDisk.available ? <PercentValue value={system.externalDisk.usedPercent} /> : '—' : <MetricSkeleton />}
                </p>
                <p className="mt-1 truncate text-xs text-zinc-500">
                  {system ? system.externalDisk.available ? `${formatBytes(system.externalDisk.freeBytes)} livres` : '/mnt/homelab indisponível' : '/mnt/homelab'}
                </p>
                {system?.externalDisk.available && <DiskProgress percent={system.externalDisk.usedPercent} />}
              </div>

              <div className="metric-card min-w-0 rounded-2xl border border-white/[0.07] bg-gradient-to-br from-[#16161b] to-[#0e0e12] p-4">
                <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-zinc-400">Uptime</p>
                <p className="mt-2 tabular-nums text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                  {system ? formatUptime(system.uptimeSeconds) : <MetricSkeleton className="w-24" />}
                </p>
                <p className="mt-1 text-xs text-zinc-500">Desde o último boot</p>
              </div>

              <div className="metric-card min-w-0 rounded-2xl border border-white/[0.07] bg-gradient-to-br from-[#16161b] to-[#0e0e12] p-4">
                <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-zinc-400">Rede</p>
                <p className="mt-2 truncate tabular-nums text-sm font-semibold text-white">
                  ↓ {system ? formatRate(system.networkRxBytesPerSec) : '—'}
                </p>
                <p className="mt-1 truncate tabular-nums text-sm text-zinc-300">
                  ↑ {system ? formatRate(system.networkTxBytesPerSec) : '—'}
                </p>
                <p className="mt-2 text-xs text-zinc-500">Interface Tailscale</p>
              </div>
            </section>

            <section className="hidden md:grid min-w-0 gap-4 lg:grid-cols-3" aria-label="Histórico de métricas">
              <MetricHistoryChart
                title="CPU · últimos eventos"
                kind="cpu"
                points={history}
                accent={
                  getLoadLevel(system?.cpuPercent ?? 0) === 'critical'
                    ? '#ef4444'
                    : getLoadLevel(system?.cpuPercent ?? 0) === 'warning'
                      ? '#f59e0b'
                      : '#a1a1aa'
                }
              />
              <MetricHistoryChart
                title="RAM · últimos eventos"
                kind="memory"
                points={history}
                accent={
                  system && system.memoryUsedPercent > 90
                    ? '#ef4444'
                    : system && system.memoryUsedPercent >= 85
                      ? '#f59e0b'
                      : '#a1a1aa'
                }
              />
              <MetricHistoryChart title="Rede · download e upload" kind="network" points={history} accent="#a1a1aa" />
            </section>

            {/* Serviços gerenciados */}
            <section>
              <div className="mb-4 flex items-end justify-between gap-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-red-300/80">Containers</p>
                  <h2 className="mt-1 text-lg font-semibold tracking-tight text-zinc-100">Serviços do homelab</h2>
                </div>
                <span className="shrink-0 rounded-full border border-white/[0.07] bg-white/[0.03] px-3 py-1.5 text-xs tabular-nums text-zinc-400">
                  {system ? `${runningCount + 1}/${services.length + 1} ativos` : 'Sincronizando…'}
                </span>
              </div>
              <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <PanelServiceCard index={0} />
                {services.length > 0 ? services.map((service, index) => (
                  <ServiceCard
                    key={service.name}
                    service={service}
                    index={index + 1}
                    busyAction={
                      actionBusy && pendingAction?.service.name === service.name
                        ? pendingAction.action
                        : null
                    }
                    onAction={(svc, action) => setPendingAction({ service: svc, action })}
                    onOpenLogs={handleOpenLogs}
                  />
                )) : system ? (
                  <p className="col-span-full rounded-2xl border border-dashed border-white/[0.1] bg-white/[0.02] px-5 py-8 text-center text-sm text-zinc-400">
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
            <section className="grid min-w-0 gap-4 lg:grid-cols-3">
              {/* Alertas */}
              <div className="min-w-0 rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-4 sm:p-5">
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
              <div className="min-w-0 rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-4 sm:p-5">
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
              <div className="min-w-0 rounded-xl border border-zinc-800/80 bg-[#0d0e12] p-4 sm:p-5">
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
              <div className="flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#0d0e12] p-1 text-xs">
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
                    className={`min-h-11 rounded-lg px-4 transition active:scale-[0.98] ${
                      serviceFilter === key ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {serviceFilter !== 'stopped' && <PanelServiceCard index={0} />}
              {filteredServices.length > 0 ? filteredServices.map((service, index) => (
                <ServiceCard
                  key={service.name}
                  service={service}
                  index={index + 1}
                  busyAction={
                    actionBusy && pendingAction?.service.name === service.name
                      ? pendingAction.action
                      : null
                  }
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
        </div>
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
          className={`fixed right-4 bottom-24 z-50 rounded-xl border px-4 py-3 text-sm shadow-xl md:bottom-4 ${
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
