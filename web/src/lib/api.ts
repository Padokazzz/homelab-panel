import type {
  AuditLogDto,
  AuthUserDto,
  ServiceActionKind,
  ServiceActionResponse,
  ServiceLogsResponse,
  ServiceStatusDto,
  SystemMetricsSnapshot,
} from '../types';

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!response.ok) {
    let message = `Erro inesperado (HTTP ${response.status}).`;
    try {
      const data = (await response.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // ignora payload não-JSON
    }
    throw new ApiError(response.status, message);
  }

  return (await response.json()) as T;
}

export const api = {
  me: () => requestJson<AuthUserDto>('/api/auth/me'),
  login: (username: string, password: string) =>
    requestJson<AuthUserDto>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () =>
    requestJson<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),
  changePassword: (currentPassword: string, newPassword: string) =>
    requestJson<AuthUserDto>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  system: () => requestJson<SystemMetricsSnapshot>('/api/system'),
  services: () => requestJson<ServiceStatusDto[]>('/api/services'),
  logs: (name: string, tail: number) =>
    requestJson<ServiceLogsResponse>(`/api/services/${encodeURIComponent(name)}/logs?tail=${tail}`),
  serviceAction: (name: string, action: ServiceActionKind) =>
    requestJson<ServiceActionResponse>(`/api/services/${encodeURIComponent(name)}/${action}`, {
      method: 'POST',
    }),
  audit: (limit = 20) => requestJson<AuditLogDto[]>(`/api/audit?limit=${limit}`),
};
