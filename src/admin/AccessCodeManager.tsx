import React, { useState, useEffect, useCallback } from 'react';
import { Copy, Check, RefreshCw, Plus, Loader2, Download } from '../components/Icons';
import {
  fetchAdminAccessCodes,
  createOrRotateAccessCode,
  revokeAccessCode,
  revokeAccessCodeBatch,
} from '../lib/api';
import { type AccessCodeRecord } from '../guides/types';
import { AccessCodeTable } from './AccessCodeTable';

interface GeneratedBatchItem {
  code: string;
  label: string | null;
  expiresAt: string | null;
}

const BULK_PRESETS = [5, 10, 25, 50, 100];

function escapeCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const AccessCodeManager: React.FC = () => {
  const [codes, setCodes] = useState<AccessCodeRecord[]>([]);
  const [browserBindingSupported, setBrowserBindingSupported] = useState(true);
  const [batchSupported, setBatchSupported] = useState(true);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [bulkCount, setBulkCount] = useState<string>('10');
  const [numberLabels, setNumberLabels] = useState(true);
  const [revokeExistingOnBulk, setRevokeExistingOnBulk] = useState(false);

  const [label, setLabel] = useState('');
  const [expiryUnit, setExpiryUnit] = useState<'minutes' | 'hours' | 'days' | 'datetime'>('hours');
  const [expiryAmount, setExpiryAmount] = useState<string>('');
  const [expiryDateTime, setExpiryDateTime] = useState<string>('');

  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [generatedBatch, setGeneratedBatch] = useState<GeneratedBatchItem[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCodes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminAccessCodes();
      setCodes(data.codes);
      setBrowserBindingSupported(data.browserBindingSupported !== false);
      setBatchSupported(data.batchSupported !== false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load access codes.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCodes();
  }, [loadCodes]);

  const resolveExpiration = () => {
    let expiresInHours: number | null = null;
    let expiresInMinutes: number | null = null;
    let expiresAt: string | null = null;

    if (expiryUnit === 'datetime') {
      const trimmedDt = expiryDateTime.trim();
      if (trimmedDt) {
        const parsed = new Date(trimmedDt);
        const diffMs = parsed.getTime() - Date.now();
        if (Number.isNaN(parsed.getTime()) || diffMs <= 0) {
          throw new Error('Expiration date and time must be in the future.');
        }
        expiresAt = parsed.toISOString();
        expiresInHours = Math.max(diffMs / (60 * 60 * 1000), 1 / 60);
      }
    } else {
      const trimmedAmt = expiryAmount.trim();
      if (trimmedAmt) {
        const num = Number(trimmedAmt);
        if (!Number.isFinite(num) || num <= 0) {
          throw new Error(
            'Enter a valid positive expiration duration, or leave blank for none.'
          );
        }
        if (expiryUnit === 'minutes') {
          expiresInMinutes = num;
          expiresInHours = num / 60;
        } else if (expiryUnit === 'days') {
          expiresInHours = num * 24;
        } else {
          expiresInHours = num;
        }
      }
    }

    return { expiresInHours, expiresInMinutes, expiresAt };
  };

  const handleAction = async (action: 'generate' | 'rotate' | 'bulk') => {
    setSubmitting(true);
    setError(null);
    setCopiedKey(null);
    try {
      const expiration = resolveExpiration();

      let count = 1;
      if (action === 'bulk') {
        const parsedCount = Number(bulkCount.trim());
        if (!Number.isInteger(parsedCount) || parsedCount < 2 || parsedCount > 100) {
          setError('Mass generator quantity must be a whole number between 2 and 100.');
          setSubmitting(false);
          return;
        }
        count = parsedCount;
      }

      const res = await createOrRotateAccessCode({
        action,
        count,
        label: label.trim() || undefined,
        numberLabels,
        revokeExisting: action === 'bulk' ? revokeExistingOnBulk : undefined,
        ...expiration,
      });

      const plaintextList =
        res.plaintextCodes && res.plaintextCodes.length > 0
          ? res.plaintextCodes
          : [res.plaintextCode];

      if (action === 'bulk' && plaintextList.length < count) {
        setError(
          `Your deployed admin-access-codes Edge Function only generated ${plaintextList.length} code instead of ${count}. Download the updated project (or update supabase/functions/admin-access-codes/index.ts) and redeploy it.`
        );
      }

      if (plaintextList.length > 1) {
        setGeneratedCode(null);
        setGeneratedBatch(
          plaintextList.map((code, idx) => ({
            code,
            label: res.codes?.[idx]?.label ?? null,
            expiresAt: res.codes?.[idx]?.expires_at ?? res.code.expires_at ?? null,
          }))
        );
      } else {
        setGeneratedBatch([]);
        setGeneratedCode(plaintextList[0]);
      }

      setLabel('');
      await loadCodes();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (id: string) => {
    setError(null);
    try {
      await revokeAccessCode(id);
      await loadCodes();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke code.');
    }
  };

  const handleRevokeBatch = async (batchId: string) => {
    setError(null);
    try {
      await revokeAccessCodeBatch(batchId);
      await loadCodes();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke batch.');
    }
  };

  const copyText = async (text: string, key: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2000);
  };

  const handleDownloadCsv = () => {
    if (generatedBatch.length === 0) return;
    const header = ['code', 'label', 'expires_at'].join(',');
    const rows = generatedBatch.map((item) =>
      [
        escapeCsvCell(item.code),
        escapeCsvCell(item.label ?? ''),
        escapeCsvCell(item.expiresAt ? new Date(item.expiresAt).toISOString() : 'Never'),
      ].join(',')
    );
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `access-codes-${dateStamp}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Generate or Rotate 6-Digit Access Codes
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Codes are 6-digit numbers. Each code locks to the first browser that uses it until it
              expires or is revoked. Plaintext codes are never stored in the database.
            </p>
          </div>

          <div
            className="inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-md shrink-0"
            role="tablist"
            aria-label="Generator mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'single'}
              onClick={() => {
                setMode('single');
                setError(null);
              }}
              className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                mode === 'single'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Single Code
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'bulk'}
              onClick={() => {
                setMode('bulk');
                setError(null);
              }}
              className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                mode === 'bulk'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Mass Generator
            </button>
          </div>
        </div>

        {!browserBindingSupported && (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2">
            Database migration 008_mass_access_codes.sql (or 006_browser_bound_access_codes.sql) has
            not been applied yet. Run it in your Supabase SQL Editor and deploy the updated
            admin-access-codes Edge Function.
          </p>
        )}

        {browserBindingSupported && !batchSupported && (
          <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded px-3 py-2">
            Run migration <code className="font-mono-num">008_mass_access_codes.sql</code> in
            Supabase SQL Editor to enable batch grouping and one-click batch revocation.
          </p>
        )}

        {mode === 'bulk' && (
          <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-36">
                <label
                  htmlFor="bulk-count"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Quantity (2–100)
                </label>
                <input
                  id="bulk-count"
                  type="number"
                  min={2}
                  max={100}
                  step={1}
                  value={bulkCount}
                  onChange={(e) => setBulkCount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-num bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
                {BULK_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setBulkCount(String(preset))}
                    className={`px-2.5 py-1.5 rounded text-xs font-mono-num font-medium border transition-colors ${
                      bulkCount === String(preset)
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-2 pt-0.5">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={numberLabels}
                  onChange={(e) => setNumberLabels(e.target.checked)}
                  className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                Number labels sequentially (#1, #2…)
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={revokeExistingOnBulk}
                  onChange={(e) => setRevokeExistingOnBulk(e.target.checked)}
                  className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                Revoke currently active codes first
              </label>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="code-label"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              {mode === 'bulk' ? 'Batch label prefix (optional)' : 'Label (optional)'}
            </label>
            <input
              id="code-label"
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={mode === 'bulk' ? 'e.g. Period 3' : 'e.g. Friday session'}
              maxLength={80}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>

          <div>
            <label
              htmlFor="code-expiry"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Expiration (optional)
            </label>
            <div className="flex gap-2">
              {expiryUnit === 'datetime' ? (
                <input
                  id="code-expiry"
                  type="datetime-local"
                  value={expiryDateTime}
                  onChange={(e) => setExpiryDateTime(e.target.value)}
                  className="flex-1 min-w-0 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              ) : (
                <input
                  id="code-expiry"
                  type="number"
                  min="1"
                  step="any"
                  value={expiryAmount}
                  onChange={(e) => setExpiryAmount(e.target.value)}
                  placeholder="No expiration (leave blank)"
                  className="flex-1 min-w-0 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900"
                />
              )}
              <select
                aria-label="Expiration unit"
                value={expiryUnit}
                onChange={(e) =>
                  setExpiryUnit(e.target.value as 'minutes' | 'hours' | 'days' | 'datetime')
                }
                className="px-2.5 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900 shrink-0"
              >
                <option value="minutes">Minutes</option>
                <option value="hours">Hours</option>
                <option value="days">Days</option>
                <option value="datetime">Exact date &amp; time</option>
              </select>
            </div>
          </div>
        </div>

        {mode === 'single' ? (
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleAction('rotate')}
              className="px-4 py-2 rounded-md bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Rotate Active Code
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => handleAction('generate')}
              className="px-4 py-2 rounded-md bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 border border-slate-300 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Generate Access Code
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleAction('bulk')}
              className="px-4 py-2 rounded-md bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              Generate {bulkCount.trim() || '0'} Codes
            </button>
          </div>
        )}

        {generatedCode && (
          <div className="p-4 rounded-md bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-emerald-900">
                New browser-bound access code (copy now — plaintext is not stored):
              </p>
              <p className="mt-1 text-lg font-mono-num font-bold text-emerald-950 tracking-wider">
                {generatedCode}
              </p>
            </div>
            <button
              type="button"
              onClick={() => copyText(generatedCode, 'single')}
              className="px-3.5 py-2 rounded-md bg-white border border-emerald-300 text-emerald-900 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-emerald-100/60"
            >
              {copiedKey === 'single' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedKey === 'single' ? 'Copied' : 'Copy Code'}
            </button>
          </div>
        )}

        {generatedBatch.length > 0 && (
          <div className="p-4 rounded-md bg-emerald-50 border border-emerald-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-emerald-950">
                  Generated {generatedBatch.length} Browser-Bound Access Codes
                </p>
                <p className="text-xs text-emerald-800">
                  Copy or export now — plaintext codes are not stored after leaving this view.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      generatedBatch.map((i) => i.code).join('\n'),
                      'batch-all'
                    )
                  }
                  className="px-3 py-1.5 rounded-md bg-white border border-emerald-300 text-emerald-900 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-emerald-100/60"
                >
                  {copiedKey === 'batch-all' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedKey === 'batch-all' ? 'Copied All' : 'Copy All Codes'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="px-3 py-1.5 rounded-md bg-white border border-emerald-300 text-emerald-900 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-emerald-100/60"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download CSV
                </button>
              </div>
            </div>

            <div className="max-h-72 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 pr-1">
              {generatedBatch.map((item, idx) => {
                const key = `item-${idx}`;
                return (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => copyText(item.code, key)}
                    title="Click to copy code"
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-white border border-emerald-200 hover:border-emerald-400 text-left transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-mono-num font-bold text-emerald-950 tracking-wider">
                        {item.code}
                      </div>
                      {item.label && (
                        <div className="text-[11px] text-emerald-800 truncate">
                          {item.label}
                        </div>
                      )}
                    </div>
                    {copiedKey === key ? (
                      <Check className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {error && (
          <p className="text-xs text-red-600" role="alert">
            {error}
          </p>
        )}
      </div>

      <AccessCodeTable
        codes={codes}
        loading={loading}
        onRevoke={handleRevoke}
        onRevokeBatch={handleRevokeBatch}
      />
    </div>
  );
};
