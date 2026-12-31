import { FormEvent, useState } from 'react';
import { Loader2 } from 'lucide-react';

interface LoginScreenProps {
  onLogin: (email: string, password: string) => Promise<void>;
}

const DEMO_ACCOUNTS = [
  {
    label: 'Petani',
    desc: 'Poktan Cikajang, Garut',
    email: 'petani@tanitera.id',
    note: 'Stok, Rate Card & Chat Keuangan',
  },
  {
    label: 'Pengepul',
    desc: 'UD Pasar Induk Caringin',
    email: 'pengepul@tanitera.id',
    note: 'Permintaan, Komparasi Harga & Chat',
  },
  {
    label: 'Admin Master',
    desc: 'Pemprov Jawa Barat · Read-Only',
    email: 'admin@tanitera.id',
    note: 'Analitik Agregat & Tren Pasar',
  },
] as const;

export function LoginScreen({ onLogin }: LoginScreenProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function submitCredentials(targetEmail: string, targetPassword: string) {
    setErrorMsg(null);
    setBusyEmail(targetEmail);
    try {
      await onLogin(targetEmail.trim(), targetPassword);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal masuk. Periksa email dan kata sandi.');
    } finally {
      setBusyEmail(null);
    }
  }

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) {
      setErrorMsg('Email dan kata sandi wajib diisi.');
      return;
    }
    await submitCredentials(email, password);
  }

  const isBusy = busyEmail !== null;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-1.5">
          <img
            src="/assets/aistudio/Tanitera_Logo_f06c45ca.png"
            alt="Logo TaniTera"
            className="w-24 h-24 mx-auto object-contain mix-blend-multiply"
          />
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">TaniTera</h1>
          <p className="text-sm text-slate-500">
            Platform distribusi hasil tani &amp; asisten keuangan — Provinsi Jawa Barat
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <form onSubmit={handleFormSubmit} className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Masuk ke Portal</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Gunakan akun terdaftar atau pilih Login Cepat Demo di bawah.
              </p>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900"
              >
                {errorMsg}
              </div>
            )}

            <div>
              <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 mb-1">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="username"
                placeholder="nama@tanitera.id"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 mb-1">
                Kata Sandi
              </label>
              <input
                id="login-password"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-50 transition-colors"
            >
              {busyEmail === email.trim() && email.trim() !== '' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Memeriksa...</span>
                </>
              ) : (
                <span>Masuk</span>
              )}
            </button>
          </form>

          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-800">Login Cepat Demo</span>
              <span className="font-mono text-slate-500">sandi: demo123</span>
            </div>

            <div className="space-y-2">
              {DEMO_ACCOUNTS.map((acc) => {
                const loadingThis = busyEmail === acc.email;
                return (
                  <button
                    key={acc.email}
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setEmail(acc.email);
                      setPassword('demo123');
                      void submitCredentials(acc.email, 'demo123');
                    }}
                    className="w-full px-3.5 py-2.5 text-left bg-slate-50 hover:bg-emerald-50/60 border border-slate-200 hover:border-emerald-300 rounded-lg transition-colors flex items-center justify-between gap-3 disabled:opacity-60"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-900">{acc.label}</span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-slate-600 truncate">{acc.desc}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">{acc.note}</p>
                    </div>
                    <span className="text-xs font-semibold text-emerald-800 shrink-0 whitespace-nowrap">
                      {loadingThis ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        'Masuk'
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
