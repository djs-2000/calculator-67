import React, { useEffect, useState } from 'react';
import { Lock, Loader2, AlertCircle } from 'lucide-react';
import {
  getAccessCooldownUntil,
  setAccessCooldownUntil,
  verifyAccessCode,
} from '../lib/api';

interface GuidesAccessGateProps {
  onAuthorized: () => void;
  backendConfigured: boolean;
}

function formatCountdown(seconds: number): string {
  const clamped = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  if (mins > 0) {
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }
  return `${secs}s`;
}

export const GuidesAccessGate: React.FC<GuidesAccessGateProps> = ({
  onAuthorized,
  backendConfigured,
}) => {
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attemptsRemaining, setAttemptsRemaining] = useState<number | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(() =>
    getAccessCooldownUntil()
  );
  const [cooldownSeconds, setCooldownSeconds] = useState<number>(() => {
    const initial = getAccessCooldownUntil();
    return initial ? Math.max(0, Math.ceil((initial - Date.now()) / 1000)) : 0;
  });

  useEffect(() => {
    if (!cooldownUntil) {
      setCooldownSeconds(0);
      return;
    }

    const updateRemaining = () => {
      const remaining = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      setCooldownSeconds(remaining);
      if (remaining <= 0) {
        setCooldownUntil(null);
        setAccessCooldownUntil(null);
        setError(null);
      }
    };

    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownUntil]);

  const isLockedOut = cooldownSeconds > 0;

  const handleCodeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 6);
    setCode(digitsOnly);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLockedOut) {
      return;
    }

    const trimmed = code.trim();
    if (!/^\d{6}$/.test(trimmed)) {
      setError('Enter a 6-digit numeric access code.');
      return;
    }

    setLoading(true);
    setError(null);
    setAttemptsRemaining(null);
    try {
      await verifyAccessCode(trimmed);
      setCode('');
      setCooldownUntil(null);
      setAccessCooldownUntil(null);
      onAuthorized();
    } catch (err) {
      const apiErr = err as Error & {
        status?: number;
        retryAfterSeconds?: number;
        attemptsRemaining?: number;
      };
      const message =
        err instanceof Error ? err.message : 'Unable to verify access code.';

      if (apiErr.status === 429) {
        const lockSec =
          typeof apiErr.retryAfterSeconds === 'number' && apiErr.retryAfterSeconds > 0
            ? apiErr.retryAfterSeconds
            : 15 * 60;
        const until = Date.now() + lockSec * 1000;
        setCooldownUntil(until);
        setAccessCooldownUntil(until);
        setAttemptsRemaining(0);
      } else if (typeof apiErr.attemptsRemaining === 'number') {
        setAttemptsRemaining(apiErr.attemptsRemaining);
      }

      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto mt-10 sm:mt-16 bg-white border border-slate-200 rounded-xl shadow-sm p-6 sm:p-8">
      <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 mb-5">
        <Lock className="w-5 h-5" />
      </div>

      <h1 className="text-xl font-semibold text-slate-900">Protected Study Guides</h1>
      <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
        Enter your 6-digit access code or sign in as an administrator to open the guides library.
      </p>

      {!backendConfigured && (
        <div
          role="status"
          className="mt-4 p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-relaxed flex gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <div>
            Supabase credentials are not configured yet. Set{' '}
            <code className="font-mono-num">SUPABASE_URL</code> and{' '}
            <code className="font-mono-num">SUPABASE_SERVICE_ROLE_KEY</code> on the server
            (and run the SQL migration) to enable access code verification.
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <div>
          <label
            htmlFor="access-code-input"
            className="block text-xs font-medium text-slate-700 mb-1.5"
          >
            6-Digit Access Code
          </label>
          <input
            id="access-code-input"
            type="password"
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            autoComplete="off"
            spellCheck={false}
            value={code}
            onChange={handleCodeChange}
            placeholder="000000"
            disabled={loading || isLockedOut}
            className="w-full px-3.5 py-2.5 text-sm font-mono-num tracking-[0.25em] bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-slate-900 focus:border-slate-900 disabled:bg-slate-50"
          />
        </div>

        {(error || isLockedOut) && (
          <div
            role="alert"
            className="p-3 rounded-md bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div>
                {isLockedOut
                  ? `Too many failed attempts. Try again in ${formatCountdown(cooldownSeconds)}.`
                  : error}
              </div>
              {!isLockedOut &&
                attemptsRemaining !== null &&
                attemptsRemaining > 0 &&
                attemptsRemaining <= 5 && (
                  <div className="text-red-600 font-medium">
                    {attemptsRemaining}{' '}
                    {attemptsRemaining === 1 ? 'attempt' : 'attempts'} remaining before temporary lockout.
                  </div>
                )}
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={loading || isLockedOut || code.length !== 6}
          className="w-full py-2.5 px-4 rounded-md bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Verifying...</span>
            </>
          ) : isLockedOut ? (
            <span>Locked ({formatCountdown(cooldownSeconds)})</span>
          ) : (
            <span>Continue</span>
          )}
        </button>
      </form>
    </div>
  );
};
