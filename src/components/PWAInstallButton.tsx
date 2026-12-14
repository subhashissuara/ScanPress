import React, { useEffect, useState } from 'react';
import { MonitorDown, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isMacSafari, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (!showGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowGuide(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGuide]);

  // Suppress button when already running as an installed standalone desktop/mobile app
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'unavailable') {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 hover:border-slate-400 dark:hover:border-slate-600 active:scale-[0.99] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900"
      >
        <MonitorDown className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
        Install App
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
          onClick={() => setShowGuide(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 dark:bg-slate-950/70 backdrop-blur-[2px] p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <MonitorDown className="h-4 w-4 text-blue-700 dark:text-blue-400 shrink-0" />
                <h2
                  id="install-guide-title"
                  className="text-base font-semibold text-slate-900 dark:text-slate-50"
                >
                  Install ScanPress on Desktop
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close installation instructions"
                className="h-8 w-8 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="px-6 py-5 space-y-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {isIOS ? (
                <>
                  <p>Install ScanPress on your iPhone or iPad for offline standalone access:</p>
                  <ol className="list-decimal pl-5 space-y-2 text-slate-700 dark:text-slate-300">
                    <li>
                      Tap the{' '}
                      <strong className="font-semibold text-slate-900 dark:text-slate-50">
                        Share
                      </strong>{' '}
                      button in the Safari toolbar.
                    </li>
                    <li>
                      Scroll down and tap{' '}
                      <strong className="font-semibold text-slate-900 dark:text-slate-50">
                        Add to Home Screen
                      </strong>
                      .
                    </li>
                  </ol>
                </>
              ) : isMacSafari ? (
                <>
                  <p>Add ScanPress directly to your macOS Dock using Safari:</p>
                  <ol className="list-decimal pl-5 space-y-2 text-slate-700 dark:text-slate-300">
                    <li>
                      In the top menu bar, click{' '}
                      <strong className="font-semibold text-slate-900 dark:text-slate-50">
                        File
                      </strong>
                      .
                    </li>
                    <li>
                      Select{' '}
                      <strong className="font-semibold text-slate-900 dark:text-slate-50">
                        Add to Dock…
                      </strong>{' '}
                      and confirm{' '}
                      <strong className="font-semibold text-slate-900 dark:text-slate-50">
                        Add
                      </strong>
                      .
                    </li>
                  </ol>
                </>
              ) : isInIframe ? (
                <>
                  <p>
                    Browsers disable one-click app installation inside embedded previews. Once you
                    open ScanPress in its own browser tab (such as your published GitHub Pages URL):
                  </p>
                  <ol className="list-decimal pl-5 space-y-2 text-slate-700 dark:text-slate-300">
                    <li>
                      In{' '}
                      <strong className="font-semibold text-slate-900 dark:text-slate-50">
                        Chrome or Edge
                      </strong>
                      , click this{' '}
                      <strong className="font-semibold text-slate-900 dark:text-slate-50">
                        Install App
                      </strong>{' '}
                      button (or the install icon in the address bar) to install it as a standalone
                      desktop window.
                    </li>
                    <li>
                      In{' '}
                      <strong className="font-semibold text-slate-900 dark:text-slate-50">
                        macOS Safari
                      </strong>
                      , choose{' '}
                      <strong className="font-semibold text-slate-900 dark:text-slate-50">
                        File → Add to Dock…
                      </strong>
                      .
                    </li>
                  </ol>
                </>
              ) : (
                <>
                  <p>Install ScanPress as an offline standalone desktop application:</p>
                  <ol className="list-decimal pl-5 space-y-2 text-slate-700 dark:text-slate-300">
                    <li>
                      In{' '}
                      <strong className="font-semibold text-slate-900 dark:text-slate-50">
                        Chrome or Edge
                      </strong>
                      , click the install icon in the right side of the address bar, or open the
                      browser menu and choose{' '}
                      <strong className="font-semibold text-slate-900 dark:text-slate-50">
                        Save and share → Install ScanPress
                      </strong>
                      .
                    </li>
                    <li>
                      In{' '}
                      <strong className="font-semibold text-slate-900 dark:text-slate-50">
                        Safari (macOS)
                      </strong>
                      , open{' '}
                      <strong className="font-semibold text-slate-900 dark:text-slate-50">
                        File → Add to Dock…
                      </strong>
                      .
                    </li>
                  </ol>
                </>
              )}

              <p className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                Once installed, ScanPress opens in its own desktop window and converts PDFs
                completely offline.
              </p>
            </div>

            <div className="px-6 py-3.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="h-9 px-4 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 text-xs font-medium hover:bg-slate-800 dark:hover:bg-white transition-colors cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineNotice: React.FC = () => {
  const { isOnline } = usePWAInstall();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-40 inline-flex items-center gap-2 rounded-lg bg-slate-900 dark:bg-slate-800 border border-slate-800 dark:border-slate-700 text-white px-3.5 py-2 text-xs font-medium shadow-md"
    >
      <WifiOff className="h-3.5 w-3.5 text-amber-400 shrink-0" />
      <span>Offline mode — PDF conversion continues locally</span>
    </div>
  );
};
