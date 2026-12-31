import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { PWAInstallModal } from './PWAInstallModal';
import { usePWAInstall } from '../hooks/usePWAInstall';

/** One responsive install entry and one shared installation dialog. */
export const PWAInstallGate: React.FC = () => {
  const pwaInstall = usePWAInstall();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const installable =
    !pwaInstall.isInstalled &&
    (pwaInstall.canPrompt || pwaInstall.isIOS || pwaInstall.isAndroid);

  if (!installable && !isModalOpen) return null;

  return (
    <>
      <style>{`
        .pm-pwa-install-entry-wrap {
          position: fixed;
          bottom: calc(env(safe-area-inset-bottom, 0px) + 34px);
          left: calc(var(--pm-rail-width, 58px) + env(safe-area-inset-left, 0px) + 8px);
          right: calc(env(safe-area-inset-right, 0px) + 8px);
          z-index: 88;
          display: flex;
          justify-content: center;
          pointer-events: none;
        }
        .pm-pwa-install-entry {
          pointer-events: auto;
          display: inline-flex;
          min-height: 36px;
          align-items: center;
          justify-content: center;
          gap: 7px;
          padding: 0 13px;
          border: 1px solid rgba(234, 179, 84, 0.42);
          border-radius: 999px;
          background: rgba(18, 18, 21, 0.9);
          color: #F5C970;
          font-size: 12px;
          font-weight: 700;
          box-shadow: 0 7px 20px rgba(0, 0, 0, 0.38);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          transition: border-color 150ms ease, background 150ms ease;
        }
        .pm-pwa-install-entry:hover {
          border-color: rgba(234, 179, 84, 0.72);
          background: rgba(30, 27, 22, 0.96);
        }
        .pm-pwa-install-entry:focus-visible {
          outline: 2px solid #F5C970;
          outline-offset: 3px;
        }
        @media (max-width: 480px) {
          .pm-pwa-install-entry-wrap {
            bottom: calc(env(safe-area-inset-bottom, 0px) + 28px);
          }
          .pm-pwa-install-entry {
            min-height: 34px;
            padding: 0 11px;
          }
        }
      `}</style>

      {!isModalOpen && installable && (
        <div className="pm-pwa-install-entry-wrap">
          <button
            type="button"
            className="pm-pwa-install-entry"
            onClick={() => setIsModalOpen(true)}
            aria-label="Install aplikasi"
            data-pwa-install-entry
          >
            <Download size={14} aria-hidden="true" />
            <span>Install</span>
          </button>
        </div>
      )}

      {isModalOpen && (
        <PWAInstallModal
          isOpen={isModalOpen}
          canPrompt={pwaInstall.canPrompt}
          isInstalled={pwaInstall.isInstalled}
          isIOS={pwaInstall.isIOS}
          isAndroid={pwaInstall.isAndroid}
          canFullscreen={pwaInstall.canFullscreen}
          isFullscreen={pwaInstall.isFullscreen}
          onClose={() => setIsModalOpen(false)}
          onDismiss={() => {
            pwaInstall.dismissPrompt();
            setIsModalOpen(false);
          }}
          onInstall={pwaInstall.promptInstall}
          onToggleFullscreen={pwaInstall.toggleFullscreen}
        />
      )}
    </>
  );
};
