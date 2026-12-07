import React, { useState, useEffect, useCallback } from 'react';
import { Loader2 } from '../components/Icons';
import {
  fetchProtectedCatalog,
  clearStoredAccessSession,
  signOutAccessSession,
} from '../lib/api';
import { supabase } from '../lib/supabase';
import { type GuideCategory, type GuideItem } from '../guides/types';
import { mergeDefaultEmbeddedModules } from '../guides/defaultEmbeddedModules';
import { GuidesAccessGate } from '../guides/GuidesAccessGate';
import { getAcademicSupplement } from '../guides/academicSupplements';
import { ReadingEssay } from '../guides/ReadingEssay';
import { SimulationViewport } from '../guides/SimulationViewport';

interface GuideDetailPageProps {
  slug: string;
  backendConfigured: boolean;
  onNavigate: (to: string) => void;
  onAuthChange?: (authorized: boolean) => void;
}

export const GuideDetailPage: React.FC<GuideDetailPageProps> = ({
  slug,
  backendConfigured,
  onNavigate,
  onAuthChange,
}) => {
  const [checking, setChecking] = useState(true);
  const [authorized, setAuthorized] = useState(false);
  const [moduleItem, setModuleItem] = useState<GuideItem | null>(null);
  const [categoryName, setCategoryName] = useState('General');
  const [diagramRevealed, setDiagramRevealed] = useState(false);

  const loadModule = useCallback(async () => {
    setChecking(true);
    try {
      const data = await fetchProtectedCatalog();
      if (!Array.isArray(data.guides) || !Array.isArray(data.categories)) {
        throw new Error('Authorization required.');
      }
      const mergedGuides = mergeDefaultEmbeddedModules(data.guides, data.categories);
      const found = mergedGuides.find((g) => g.slug === slug) ?? null;
      const cat = data.categories.find(
        (c: GuideCategory) => c.id === found?.category_id
      );
      setModuleItem(found);
      setCategoryName(cat?.name ?? 'General');
      setAuthorized(true);
      setDiagramRevealed(false);
      onAuthChange?.(true);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 401 || status === 403) {
        clearStoredAccessSession();
      }
      setModuleItem(null);
      setAuthorized(false);
      onAuthChange?.(false);
    } finally {
      setChecking(false);
    }
  }, [slug, onAuthChange]);

  const handleSignOut = useCallback(async () => {
    await signOutAccessSession();
    if (supabase) {
      await supabase.auth.signOut().catch(() => undefined);
    }
    setModuleItem(null);
    setAuthorized(false);
    onAuthChange?.(false);
    onNavigate('/guides');
  }, [onAuthChange, onNavigate]);

  useEffect(() => {
    loadModule();
  }, [loadModule]);

  if (checking) {
    return (
      <div
        className="min-h-[50vh] flex items-center justify-center text-sm gap-2 bg-white"
        style={{ fontFamily: "Georgia, 'Times New Roman', serif", color: '#333333' }}
      >
        <Loader2 className="w-4 h-4 animate-spin" />
        <span>Loading reading assignment...</span>
      </div>
    );
  }

  if (!authorized) {
    return (
      <div className="max-w-[800px] mx-auto px-4 sm:px-6 py-8 bg-white">
        <GuidesAccessGate
          backendConfigured={backendConfigured}
          onAuthorized={loadModule}
        />
      </div>
    );
  }

  if (!moduleItem) {
    return (
      <div
        className="max-w-[800px] mx-auto px-4 sm:px-6 py-12 bg-white"
        style={{ fontFamily: "Georgia, 'Times New Roman', serif", color: '#333333' }}
      >
        <h1 className="text-xl font-normal">Module Not Found</h1>
        <p className="mt-2 text-sm leading-relaxed">
          This module entry may have been removed or archived from the curriculum index.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/guides')}
          className="mt-4 text-sm underline underline-offset-4 bg-transparent p-0 cursor-pointer"
          style={{ color: '#333333' }}
        >
          ← Return to Module Index
        </button>
      </div>
    );
  }

  const supplement = getAcademicSupplement(moduleItem.slug);

  return (
    <article
      className="max-w-[800px] mx-auto px-6 py-10 bg-white space-y-8"
      style={{
        fontFamily: "Georgia, 'Times New Roman', serif",
        color: '#333333',
        backgroundColor: '#ffffff',
      }}
    >
      <ReadingEssay
        moduleItem={moduleItem}
        categoryName={categoryName}
        supplement={supplement}
        onReturn={() => onNavigate('/guides')}
        onSignOut={handleSignOut}
      />

      <SimulationViewport
        moduleItem={moduleItem}
        revealed={diagramRevealed}
        onRevealChange={setDiagramRevealed}
      />

      <section className="pt-6 border-t border-[#e0e0e0] space-y-3 text-sm text-[#333333]">
        <h2 className="text-base font-normal text-[#333333]">
          Post-Simulation Analysis Prompts
        </h2>
        <ol className="list-decimal pl-6 space-y-2 leading-relaxed text-[#4a4a4a]">
          {supplement.questions.map((q, idx) => (
            <li key={idx}>{q}</li>
          ))}
        </ol>
      </section>
    </article>
  );
};
