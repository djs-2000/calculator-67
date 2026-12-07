import React, { useMemo, useState } from 'react';
import { Ban, Search } from '../components/Icons';
import { type AccessCodeRecord } from '../guides/types';

interface AccessCodeTableProps {
  codes: AccessCodeRecord[];
  loading: boolean;
  onRevoke: (id: string) => void;
  onRevokeBatch?: (batchId: string) => void;
}

type StatusFilter = 'all' | 'active' | 'bound' | 'inactive';

function getCodeStatus(c: AccessCodeRecord): 'Revoked' | 'Expired' | 'Bound to Browser' | 'Used' | 'Active' {
  const expired =
    Boolean(c.expires_at) && new Date(c.expires_at!).getTime() <= Date.now();
  if (!c.is_active || c.revoked_at) return 'Revoked';
  if (expired) return 'Expired';
  if (c.is_browser_bound) return 'Bound to Browser';
  if (c.used_at) return 'Used';
  return 'Active';
}

export const AccessCodeTable: React.FC<AccessCodeTableProps> = ({
  codes,
  loading,
  onRevoke,
  onRevokeBatch,
}) => {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');

  const batchActiveCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of codes) {
      if (!c.batch_id) continue;
      const st = getCodeStatus(c);
      if (st === 'Active' || st === 'Bound to Browser' || st === 'Used') {
        counts.set(c.batch_id, (counts.get(c.batch_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [codes]);

  const filteredCodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return codes.filter((c) => {
      const st = getCodeStatus(c);
      if (filter === 'active' && st !== 'Active') return false;
      if (filter === 'bound' && st !== 'Bound to Browser' && st !== 'Used') return false;
      if (filter === 'inactive' && st !== 'Revoked' && st !== 'Expired') return false;
      if (q) {
        const hay = `${c.code_prefix} ${c.label ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [codes, filter, query]);

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h3 className="text-sm font-semibold text-slate-900">Issued Access Codes</h3>
          <span className="text-xs font-mono-num text-slate-500">
            {filteredCodes.length === codes.length
              ? `${codes.length} total`
              : `${filteredCodes.length} of ${codes.length}`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter prefix or label..."
              aria-label="Filter access codes"
              className="pl-8 pr-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900 w-44"
            />
          </div>

          <select
            aria-label="Filter by status"
            value={filter}
            onChange={(e) => setFilter(e.target.value as StatusFilter)}
            className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900"
          >
            <option value="all">All statuses</option>
            <option value="active">Active (unused)</option>
            <option value="bound">Bound / Used</option>
            <option value="inactive">Revoked / Expired</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="p-8 text-center text-xs text-slate-500">
          Loading access codes...
        </div>
      ) : filteredCodes.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500">
          {codes.length === 0 ? 'No access codes generated yet.' : 'No access codes match this filter.'}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-4 font-medium">Prefix</th>
                <th className="py-2.5 px-4 font-medium">Label</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
                <th className="py-2.5 px-4 font-medium">Created</th>
                <th className="py-2.5 px-4 font-medium">Expires</th>
                <th className="py-2.5 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredCodes.map((c) => {
                const statusLabel = getCodeStatus(c);
                const canRevoke =
                  statusLabel === 'Active' ||
                  statusLabel === 'Bound to Browser' ||
                  statusLabel === 'Used';
                const boundTimestamp = c.bound_at ?? c.used_at;
                const batchActiveCount = c.batch_id ? (batchActiveCounts.get(c.batch_id) ?? 0) : 0;

                return (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono-num font-medium text-slate-900">
                      {c.code_prefix}
                      {'•'.repeat(Math.max(4, 6 - c.code_prefix.length))}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">
                      {c.label || '—'}
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`font-medium ${
                          statusLabel === 'Active'
                            ? 'text-emerald-700'
                            : statusLabel === 'Bound to Browser'
                              ? 'text-indigo-700'
                              : statusLabel === 'Used'
                                ? 'text-amber-700'
                                : 'text-slate-500'
                        }`}
                      >
                        {statusLabel}
                      </span>
                      {boundTimestamp && statusLabel !== 'Revoked' && (
                        <div className="text-[11px] font-mono-num text-slate-400">
                          {new Date(boundTimestamp).toLocaleString()}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-slate-600">
                      {new Date(c.created_at).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 font-mono-num text-slate-600">
                      {c.expires_at
                        ? new Date(c.expires_at).toLocaleString()
                        : 'Never'}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {canRevoke ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onRevoke(c.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-red-700 hover:bg-red-50 border border-red-200 font-medium"
                          >
                            <Ban className="w-3 h-3" />{' '}
                            {statusLabel === 'Bound to Browser' || statusLabel === 'Used'
                              ? 'Revoke Code'
                              : 'Revoke'}
                          </button>
                          {onRevokeBatch && c.batch_id && batchActiveCount > 1 && (
                            <button
                              type="button"
                              onClick={() => onRevokeBatch(c.batch_id!)}
                              title={`Revoke all ${batchActiveCount} active codes in this batch`}
                              className="inline-flex items-center px-2 py-1 rounded text-slate-700 hover:bg-slate-100 border border-slate-200 font-medium"
                            >
                              Revoke Batch ({batchActiveCount})
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
