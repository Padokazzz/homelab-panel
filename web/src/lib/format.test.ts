import { describe, expect, it } from 'vitest';
import {
  buildAlerts,
  formatBytes,
  formatPercent,
  formatUptime,
  getLoadLevel,
  translateAuditAction,
} from './format';
import type { ServiceStatusDto, SystemMetricsSnapshot } from '../types';

const baseSystem: SystemMetricsSnapshot = {
  cpuPercent: 18.4,
  memoryTotalBytes: 1_932_735_283,
  memoryUsedBytes: 1_000_000_000,
  memoryUsedPercent: 51.7,
  systemDisk: {
    path: '/',
    available: true,
    totalBytes: 32_000_000_000,
    usedBytes: 14_000_000_000,
    freeBytes: 18_000_000_000,
    usedPercent: 43.8,
  },
  externalDisk: {
    path: '/mnt/homelab',
    available: true,
    totalBytes: 1_000_000_000_000,
    usedBytes: 350_000_000_000,
    freeBytes: 650_000_000_000,
    usedPercent: 35,
  },
  uptimeSeconds: 90_000,
  networkRxBytes: 1024,
  networkTxBytes: 2048,
  networkRxBytesPerSec: 128,
  networkTxBytesPerSec: 256,
  timestampUtc: '2026-12-23T12:00:00Z',
  source: 'mock',
};

describe('format helpers', () => {
  it('formata bytes corretamente em PT-BR', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1,00 KiB');
    expect(formatBytes(1_932_735_283)).toBe('1,80 GiB');
  });

  it('formata percentuais e uptime', () => {
    expect(formatPercent(42.5)).toBe('42,5%');
    expect(formatUptime(90_060)).toBe('1d 1h');
    expect(formatUptime(3_720)).toBe('1h 2m');
    expect(formatUptime(42)).toBe('42s');
    expect(formatUptime(null)).toBe('—');
  });

  it('classifica níveis de carga nos limites de CPU definidos', () => {
    expect(getLoadLevel(69.9)).toBe('normal');
    expect(getLoadLevel(70)).toBe('warning');
    expect(getLoadLevel(90)).toBe('warning');
    expect(getLoadLevel(90.1)).toBe('critical');
  });

  it('traduz ações de auditoria', () => {
    expect(translateAuditAction('service.restart')).toBe('Reiniciar serviço');
    expect(translateAuditAction('auth.login')).toBe('Login no painel');
  });

  it('gera alertas para senha inicial, serviço parado e memória alta', () => {
    const services: ServiceStatusDto[] = [
      {
        name: 'samba',
        displayName: 'Samba',
        internalUrl: null,
        state: 'exited',
        status: 'Exited (0)',
        running: false,
        cpuPercent: 0,
        memoryUsageBytes: 0,
        memoryLimitBytes: 100,
        memoryPercent: 0,
        uptimeSeconds: null,
        startedAtUtc: null,
      },
    ];

    const alerts = buildAlerts(
      { ...baseSystem, memoryUsedPercent: 88 },
      services,
      { username: 'admin', mustChangePassword: true, expiresAtUtc: '2026-12-24T00:00:00Z' },
    );

    expect(alerts.some((a) => a.id === 'password-default')).toBe(true);
    expect(alerts.some((a) => a.id === 'svc-samba')).toBe(true);
    expect(alerts.some((a) => a.id === 'mem-high')).toBe(true);
  });
});
