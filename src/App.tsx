import { lazy, Suspense, useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { useRouter } from './lib/router';
import { isSupabaseClientConfigured, resolveBackendMode } from './lib/supabase';
import {
  getPortalUnlockedStorage,
  setPortalUnlockedStorage,
  signOutAccessSession,
} from './lib/api';
import { CalculatorPage } from './pages/CalculatorPage';

const CoursesPage = lazy(() =>
  import('./pages/CoursesPage').then((m) => ({ default: m.CoursesPage }))
);
const CourseReviewPage = lazy(() =>
  import('./pages/CourseReviewPage').then((m) => ({ default: m.CourseReviewPage }))
);
const FormulasPage = lazy(() =>
  import('./pages/FormulasPage').then((m) => ({ default: m.FormulasPage }))
);
const GuidesPage = lazy(() =>
  import('./pages/GuidesPage').then((m) => ({ default: m.GuidesPage }))
);
const GuideDetailPage = lazy(() =>
  import('./pages/GuideDetailPage').then((m) => ({ default: m.GuideDetailPage }))
);
const AdminPage = lazy(() =>
  import('./pages/AdminPage').then((m) => ({ default: m.AdminPage }))
);

export default function App() {
  const { pathname, navigate } = useRouter();
  const [backendConfigured, setBackendConfigured] = useState(
    isSupabaseClientConfigured
  );
  const [portalUnlocked, setPortalUnlocked] = useState(() =>
    getPortalUnlockedStorage()
  );
  const [, setGuidesAuthorized] = useState(false);

  useEffect(() => {
    const mode = resolveBackendMode();
    if (mode === 'supabase') {
      setBackendConfigured(isSupabaseClientConfigured);
      return;
    }

    fetch('/api/health')
      .then((res) => {
        const ct = res.headers.get('content-type') ?? '';
        if (!res.ok || !ct.includes('application/json')) {
          throw new Error('Health endpoint unavailable');
        }
        return res.json();
      })
      .then((data: { supabaseConfigured?: boolean }) => {
        setBackendConfigured(Boolean(data.supabaseConfigured));
      })
      .catch(() => {
        setBackendConfigured(false);
      });
  }, []);

  const isPublicMathRoute =
    pathname === '/' ||
    pathname === '/courses' ||
    pathname.startsWith('/courses/') ||
    pathname === '/formulas';

  const effectivePath = portalUnlocked || isPublicMathRoute ? pathname : '/';

  const guideSlug = effectivePath.startsWith('/guides/')
    ? decodeURIComponent(effectivePath.slice('/guides/'.length).split('/')[0] ?? '')
    : '';

  const courseSegments = effectivePath.startsWith('/courses/')
    ? effectivePath
        .slice('/courses/'.length)
        .split('/')
        .filter(Boolean)
        .map(decodeURIComponent)
    : [];

  const handleUnlockPortal = () => {
    setPortalUnlockedStorage(true);
    setPortalUnlocked(true);
    navigate('/guides');
  };

  const handleLockAll = () => {
    setPortalUnlockedStorage(false);
    void signOutAccessSession();
    setPortalUnlocked(false);
    setGuidesAuthorized(false);
    navigate('/');
  };

  const isKnownRoute =
    effectivePath === '/' ||
    effectivePath === '/courses' ||
    (effectivePath.startsWith('/courses/') && courseSegments.length >= 1) ||
    effectivePath === '/formulas' ||
    (portalUnlocked && effectivePath === '/guides') ||
    (portalUnlocked && effectivePath.startsWith('/guides/') && Boolean(guideSlug)) ||
    (portalUnlocked && effectivePath === '/admin');

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col">
      <Navbar
        pathname={effectivePath}
        onNavigate={navigate}
        showHiddenNav={portalUnlocked}
        actionButton={
          portalUnlocked ? { label: 'Lock', onClick: handleLockAll } : null
        }
      />

      <main className="flex-1">
        <Suspense
          fallback={
            <div className="min-h-[40vh] flex items-center justify-center text-xs text-slate-500">
              Loading section...
            </div>
          }
        >
          {effectivePath === '/' && (
            <CalculatorPage
              onSecretSequence={handleUnlockPortal}
              onNavigate={navigate}
            />
          )}

          {effectivePath === '/courses' && <CoursesPage onNavigate={navigate} />}

          {effectivePath.startsWith('/courses/') && courseSegments.length >= 1 && (
            <CourseReviewPage
              courseSlug={courseSegments[0]}
              pageSlug={courseSegments[1]}
              onNavigate={navigate}
            />
          )}

          {effectivePath === '/formulas' && <FormulasPage onNavigate={navigate} />}

          {portalUnlocked && effectivePath === '/guides' && (
            <GuidesPage
              backendConfigured={backendConfigured}
              onNavigate={navigate}
              onAuthChange={setGuidesAuthorized}
            />
          )}

          {portalUnlocked && effectivePath.startsWith('/guides/') && guideSlug && (
            <GuideDetailPage
              slug={guideSlug}
              backendConfigured={backendConfigured}
              onNavigate={navigate}
              onAuthChange={setGuidesAuthorized}
            />
          )}

          {portalUnlocked && effectivePath === '/admin' && (
            <AdminPage backendConfigured={backendConfigured} />
          )}

          {!isKnownRoute && (
            <CalculatorPage
              onSecretSequence={handleUnlockPortal}
              onNavigate={navigate}
            />
          )}
        </Suspense>
      </main>
    </div>
  );
}
