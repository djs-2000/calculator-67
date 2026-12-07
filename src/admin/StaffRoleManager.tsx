import React, { useState, useEffect, useCallback } from 'react';
import {
  Plus,
  Trash2,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Shield,
} from '../components/Icons';
import {
  fetchAdminStaff,
  addCodeManager,
  removeCodeManager,
  type StaffAccount,
} from '../lib/api';

interface StaffRoleManagerProps {
  currentEmail: string;
}

export const StaffRoleManager: React.FC<StaffRoleManagerProps> = ({
  currentEmail,
}) => {
  const [staff, setStaff] = useState<StaffAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadStaff = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminStaff();
      setStaff(data.staff);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load staff accounts.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStaff();
  }, [loadStaff]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail) return;

    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await addCodeManager({
        email: cleanEmail,
        password: password ? password : undefined,
      });
      setEmail('');
      setPassword('');
      setFeedback(
        res.createdAuthUser
          ? `Created login and granted Code Manager access to ${res.staff.email}.`
          : `Granted Code Manager access to ${res.staff.email}.`
      );
      await loadStaff();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to add Code Manager.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async (member: StaffAccount) => {
    setRemovingId(member.user_id);
    setError(null);
    setFeedback(null);
    try {
      await removeCodeManager(member.user_id);
      setFeedback(`Removed Code Manager access for ${member.email}.`);
      await loadStaff();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to remove access.'
      );
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 shrink-0">
            <Shield className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Add Code Manager
            </h2>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed max-w-2xl">
              Grant a teammate restricted access to generate, export, and revoke
              visitor access codes. Code Managers can sign in at{' '}
              <code className="font-mono-num">/admin</code>, but cannot view or
              modify Guides, Categories, or Staff Roles.
            </p>
          </div>
        </div>

        <form
          onSubmit={handleAdd}
          className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
        >
          <div>
            <label
              htmlFor="staff-email"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Teammate Email
            </label>
            <input
              id="staff-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="friend@example.com"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>

          <div>
            <label
              htmlFor="staff-password"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Initial Password (for new logins)
            </label>
            <input
              id="staff-password"
              type="password"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="8+ chars (optional if existing user)"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-slate-900"
            />
          </div>

          <div>
            <button
              type="submit"
              disabled={submitting || !email.trim()}
              className="w-full sm:w-auto px-4 py-2 rounded-md bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              <span>Add Code Manager</span>
            </button>
          </div>
        </form>

        {error && (
          <div
            role="alert"
            className="mt-4 p-3 rounded-md bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {feedback && (
          <div
            role="status"
            className="mt-4 p-3 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{feedback}</span>
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            Staff &amp; Role Assignments ({staff.length})
          </h3>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Loading staff roles...
          </div>
        ) : staff.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No staff records found.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {staff.map((member) => {
              const isFullAdmin = member.role === 'admin';
              const isSelf =
                member.email.toLowerCase() === currentEmail.toLowerCase();

              return (
                <div
                  key={member.user_id}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-slate-900">
                        {member.email}
                      </span>
                      {isSelf && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                          You
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {isFullAdmin
                        ? 'Full Administrator — Access Codes, Guides, Categories & Staff'
                        : 'Code Manager — Access Codes only (Generate, Export, Revoke)'}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span
                      className={`px-2.5 py-1 rounded text-xs font-medium border ${
                        isFullAdmin
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-blue-50 text-blue-800 border-blue-200'
                      }`}
                    >
                      {isFullAdmin ? 'Full Admin' : 'Code Manager'}
                    </span>

                    {!isFullAdmin && !isSelf && (
                      <button
                        type="button"
                        onClick={() => handleRemove(member)}
                        disabled={removingId === member.user_id}
                        className="px-2.5 py-1 rounded border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-medium inline-flex items-center gap-1 disabled:opacity-60"
                      >
                        {removingId === member.user_id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
