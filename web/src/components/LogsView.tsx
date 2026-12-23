import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApiError, api } from '../lib/api';
import { formatTime } from '../lib/format';
import type { ServiceLogsResponse, ServiceStatusDto } from '../types';
import { IconRefresh } from './Icons';

interface LogsViewProps {
  services: ServiceStatusDto[];
  selectedService: string;
  onSelectService: (name: string) => void;
}

const TAIL_OPTIONS = [50, 200, 500, 1000] as const;

export function LogsView({ services, selectedService, onSelectService }: LogsViewProps) {
  const [tail, setTail] = useState<number>(200);
  const [streamFilter, setStreamFilter] = useState<'all' | 'stdout' | 'stderr'>('all');
  const [search, setSearch] = useState('');
  const [logs, setLogs] = useState<ServiceLogsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    if (!selectedService) return;
    setLoading(true);
    setError(null);
    try {
      const response = await api.logs(selectedService, tail);
      setLogs(response);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Falha ao carregar logs.');
    } finally {
      setLoading(false);
    }
  }, [selectedService, tail]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const filteredLines = useMemo(() => {
    if (!logs) return [];
    const term = search.trim().toLowerCase();
    return logs.lines.filter((line) => {
      if (streamFilter !== 'all' && line.stream !== streamFilter) return false;
      if (term && !line.message.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [logs, streamFilter, search]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#0d0e12] p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="log-service" className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
              Serviço
            </label>
            <select
              id="log-service"
              value={selectedService}
              onChange={(e) => onSelectService(e.target.value)}
              className="min-h-11 max-w-full rounded-xl border border-zinc-800 bg-[#0a0a0b] px-3 text-sm text-zinc-100 outline-none focus:border-red-700"
            >
              {services.map((service) => (
                <option key={service.name} value={service.name}>
                  {service.displayName} ({service.name})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="log-tail" className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
              Linhas
            </label>
            <select
              id="log-tail"
              value={tail}
              onChange={(e) => setTail(Number(e.target.value))}
              className="min-h-11 rounded-xl border border-zinc-800 bg-[#0a0a0b] px-3 text-sm text-zinc-100 outline-none focus:border-red-700"
            >
              {TAIL_OPTIONS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="log-stream" className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
              Fluxo
            </label>
            <select
              id="log-stream"
              value={streamFilter}
              onChange={(e) => setStreamFilter(e.target.value as 'all' | 'stdout' | 'stderr')}
              className="min-h-11 rounded-xl border border-zinc-800 bg-[#0a0a0b] px-3 text-sm text-zinc-100 outline-none focus:border-red-700"
            >
              <option value="all">Todos</option>
              <option value="stdout">stdout</option>
              <option value="stderr">stderr</option>
            </select>
          </div>

          <div>
            <label htmlFor="log-search" className="mb-1 block text-[11px] uppercase tracking-wider text-zinc-500">
              Filtrar
            </label>
            <input
              id="log-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar texto…"
              className="min-h-11 w-48 max-w-full rounded-xl border border-zinc-800 bg-[#0a0a0b] px-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-red-700"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadLogs()}
          disabled={loading}
          aria-label="Atualizar logs"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 text-sm font-medium text-zinc-200 transition hover:bg-zinc-900 active:scale-[0.98] disabled:opacity-50"
        >
          <IconRefresh className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Atualizar
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-900/60 bg-red-950/30 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-zinc-800/80 bg-[#090a0d]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 px-4 py-2.5 text-xs text-zinc-500">
          <span className="max-w-[48%] truncate font-mono">{selectedService}</span>
          <span className="text-right tabular-nums">
            {filteredLines.length} linha(s) exibida(s)
            {logs ? ` · atualizado às ${formatTime(logs.timestampUtc)}` : ''}
          </span>
        </div>

        <div className="max-h-[60vh] overflow-auto p-4 font-mono text-xs leading-6">
          {loading && !logs ? (
            <p className="text-zinc-500">Carregando logs…</p>
          ) : filteredLines.length === 0 ? (
            <p className="text-zinc-500">Nenhuma linha encontrada para o filtro atual.</p>
          ) : (
            filteredLines.map((line, index) => (
              <div key={`${index}-${line.timestampUtc ?? ''}`} className="flex gap-3 hover:bg-zinc-900/40">
                <span className="shrink-0 select-none text-zinc-600 tabular-nums">
                  {line.timestampUtc ? formatTime(line.timestampUtc) : '--:--:--'}
                </span>
                <span
                  className={`w-12 shrink-0 select-none uppercase ${
                    line.stream === 'stderr' ? 'text-red-400' : 'text-zinc-500'
                  }`}
                >
                  {line.stream}
                </span>
                <span className={`break-all ${line.stream === 'stderr' ? 'text-red-200' : 'text-zinc-300'}`}>
                  {line.message}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
