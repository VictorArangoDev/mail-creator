import { useEffect, useState } from 'react';
import { useEnvironmentStore } from '../../../compared/presentation/hooks/useEnvironmentStore';

interface EnvHealth {
  id: string;
  label: string;
  description: string;
  connected: boolean;
  latencyMs?: number;
  error?: string;
}

interface HealthResponse {
  status: 'ok' | 'degraded' | 'error';
  environments: {
    TEST: EnvHealth;
    PROD: EnvHealth;
  };
  timestamp?: string;
}

interface EnvPillProps {
  env?: EnvHealth;
  fallbackLabel: string;
  loading: boolean;
  accentDotClass: string;
}

function EnvPill({ env, fallbackLabel, loading, accentDotClass }: EnvPillProps) {
  const connected = env?.connected ?? false;
  const label = env?.id ?? fallbackLabel;
  const statusText = loading ? '...' : connected ? 'OK' : 'OFF';

  const dotColor = loading
    ? 'bg-amber-400 animate-pulse'
    : connected
      ? accentDotClass
      : 'bg-[#F07A2B] animate-pulse';

  const pillBorder = loading
    ? 'border-[#DDE4E8] bg-[#F7F9FA]'
    : connected
      ? 'border-[#DDE4E8] bg-[#F7F9FA] hover:border-slate-300 hover:bg-white'
      : 'border-orange-200 bg-orange-50/70 hover:border-orange-300';

  return (
    <div className="relative group w-full sm:w-auto">
      {/* Pill compacta */}
      <div
        className={`flex items-center justify-between sm:justify-start gap-1.5 px-2.5 py-1.5 rounded-full border font-mono text-[11px] font-semibold text-[#0F1A1F] select-none transition-all duration-200 ease-out hover:-translate-y-0.5 hover:shadow-sm ${pillBorder}`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
          <span className="truncate">{label}</span>
        </span>
        <span
          className={`text-[10px] font-medium shrink-0 ${
            loading ? 'text-[#51626B]' : connected ? 'text-[#51626B]' : 'text-[#C25913]'
          }`}
        >
          {statusText}
        </span>
      </div>

      <div
        role="tooltip"
        className="pointer-events-none opacity-0 translate-y-1 scale-95 group-hover:opacity-100 group-hover:translate-y-0 group-hover:scale-100 transition-all duration-200 ease-out absolute right-0 top-full mt-2 z-50 w-52 rounded-xl border border-[#DDE4E8] bg-white/95 backdrop-blur-sm p-2.5 text-left shadow-lg hidden sm:block"
      >
        <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-slate-100">
          <span className="font-mono text-xs font-semibold text-[#0F1A1F]">{label}</span>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
              loading
                ? 'bg-amber-50 text-amber-700'
                : connected
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-orange-50 text-orange-700'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                loading ? 'bg-amber-400' : connected ? 'bg-[#1FA463]' : 'bg-[#F07A2B]'
              }`}
            />
            {loading ? 'Verificando' : connected ? 'Conectado' : 'Caído'}
          </span>
        </div>

        <div className="space-y-1 text-[11px] text-[#51626B]">
          {env?.label && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Instancia</span>
              <span className="font-mono text-[10px] text-[#0F1A1F] truncate">
                {env.label}
              </span>
            </div>
          )}

          {typeof env?.latencyMs === 'number' && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Latencia</span>
              <span className="font-mono text-[10px] text-[#0F1A1F]">{env.latencyMs} ms</span>
            </div>
          )}

          {!connected && env?.error && (
            <p className="mt-1 rounded-md bg-orange-50 px-2 py-1 text-[10px] leading-snug text-[#B54E0B] wrap-break-word">
              {env.error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export function ConnectionStatus() {
  const { selection } = useEnvironmentStore();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchHealth = async () => {
    try {
      setLoading(true);
      const res = await fetch(
        `/api/test-connection?sourceId=${selection.sourceId}&targetId=${selection.targetId}`
      );
      const data: HealthResponse = await res.json();
      setHealth(data);
    } catch {
      setHealth(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHealth();
    const interval = setInterval(fetchHealth, 60_000);
    return () => clearInterval(interval);
  }, [selection.sourceId, selection.targetId]);

  const testOk = health?.environments.TEST?.connected ?? false;
  const prodOk = health?.environments.PROD?.connected ?? false;
  const allOk = testOk && prodOk;

  return (
    <div className="flex  gap-2 w-full sm:w-auto ">
      <div className="flex items-center justify-between sm:justify-start gap-2">
        <button
          type="button"
          onClick={fetchHealth}
          title="Actualizar estado de conexión"
          className="group flex items-center gap-1.5 px-2 py-1 rounded-full text-[11px] text-[#51626B] hover:text-[#0F1A1F] hover:bg-[#F7F9FA] transition-colors duration-150"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 transition-transform duration-200 group-hover:scale-125 ${
              loading ? 'bg-amber-400 animate-pulse' : allOk ? 'bg-[#1FA463]' : 'bg-[#F07A2B]'
            }`}
          />
          <span className="whitespace-nowrap">
            {loading ? 'Verificando...' : allOk ? 'Activo' : 'Parcial'}
          </span>
        </button>
        <span className="text-[11px] text-[#51626B] sm:hidden">
          {allOk ? 'Estado conexión' : 'Conectando ambientes'}
        </span>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2">
        <EnvPill
          env={health?.environments.TEST}
          fallbackLabel="TEST"
          loading={loading}
          accentDotClass="bg-[#12A5BA]"
        />
        <EnvPill
          env={health?.environments.PROD}
          fallbackLabel="PROD"
          loading={loading}
          accentDotClass="bg-[#1FA463]"
        />
      </div>
    </div>
  );
}