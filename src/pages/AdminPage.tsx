import React, { useState, useEffect, useCallback } from 'react';
import { Loader2 } from '../components/Icons';
import { supabase } from '../lib/supabase';
import { verifyAdminRole, type StaffRole } from '../lib/api';
import { AdminLogin } from '../admin/AdminLogin';
import { AdminDashboard } from '../admin/AdminDashboard';

interface AdminPageProps {
  backendConfigured: boolean;
}

export const AdminPage: React.FC<AdminPageProps> = ({ backendConfigured }) => {
  const [checking, setChecking] = useState(true);
  const [staff, setStaff] = useState<{ email: string; role: StaffRole } | null>(
    null
  );

  const checkSession = useCallback(async () => {
    if (!supabase || !backendConfigured) {
      setStaff(null);
      setChecking(false);
      return;
    }

    setChecking(true);
    try {
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        setStaff(null);
        return;
      }
      const res = await verifyAdminRole();
      setStaff({ email: res.admin.email, role: res.admin.role });
    } catch {
      setStaff(null);
    } finally {
      setChecking(false);
    }
  }, [backendConfigured]);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  const handleSignOut = async () => {
    if (supabase) {
      await supabase.auth.signOut().catch(() => undefined);
    }
    setStaff(null);
  };

  if (checking) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center text-sm text-slate-600 gap-2">
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Verifying session...</span>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      {staff ? (
        <AdminDashboard
          adminEmail={staff.email}
          adminRole={staff.role}
          onSignOut={handleSignOut}
        />
      ) : (
        <AdminLogin
          backendConfigured={backendConfigured}
          onAuthenticated={(authStaff) => setStaff(authStaff)}
        />
      )}
    </div>
  );
};
