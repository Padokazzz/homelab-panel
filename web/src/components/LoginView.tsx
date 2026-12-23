import { useState, type FormEvent } from 'react';
import { ApiError, api } from '../lib/api';
import type { AuthUserDto } from '../types';

interface LoginViewProps {
  onSuccess: (user: AuthUserDto) => void;
}

export function LoginView({ onSuccess }: LoginViewProps) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const user = await api.login(username.trim(), password);
      onSuccess(user);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Não foi possível conectar ao servidor do painel.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0a0a0b] px-4 py-12">
      <div className="w-full max-w-sm rounded-2xl border border-zinc-800/80 bg-[#0d0e12] p-8 shadow-2xl">
        <div className="mb-8 flex flex-col items-center text-center">
          <img src="/logo-512.png" alt="Logo do Homelab Panel" className="mb-4 h-[72px] w-[72px] rounded-2xl" />
          <h1 className="text-xl font-semibold tracking-tight text-zinc-100">Homelab Panel</h1>
          <p className="mt-1.5 text-sm text-zinc-500">Acesso restrito pela rede privada</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="username" className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
              Usuário
            </label>
            <input
              id="username"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="min-h-11 w-full rounded-xl border border-zinc-800 bg-[#0a0a0b] px-3.5 text-sm text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-red-700"
            />
          </div>

          <div>
            <label htmlFor="password" className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400">
              Senha
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="min-h-11 w-full rounded-xl border border-zinc-800 bg-[#0a0a0b] px-3.5 text-sm text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-red-700"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-red-900/60 bg-red-950/40 px-3.5 py-2.5 text-sm text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 min-h-11 w-full rounded-xl bg-red-700 px-4 text-sm font-medium text-white transition hover:bg-red-600 active:scale-[0.99] disabled:opacity-60"
          >
            {submitting ? 'Entrando…' : 'Entrar'}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-zinc-600">
          Sessão protegida por cookie HttpOnly e limite de tentativas.
        </p>
      </div>
    </div>
  );
}
