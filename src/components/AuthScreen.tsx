import { useEffect, useState } from 'react';
import { signInWithGoogleApp, UnauthorizedAccountError } from '../lib/firebase';
import { PWAInstallButton } from './PWAInstallButton';

const HERO_IMG = '/src/assets/images/shrimp_caridina_hero_1795797004103.jpg';
const ACCENT_IMG = '/src/assets/images/shrimp_neocaridina_macro_1795797007004.jpg';

export function GoogleLogoSvg({ className = 'w-5 h-5 shrink-0' }: { className?: string }) {
  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className={className}
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
      <path fill="none" d="M0 0h48v48H0z" />
    </svg>
  );
}

interface AuthScreenProps {
  initialError?: string | null;
}

export function AuthScreen({ initialError = null }: AuthScreenProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [heroError, setHeroError] = useState(false);
  const [accentError, setAccentError] = useState(false);

  useEffect(() => {
    if (initialError) {
      setError(initialError);
    }
  }, [initialError]);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithGoogleApp();
    } catch (err) {
      if (err instanceof UnauthorizedAccountError) {
        setError(err.message);
      } else {
        const msg = err instanceof Error ? err.message : 'Giriş yapılamadı.';
        if (!msg.includes('popup-closed-by-user')) {
          setError('Google oturumu açılamadı. Tarayıcı açılır pencere iznini kontrol edip tekrar deneyin.');
        }
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 grid lg:grid-cols-12 items-stretch">
      {/* Left: Crisp Sign-In & Value Proposition */}
      <div className="lg:col-span-5 flex flex-col justify-between bg-white border-r border-slate-200 px-5 py-7 sm:px-12 sm:py-10">
        <div className="flex items-center gap-2.5">
          <img
            src="/pwa-192x192.png"
            alt="KaridesHane"
            className="w-9 h-9 object-contain shrink-0"
          />
          <span className="font-display text-xl font-bold tracking-tight text-slate-900">
            KaridesHane
          </span>
        </div>

        <div className="my-8 sm:my-12 max-w-md space-y-6 sm:space-y-8">
          <div className="space-y-3">
            <p className="text-xs font-medium text-teal-700">
              Akvaryum Canlı · Envanter · Üretimhane Yönetimi
            </p>
            <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-tight [text-wrap:balance]">
              Koloniden kâr-zarara tek merkezden üretim kontrolü.
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Tüm canlı gruplarınızı, sarf ve demirbaş envanterinizi, aylık kârınızı ve alış-satış
              bilançonuzu ortak çalışma alanında takip edin.
            </p>
          </div>

          <div className="divide-y divide-slate-100 border-y border-slate-100 text-sm">
            <div className="py-3 flex items-baseline justify-between gap-4">
              <span className="font-medium text-slate-900 shrink-0">Canlı Takibi</span>
              <span className="text-xs text-slate-500 text-right">Özel Gruplar · Mevcut Stok · Alış / Satış</span>
            </div>
            <div className="py-3 flex items-baseline justify-between gap-4">
              <span className="font-medium text-slate-900 shrink-0">Birleşik Envanter</span>
              <span className="text-xs text-slate-500 text-right">Canlı · Sarf Malzeme · Demirbaş</span>
            </div>
            <div className="py-3 flex items-baseline justify-between gap-4">
              <span className="font-medium text-slate-900 shrink-0">Aylık Kâr &amp; Finans</span>
              <span className="text-xs text-slate-500 text-right">Aylık Kâr · Canlı &amp; Sarf Satışı · P&amp;L</span>
            </div>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="w-full min-h-[48px] flex items-center justify-center gap-3 px-5 py-3 text-sm font-medium text-[#1f1f1f] bg-white hover:bg-slate-50 active:scale-[0.99] disabled:opacity-60 border border-[#747775] rounded-xl sm:rounded-lg shadow-xs transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 whitespace-nowrap"
            >
              <GoogleLogoSvg className="w-5 h-5 shrink-0" />
              <span>{loading ? 'Oturum açılıyor...' : 'Google ile Giriş Yap'}</span>
            </button>
            <PWAInstallButton variant="auth" />
            {error && (
              <div
                role="alert"
                className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs font-medium text-rose-800"
              >
                {error}
              </div>
            )}
            <p className="text-xs text-slate-500">
              Bu uygulama yalnızca yetkili üretimhane hesaplarının erişimine açıktır.
            </p>
          </div>
        </div>

        <div className="text-xs text-slate-400">
          KaridesHane · Akvaryum Üretim & İşletme Paneli
        </div>
      </div>

      {/* Right: Macro Documentary Shrimp Showcase */}
      <div className="lg:col-span-7 relative min-h-[320px] lg:min-h-screen bg-slate-900 overflow-hidden flex flex-col justify-end">
        {!heroError ? (
          <img
            src={HERO_IMG}
            alt="Aktif toprak ve yeşil moss üzerinde Crystal Red Caridina karides makro fotoğrafı"
            referrerPolicy="no-referrer"
            onError={() => setHeroError(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-teal-950 to-slate-900" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-slate-950/10" />

        <div className="relative z-10 p-8 sm:p-12 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
          <div className="max-w-lg space-y-2">
            <p className="text-xs font-medium text-teal-300">
              Hobi ölçeğinden profesyonel üretimhaneye
            </p>
            <h2 className="font-display text-2xl font-semibold text-white leading-snug">
              Hangi hattın ne kadar ürettiğini ve birim başına net kârını gerçek verilerle görün.
            </h2>
          </div>

          <div className="hidden sm:block w-36 h-28 rounded-lg overflow-hidden border border-white/15 shrink-0 bg-slate-800">
            {!accentError ? (
              <img
                src={ACCENT_IMG}
                alt="Akvaryum bitkisi üzerinde Blue Dream Neocaridina karidesi"
                referrerPolicy="no-referrer"
                onError={() => setAccentError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-teal-900/60 flex items-center justify-center text-xs text-teal-100 px-2 text-center">
                Neocaridina
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
