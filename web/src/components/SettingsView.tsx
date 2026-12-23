import { useState, type FormEvent } from 'react';
import { ApiError, api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import type { AuthUserDto } from '../types';
import { IconLogout, IconShield } from './Icons';

interface SettingsViewProps {
  user: AuthUserDto;
  sourceMode: string;
  onUserUpdated: (user: AuthUserDto) => void;
  onLogout: () => void;
}

export function SettingsView({ user, sourceMode, onUserUpdated, onLogout }: SettingsViewProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  async function handleChangePassword(event: FormEvent) {
    event.preventDefault();
    setFeedback(null);

    if (newPassword !== confirmPassword) {
      setFeedback({ kind: 'error', text: 'A confirmação não confere com a nova senha.' });
      return;
    }

    setSaving(true);
    try {
      const updated = await api.changePassword(currentPassword, newPassword);
      onUserUpdated(updated);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback({ kind: 'ok', text: 'Senha alterada com sucesso. Outras sessões foram encerradas.' });
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof ApiError ? err.message : 'Falha ao alterar a senha.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-2xl border border-white/[0.08] bg-[#0d0e12] p-5 sm:p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="rounded-lg border border-red-900/40 bg-red-950/30 p-2 text-red-400">
            <IconShield className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Segurança e senha</h2>
            <p className="text-xs text-zinc-500">Atualize a senha do usuário administrador</p>
          </div>
        </div>

        {user.mustChangePassword && (
          <div className="mb-4 rounded-lg border border-amber-900/60 bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-200">
            Recomendação: substitua a senha inicial definida na variável de ambiente.
          </div>
        )}

        <form onSubmit={handleChangePassword} className="space-y-3.5">
          <div>
            <label htmlFor="cur-pass" className="mb-1 block text-xs text-zinc-400">
              Senha atual
            </label>
            <input
              id="cur-pass"
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-zinc-800 bg-[#0a0a0b] px-3 text-sm text-zinc-100 outline-none focus:border-red-700"
            />
          </div>

          <div>
            <label htmlFor="new-pass" className="mb-1 block text-xs text-zinc-400">
              Nova senha (mínimo 8 caracteres)
            </label>
            <input
              id="new-pass"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-zinc-800 bg-[#0a0a0b] px-3 text-sm text-zinc-100 outline-none focus:border-red-700"
            />
          </div>

          <div>
            <label htmlFor="confirm-pass" className="mb-1 block text-xs text-zinc-400">
              Confirmar nova senha
            </label>
            <input
              id="confirm-pass"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-zinc-800 bg-[#0a0a0b] px-3 text-sm text-zinc-100 outline-none focus:border-red-700"
            />
          </div>

          {feedback && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                feedback.kind === 'ok'
                  ? 'border-emerald-900/60 bg-emerald-950/30 text-emerald-300'
                  : 'border-red-900/60 bg-red-950/30 text-red-300'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="min-h-11 rounded-xl bg-red-700 px-4 text-sm font-medium text-white transition hover:bg-red-600 active:scale-[0.98] disabled:opacity-50"
          >
            {saving ? 'Salvando…' : 'Alterar senha'}
          </button>
        </form>
      </div>

      <div className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#0d0e12] p-5 sm:p-6">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">Sessão atual</h2>
          <p className="mt-1 text-xs text-zinc-500">Informações do ambiente conectado</p>

          <dl className="mt-5 divide-y divide-zinc-800/70 text-sm">
            <div className="flex items-center justify-between py-3">
              <dt className="text-zinc-400">Usuário</dt>
              <dd className="font-mono text-zinc-100">{user.username}</dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-zinc-400">Origem dos dados</dt>
              <dd className="font-mono text-zinc-200">{sourceMode === 'mock' ? 'Simulação (mock)' : 'Homelab ao vivo'}</dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-zinc-400">Expira em</dt>
              <dd className="tabular-nums text-zinc-200">{formatDateTime(user.expiresAtUtc)}</dd>
            </div>
            <div className="flex items-center justify-between py-3">
              <dt className="text-zinc-400">Acesso externo</dt>
              <dd className="text-zinc-200">Somente Tailscale</dd>
            </div>
          </dl>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="mt-6 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-4 text-sm font-medium text-zinc-200 transition hover:border-red-900/60 hover:bg-red-950/20 hover:text-red-300 active:scale-[0.98]"
        >
          <IconLogout className="h-4 w-4" />
          Encerrar sessão
        </button>
      </div>
    </section>
  );
}
