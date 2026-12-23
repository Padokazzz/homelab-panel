export type NavSection =
  | 'overview'
  | 'services'
  | 'logs'
  | 'files'
  | 'network'
  | 'settings';

export type ServiceActionKind = 'start' | 'stop' | 'restart';

export interface DiskUsageSnapshot {
  path: string;
  available: boolean;
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  usedPercent: number;
}

export interface SystemMetricsSnapshot {
  cpuPercent: number;
  memoryTotalBytes: number;
  memoryUsedBytes: number;
  memoryUsedPercent: number;
  systemDisk: DiskUsageSnapshot;
  externalDisk: DiskUsageSnapshot;
  uptimeSeconds: number;
  networkRxBytes: number;
  networkTxBytes: number;
  networkRxBytesPerSec: number;
  networkTxBytesPerSec: number;
  timestampUtc: string;
  source: string;
}

export interface ServiceStatusDto {
  name: string;
  displayName: string;
  internalUrl: string | null;
  state: string;
  status: string;
  running: boolean;
  cpuPercent: number;
  memoryUsageBytes: number;
  memoryLimitBytes: number;
  memoryPercent: number;
  uptimeSeconds: number | null;
  startedAtUtc: string | null;
}

export interface LogEntryDto {
  timestampUtc: string | null;
  stream: string;
  message: string;
}

export interface ServiceLogsResponse {
  name: string;
  tail: number;
  lines: LogEntryDto[];
  timestampUtc: string;
}

export interface PanelEventSnapshot {
  system: SystemMetricsSnapshot;
  services: ServiceStatusDto[];
  timestampUtc: string;
}

export interface AuthUserDto {
  username: string;
  mustChangePassword: boolean;
  expiresAtUtc: string;
}

export interface AuditLogDto {
  id: number;
  actor: string;
  action: string;
  target: string | null;
  result: string;
  detail: string | null;
  ipAddress: string | null;
  createdAtUtc: string;
}

export interface ServiceActionResponse {
  name: string;
  action: ServiceActionKind;
  message: string;
  service: ServiceStatusDto;
  timestampUtc: string;
}

export interface AlertItem {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  detail: string;
}
