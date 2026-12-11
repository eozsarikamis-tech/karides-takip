import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'drawer' | 'auth' | 'banner';
  onAction?: () => void;
}

export function PWAInstallButton({ variant = 'sidebar', onAction }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);

  // Suppress completely when already running as an installed standalone PWA
  if (isInstalled) {
    return null;
  }

  // Banner variant only appears when native install prompt is ready (or iOS Safari mobile)
  if (variant === 'banner') {
    if (bannerDismissed || !isInstallable) return null;
    return (
      <div className="mb-4 bg-white border border-teal-200 rounded-xl px-3.5 py-3 sm:px-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/pwa-192x192.png"
            alt="KaridesHane uygulama ikonu"
            className="w-9 h-9 rounded-lg shrink-0 border border-slate-200"
          />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 truncate">
              KaridesHane&apos;yi Ana Ekrana Ekle
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              Telefonunuzdan uygulama gibi tek dokunuşla açın.
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Kapat"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => void install()}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Yükle</span>
          </button>
        </div>
      </div>
    );
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      onAction?.();
      return;
    }
    setGuideOpen(true);
  };

  const buttonClasses =
    variant === 'drawer'
      ? 'w-full min-h-[44px] flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-teal-800 bg-teal-50 active:bg-teal-100 border border-teal-200 rounded-xl'
      : variant === 'auth'
      ? 'w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-xl sm:rounded-lg transition-colors'
      : 'w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap';

  return (
    <>
      <button type="button" onClick={() => void handleClick()} className={buttonClasses}>
        <Smartphone className={variant === 'drawer' ? 'w-4 h-4 shrink-0' : 'w-3.5 h-3.5 shrink-0'} />
        <span className="truncate">
          {isInstallable ? 'Uygulamayı Yükle' : 'Ana Ekrana Ekle'}
        </span>
      </button>

      {guideOpen && (
        <div className="fixed inset-0 z-[70] bg-slate-900/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center sm:p-4">
          <div className="bg-white w-full sm:max-w-sm rounded-t-2xl sm:rounded-xl border border-slate-200 p-5 space-y-4 shadow-xl pb-safe">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src="/pwa-192x192.png"
                  alt="KaridesHane uygulama ikonu"
                  className="w-11 h-11 rounded-xl border border-slate-200 shrink-0"
                />
                <div className="min-w-0">
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Ana Ekrana Ekle
                  </h3>
                  <p className="text-xs text-slate-500">KaridesHane mobil uygulama kurulumu</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGuideOpen(false)}
                aria-label="Kapat"
                className="min-w-[36px] min-h-[36px] -mr-1.5 -mt-1 flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-xs text-slate-700 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono font-semibold text-teal-700 shrink-0">1.</span>
                  <span>
                    Safari alt çubuğundaki{' '}
                    <strong className="inline-flex items-center gap-1 text-slate-900">
                      <Share className="w-3.5 h-3.5 text-teal-700" /> Paylaş
                    </strong>{' '}
                    simgesine dokunun.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono font-semibold text-teal-700 shrink-0">2.</span>
                  <span>
                    Menüyü aşağı kaydırıp <strong className="text-slate-900">Ana Ekrana Ekle</strong>{' '}
                    seçeneğine dokunun.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="font-mono font-semibold text-teal-700 shrink-0">3.</span>
                  <span>
                    Sağ üstten <strong className="text-slate-900">Ekle</strong> butonuna basın;
                    KaridesHane ana ekranınıza uygulama olarak eklenir.
                  </span>
                </li>
              </ol>
            ) : (
              <div className="space-y-3 text-xs text-slate-700 leading-relaxed">
                <div className="space-y-1.5">
                  <div className="font-semibold text-slate-900">Android (Chrome / Edge)</div>
                  <p>
                    Tarayıcıyı telefonunuzda doğrudan açıp sağ üst menüden (⋮){' '}
                    <strong className="text-slate-900">Uygulamayı yükle</strong> veya{' '}
                    <strong className="text-slate-900">Ana ekrana ekle</strong> seçeneğine dokunun.
                  </p>
                </div>
                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <div className="font-semibold text-slate-900">iPhone / iPad (Safari)</div>
                  <p>
                    Alt çubuktaki <strong className="text-slate-900">Paylaş</strong> simgesine
                    dokunup <strong className="text-slate-900">Ana Ekrana Ekle</strong> seçeneğini
                    seçin.
                  </p>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setGuideOpen(false);
                onAction?.();
              }}
              className="w-full min-h-[42px] px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
            >
              Anladım
            </button>
          </div>
        </div>
      )}
    </>
  );
}
