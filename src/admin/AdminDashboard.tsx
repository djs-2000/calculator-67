import React, { useState } from 'react';
import { LogOut } from '../components/Icons';
import { type StaffRole } from '../lib/api';
import { AccessCodeManager } from './AccessCodeManager';
import { GuidesManager } from './GuidesManager';
import { CategoryManager } from './CategoryManager';
import { StaffRoleManager } from './StaffRoleManager';

interface AdminDashboardProps {
  adminEmail: string;
  adminRole: StaffRole;
  onSignOut: () => void;
}

type AdminTab = 'codes' | 'guides' | 'categories' | 'staff';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  adminEmail,
  adminRole,
  onSignOut,
}) => {
  const isFullAdmin = adminRole === 'admin';
  const [tab, setTab] = useState<AdminTab>('codes');
  const activeTab: AdminTab = isFullAdmin ? tab : 'codes';

  const tabs: Array<{ id: AdminTab; label: string }> = isFullAdmin
    ? [
        { id: 'codes', label: 'Access Codes' },
        { id: 'guides', label: 'Guides' },
        { id: 'categories', label: 'Categories' },
        { id: 'staff', label: 'Code Managers' },
      ]
    : [{ id: 'codes', label: 'Access Codes' }];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              {isFullAdmin
                ? 'Administrator Dashboard'
                : 'Code Manager Dashboard'}
            </h1>
            <span
              className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                isFullAdmin
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-blue-50 text-blue-800 border-blue-200'
              }`}
            >
              {isFullAdmin ? 'Full Admin' : 'Codes Only'}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Signed in as{' '}
            <span className="font-medium text-slate-900">{adminEmail}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="px-3.5 py-2 rounded-md bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-medium inline-flex items-center gap-1.5"
        >
          <LogOut className="w-3.5 h-3.5" /> Sign Out
        </button>
      </div>

      {isFullAdmin && (
        <div
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg"
          role="tablist"
        >
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                activeTab === item.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {activeTab === 'codes' && <AccessCodeManager />}
      {isFullAdmin && activeTab === 'guides' && <GuidesManager />}
      {isFullAdmin && activeTab === 'categories' && <CategoryManager />}
      {isFullAdmin && activeTab === 'staff' && (
        <StaffRoleManager currentEmail={adminEmail} />
      )}
    </div>
  );
};
