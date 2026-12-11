import type { User } from '../../domain/entities/User';

export function UserBadge({ user }: { user: User | null }) {
  if (!user) return null;

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/login';
  };

  return (
    <div className="flex items-center gap-2">
      <div className="w-7 h-7 rounded-full bg-blue-600 text-white flex items-center justify-center text-xs font-bold">
        {(user.fullName || user.username).charAt(0).toUpperCase()}
      </div>
      <span className="text-xs font-medium text-slate-700 hidden sm:inline">
        {user.fullName || user.username}
      </span>
      <button onClick={handleLogout} className="text-xs text-slate-500 hover:text-rose-600 ml-2">
        Salir
      </button>
    </div>
  );
}