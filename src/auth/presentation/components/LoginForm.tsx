import { useState } from 'react';

type Step = 'login' | 'mfa' | 'password-change' | 'mfa-enroll';

function getSafeRedirectTarget(): string {
  if (typeof window === 'undefined') return '/';
  const redirect = new URLSearchParams(window.location.search).get('redirect');
  if (redirect && redirect.startsWith('/') && !redirect.startsWith('//') && !redirect.startsWith('/login')) {
    return redirect;
  }
  return '/';
}

async function readJsonSafe(res: Response): Promise<any> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export function LoginForm() {
  const [step, setStep] = useState<Step>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const resetToLogin = () => {
    setStep('login');
    setChallengeToken(null);
    setCode('');
    setNewPassword('');
    setError(null);
    setMessage(null);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true); setError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await readJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || 'No se pudo iniciar sesión');
      if (data?.status === 'authenticated') { window.location.href = getSafeRedirectTarget(); return; }
      setChallengeToken(data?.challengeToken ?? null);
      setMessage(data?.message ?? null);
      if (data?.status === 'mfa_required') setStep('mfa');
      else if (data?.status === 'password_change_required') setStep('password-change');
      else if (data?.status === 'mfa_enrollment_required') setStep('mfa-enroll');
      else throw new Error('Respuesta inesperada del servidor de autenticación');
    } catch (e: any) { setError(e.message || 'Error al iniciar sesión'); }
    finally { setLoading(false); }
  };

  const handleMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true); setError(null);
    try {
      const res = await fetch('/api/auth/mfa', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeToken, code }),
      });
      const data = await readJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || 'Código MFA inválido');
      if (data?.status === 'authenticated') { window.location.href = getSafeRedirectTarget(); return; }
      setError('Código MFA inválido');
    } catch (e: any) { setError(e.message || 'Código MFA inválido'); }
    finally { setLoading(false); }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true); setError(null);
    try {
      const res = await fetch('/api/auth/password-change', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeToken, newPassword }),
      });
      const data = await readJsonSafe(res);
      if (!res.ok) throw new Error(data?.error || 'No se pudo actualizar la contraseña');
      setMessage('Contraseña actualizada. Inicia sesión de nuevo.');
      setStep('login');
      setPassword('');
    } catch (e: any) { setError(e.message || 'No se pudo actualizar la contraseña'); }
    finally { setLoading(false); }
  };

  return (
    <div className="max-w-md w-full bg-white rounded-xl border border-slate-200 shadow-lg p-8">
      <div className="text-center mb-6">
        <div className="w-12 h-12 rounded-lg bg-blue-600 flex items-center justify-center mx-auto mb-3">
          <span className="material-symbols-outlined text-white">database</span>
        </div>
        <h1 className="text-xl font-bold text-slate-800">Cadena Tools</h1>
        <p className="text-sm text-slate-500 mt-1">Acceso a herramientas internas</p>
      </div>

      {message && <div className="bg-blue-50 border border-blue-200 text-blue-800 text-sm rounded-lg px-3 py-2 mb-4">{message}</div>}
      {error && <div className="bg-rose-50 border border-rose-200 text-rose-700 text-sm rounded-lg px-3 py-2 mb-4">{error}</div>}

      {step === 'login' && (
        <form onSubmit={handleLogin} className="space-y-4">
          <input type="text" required placeholder="Usuario" value={username} onChange={e => setUsername(e.target.value)} className="w-full px-3 py-2 border rounded-lg" />
          <input type="password" required placeholder="Contraseña" value={password} onChange={e => setPassword(e.target.value)} className="w-full px-3 py-2 border rounded-lg" />
          <button type="submit" disabled={loading} className="w-full bg-blue-600 text-white py-2.5 rounded-lg font-medium disabled:opacity-50">
            {loading ? 'Ingresando...' : 'Iniciar sesión'}
          </button>
        </form>
      )}

      {step === 'mfa' && (
        <form onSubmit={handleMfa} className="space-y-4">
          <p className="text-sm text-slate-600">Ingresa el código de tu app autenticadora:</p>
          <input type="text" required maxLength={6} placeholder="000000" value={code} onChange={e => setCode(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-center font-mono text-lg tracking-widest" />
          <button type="submit" disabled={loading} className="w-full bg-blue-600 text-white py-2.5 rounded-lg font-medium disabled:opacity-50">
            {loading ? 'Verificando...' : 'Verificar código'}
          </button>
          <button type="button" onClick={resetToLogin} className="w-full text-sm text-slate-500 hover:text-slate-700">
            Volver al inicio de sesión
          </button>
        </form>
      )}

      {step === 'password-change' && (
        <form onSubmit={handlePasswordChange} className="space-y-4">
          <p className="text-sm text-slate-600">Debes cambiar tu contraseña antes de continuar:</p>
          <input type="password" required placeholder="Nueva contraseña" value={newPassword} onChange={e => setNewPassword(e.target.value)} className="w-full px-3 py-2 border rounded-lg" />
          <button type="submit" disabled={loading} className="w-full bg-blue-600 text-white py-2.5 rounded-lg font-medium disabled:opacity-50">
            {loading ? 'Guardando...' : 'Cambiar contraseña'}
          </button>
          <button type="button" onClick={resetToLogin} className="w-full text-sm text-slate-500 hover:text-slate-700">
            Volver al inicio de sesión
          </button>
        </form>
      )}

      {step === 'mfa-enroll' && (
        <div className="text-sm text-slate-600 space-y-3">
          <p>La política exige MFA. Debes enrolar tu app autenticadora.</p>
          <p>Contacta al administrador del SSO si necesitas asistencia.</p>
          <button type="button" onClick={resetToLogin} className="w-full text-sm text-blue-600 hover:text-blue-700 font-medium pt-2">
            Volver al inicio de sesión
          </button>
        </div>
      )}
    </div>
  );
}