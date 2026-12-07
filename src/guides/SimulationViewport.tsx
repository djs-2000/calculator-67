import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from '../components/Icons';
import { type GuideItem } from './types';
import { GridPathCanvas } from './interactive/GridPathCanvas';
import { MatrixMergeBoard } from './interactive/MatrixMergeBoard';
import { ReflectionCanvas } from './interactive/ReflectionCanvas';
import { DeductionGrid } from './interactive/DeductionGrid';

interface SimulationViewportProps {
  moduleItem: GuideItem;
  revealed: boolean;
  onRevealChange: (revealed: boolean) => void;
}

export const SimulationViewport: React.FC<SimulationViewportProps> = ({
  moduleItem,
  revealed,
  onRevealChange,
}) => {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cssFullscreen, setCssFullscreen] = useState(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const focusSimulationIframe = useCallback(() => {
    const frame = iframeRef.current;
    if (!frame) return;
    try {
      frame.focus({ preventScroll: true });
      frame.contentWindow?.focus();
    } catch {
      // Ignore cross-origin focus errors
    }
  }, []);

  const toggleFullscreen = useCallback(async () => {
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
      setCssFullscreen(false);
      setIsFullscreen(false);
      setTimeout(focusSimulationIframe, 60);
      return;
    }
    if (cssFullscreen) {
      setCssFullscreen(false);
      setIsFullscreen(false);
      setTimeout(focusSimulationIframe, 60);
      return;
    }

    const target = viewportRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    if (target?.requestFullscreen) {
      try {
        await target.requestFullscreen();
        setIsFullscreen(true);
        setTimeout(focusSimulationIframe, 60);
        return;
      } catch {
        // Fallback for browsers such as iPad Safari that restrict element fullscreen
      }
    } else if (target?.webkitRequestFullscreen) {
      try {
        await target.webkitRequestFullscreen();
        setIsFullscreen(true);
        setTimeout(focusSimulationIframe, 60);
        return;
      } catch {
        // Fallback below
      }
    }

    setCssFullscreen(true);
    setIsFullscreen(true);
    setTimeout(focusSimulationIframe, 60);
  }, [cssFullscreen, focusSimulationIframe]);

  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active || cssFullscreen);
      if (active) {
        setTimeout(focusSimulationIframe, 60);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && cssFullscreen) {
        setCssFullscreen(false);
        setIsFullscreen(false);
        return;
      }

      if (e.altKey && e.key.toLowerCase() === 'f' && revealed && moduleItem.mode === 'embed') {
        e.preventDefault();
        void toggleFullscreen();
        return;
      }

      if (
        revealed &&
        moduleItem.mode === 'embed' &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === ' ')
      ) {
        const target = e.target as HTMLElement | null;
        if (
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement ||
          target instanceof HTMLButtonElement ||
          target instanceof HTMLAnchorElement
        ) {
          return;
        }
        e.preventDefault();
        focusSimulationIframe();
      }
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      if (e.data && typeof e.data === 'object' && e.data.type === 'kbd-toggle-fullscreen') {
        void toggleFullscreen();
      }
    };

    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('message', onMessage);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('message', onMessage);
    };
  }, [cssFullscreen, focusSimulationIframe, moduleItem.mode, revealed, toggleFullscreen]);

  useEffect(() => {
    if (revealed && moduleItem.mode === 'embed') {
      const id = window.setTimeout(focusSimulationIframe, 80);
      return () => window.clearTimeout(id);
    }
  }, [revealed, moduleItem.mode, focusSimulationIframe]);

  const renderInteractiveModule = () => {
    switch (moduleItem.slug) {
      case 'grid-path':
        return <GridPathCanvas />;
      case 'powers-merge':
        return <MatrixMergeBoard />;
      case 'elastic-reflection':
        return <ReflectionCanvas />;
      case 'adjacency-deduction':
        return <DeductionGrid />;
      default:
        return (
          <p className="text-sm py-8 text-center italic">
            Interactive diagram is not registered for this module identifier.
          </p>
        );
    }
  };

  return (
    <section className="pt-6 space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-normal text-[#333333]">
          Figure 1.1: {moduleItem.title}
        </h2>
        <p className="text-sm italic text-[#555555]">
          Interactive computational diagram illustrating state transitions, accuracy rate
          tracking, and phase progression.
        </p>
      </div>

      {!revealed ? (
        <div className="py-12 px-6 bg-white text-center space-y-4">
          <p className="text-xs uppercase tracking-widest text-[#666666]">
            Read First
          </p>
          <h3 className="text-base font-normal text-[#333333]">
            Prerequisite Reading Verification
          </h3>
          <p className="text-sm text-[#4a4a4a] max-w-md mx-auto leading-relaxed">
            Ensure you have reviewed the reading passage and governing equations above
            before activating the interactive diagram.
          </p>
          <div className="pt-2 flex items-center justify-center gap-6">
            {moduleItem.mode === 'external' && moduleItem.external_url ? (
              <a
                href={moduleItem.external_url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm underline underline-offset-4 text-[#333333]"
              >
                Launch Simulation ↗
              </a>
            ) : (
              <button
                type="button"
                onClick={() => onRevealChange(true)}
                className="text-sm underline underline-offset-4 bg-transparent p-0 cursor-pointer text-[#333333]"
              >
                {moduleItem.mode === 'embed' ? 'Launch Simulation →' : 'Begin Exercise →'}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-white py-4">
          {moduleItem.mode === 'builtin' && renderInteractiveModule()}

          {moduleItem.mode === 'embed' && (() => {
            const raw = (moduleItem.embed_url ?? '').trim();
            const isValidSelfHostedModule = /^\/modules\/[a-z0-9-]+\/[^?#]*\.html?(?:[?#].*)?$/i.test(raw);
            let isValidExternal = false;
            if (/^https?:\/\//i.test(raw)) {
              try {
                const parsed = new URL(raw);
                isValidExternal =
                  typeof window === 'undefined' ||
                  parsed.origin !== window.location.origin ||
                  /^\/modules\/[a-z0-9-]+\/[^?#]*\.html?$/i.test(parsed.pathname);
              } catch {
                isValidExternal = false;
              }
            }

            if (!isValidSelfHostedModule && !isValidExternal) {
              return (
                <div className="py-10 px-6 text-center text-sm text-[#555555]">
                  Simulation viewport URL is unavailable for this module.
                </div>
              );
            }

            return (
              <div
                ref={viewportRef}
                className={
                  cssFullscreen
                    ? 'fixed inset-0 z-50 bg-white flex flex-col p-3 sm:p-4'
                    : isFullscreen
                      ? 'bg-white flex flex-col w-full h-full p-2'
                      : 'space-y-3 bg-white'
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#555555] pb-2">
                  <span>
                    Phase: Active Observation · Target Metric: Accuracy Rate vs. Benchmark
                  </span>
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={focusSimulationIframe}
                      className="underline underline-offset-4 bg-transparent p-0 cursor-pointer text-[#555555]"
                    >
                      Focus Keys
                    </button>
                    <button
                      type="button"
                      onClick={toggleFullscreen}
                      className="inline-flex items-center gap-1.5 underline underline-offset-4 bg-transparent p-0 cursor-pointer text-[#333333]"
                    >
                      {isFullscreen ? (
                        <>
                          <Minimize2 className="w-3.5 h-3.5" />
                          <span>Exit Fullscreen</span>
                        </>
                      ) : (
                        <>
                          <Maximize2 className="w-3.5 h-3.5" />
                          <span>Fullscreen</span>
                        </>
                      )}
                    </button>
                    {!isFullscreen && (
                      <button
                        type="button"
                        onClick={() => onRevealChange(false)}
                        className="underline underline-offset-4 bg-transparent p-0 cursor-pointer text-[#555555]"
                      >
                        Collapse Diagram
                      </button>
                    )}
                  </div>
                </div>
                <div
                  className={
                    isFullscreen || cssFullscreen
                      ? 'flex-1 w-full min-h-0 overflow-hidden bg-white'
                      : 'aspect-[16/10] w-full min-h-[480px] overflow-hidden bg-white'
                  }
                >
                  <iframe
                    ref={iframeRef}
                    src={raw}
                    title={moduleItem.title}
                    tabIndex={0}
                    onLoad={focusSimulationIframe}
                    className="w-full h-full border-0 focus:outline-none"
                    allow="autoplay; fullscreen; pointer-lock"
                    allowFullScreen
                  />
                </div>
                {!isFullscreen && !cssFullscreen && (
                  <p className="text-xs italic text-[#555555]">
                    Figure 1.1b: Simulation viewport auto-focuses for keyboard control (press ? or F1 inside for keyboard guide; Alt+F toggles fullscreen).
                  </p>
                )}
              </div>
            );
          })()}

          {moduleItem.mode === 'external' && moduleItem.external_url && (
            <div className="py-8 text-center space-y-3">
              <p className="text-sm text-[#4a4a4a] max-w-md mx-auto leading-relaxed">
                This module opens an external reference simulation in a separate window.
              </p>
              <a
                href={moduleItem.external_url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm underline underline-offset-4 text-[#333333]"
              >
                Launch Simulation ↗
              </a>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
