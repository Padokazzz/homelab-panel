import type { AlertItem, AuthUserDto, ServiceActionKind, ServiceStatusDto, SystemMetricsSnapshot } from '../types';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exponent);
  const decimals = exponent === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(decimals).replace('.', ',')} ${units[exponent]}`;
}

export function formatRate(bytesPerSec: number): string {
  return `${formatBytes(bytesPerSec)}/s`;
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return '0%';
  return `${value.toFixed(1).replace('.', ',')}%`;
}

export function getLoadLevel(percent: number): 'normal' | 'warning' | 'critical' {
  if (percent > 90) return 'critical';
  if (percent >= 70) return 'warning';
  return 'normal';
}

export function formatUptime(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.floor(seconds);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}min`;
  return `${total}s`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function translateAuditAction(action: string): string {
  const map: Record<string, string> = {
    'auth.bootstrap': 'Usuário inicial criado',
    'auth.login': 'Login no painel',
    'auth.logout': 'Saída do painel',
    'auth.change_password': 'Troca de senha',
    'service.start': 'Iniciar serviço',
    'service.stop': 'Parar serviço',
    'service.restart': 'Reiniciar serviço',
  };
  return map[action] ?? action;
}

export function translateActionLabel(action: ServiceActionKind): string {
  switch (action) {
    case 'start':
      return 'Iniciar';
    case 'stop':
      return 'Parar';
    case 'restart':
      return 'Reiniciar';
  }
}

export function translateServiceState(service: ServiceStatusDto): string {
  if (service.running) return 'Ativo';
  if (service.state === 'missing') return 'Ausente';
  if (service.state === 'restarting') return 'Reiniciando';
  return 'Parado';
}

export function buildAlerts(
  system: SystemMetricsSnapshot | null,
  services: ServiceStatusDto[],
  user: AuthUserDto | null,
): AlertItem[] {
  const alerts: AlertItem[] = [];

  if (user?.mustChangePassword) {
    alerts.push({
      id: 'password-default',
      severity: 'warning',
      title: 'Troque a senha inicial',
      detail: 'A conta admin ainda usa a senha inicial definida na variável de ambiente.',
    });
  }

  for (const service of services) {
    if (!service.running) {
      alerts.push({
        id: `svc-${service.name}`,
        severity: service.state === 'missing' ? 'critical' : 'warning',
        title: `${service.displayName} ${service.state === 'missing' ? 'não encontrado' : 'parado'}`,
        detail: service.status || 'Container indisponível no momento.',
      });
    }
  }

  if (system) {
    if (system.memoryUsedPercent >= 85) {
      alerts.push({
        id: 'mem-high',
        severity: 'critical',
        title: 'Memória RAM elevada',
        detail: `Uso atual em ${formatPercent(system.memoryUsedPercent)} de ${formatBytes(system.memoryTotalBytes)}.`,
      });
    } else if (system.memoryUsedPercent >= 75) {
      alerts.push({
        id: 'mem-warn',
        severity: 'warning',
        title: 'Atenção à memória RAM',
        detail: `Uso atual em ${formatPercent(system.memoryUsedPercent)}.`,
      });
    }

    if (system.cpuPercent >= 85) {
      alerts.push({
        id: 'cpu-high',
        severity: 'warning',
        title: 'CPU sob carga alta',
        detail: `Consumo atual em ${formatPercent(system.cpuPercent)}.`,
      });
    }

    if (system.systemDisk.available && system.systemDisk.usedPercent >= 85) {
      alerts.push({
        id: 'disk-sys-high',
        severity: 'critical',
        title: 'Disco do sistema quase cheio',
        detail: `${formatPercent(system.systemDisk.usedPercent)} ocupado em ${system.systemDisk.path}.`,
      });
    }

    if (system.externalDisk.available && system.externalDisk.usedPercent >= 90) {
      alerts.push({
        id: 'disk-ext-high',
        severity: 'warning',
        title: 'HD externo com pouco espaço',
        detail: `${formatPercent(system.externalDisk.usedPercent)} ocupado em ${system.externalDisk.path}.`,
      });
    }
  }

  return alerts;
}
