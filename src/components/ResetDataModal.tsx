import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { auth, reauthenticateCurrentGoogleUser } from '../lib/firebase';
import {
  getResetSecuritySettings,
  resetAllHatcheryData,
  saveResetSecuritySettings,
  type ResetHatcheryResult,
} from '../services/hatcheryService';
import type { WorkspaceResetSecurity } from '../types';
import {
  hashResetPassword,
  RESET_PASSWORD_MAX_LENGTH,
  RESET_PASSWORD_MIN_LENGTH,
  verifyResetPassword,
} from '../utils/resetPasswordCrypto';

interface ResetDataModalProps {
  uid: string;
  colonyCount: number;
  inventoryCount: number;
  transactionCount: number;
  shortcutCount: number;
  onResetComplete: () => void;
  onClose: () => void;
}

type ModalMode = 'loading' | 'loadError' | 'setup' | 'reset' | 'change' | 'forgot' | 'done';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_SECONDS = 30;

export function ResetDataModal({
  uid,
  colonyCount,
  inventoryCount,
  transactionCount,
  shortcutCount,
  onResetComplete,
  onClose,
}: ResetDataModalProps) {
  const [mode, setMode] = useState<ModalMode>('loading');
  const [securityDoc, setSecurityDoc] = useState<WorkspaceResetSecurity | null>(null);

  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [resetResult, setResetResult] = useState<ResetHatcheryResult | null>(null);

  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntilMs, setLockoutUntilMs] = useState<number>(0);
  const [remainingLockoutSec, setRemainingLockoutSec] = useState(0);
  const [recoveryVerifiedAt, setRecoveryVerifiedAt] = useState<number>(0);

  const totalRecords = colonyCount + inventoryCount + transactionCount + shortcutCount;
  const recoveryWindowActive =
    recoveryVerifiedAt > 0 && Date.now() - recoveryVerifiedAt < 5 * 60 * 1000;

  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let active = true;
    setMode('loading');
    setError(null);
    getResetSecuritySettings()
      .then((doc) => {
        if (!active) return;
        setSecurityDoc(doc);
        setMode(doc ? 'reset' : 'setup');
      })
      .catch(() => {
        if (!active) return;
        setError('Sıfırlama güvenlik ayarları yüklenemedi. İnternet bağlantınızı kontrol edip tekrar deneyin.');
        setMode('loadError');
      });
    return () => {
      active = false;
    };
  }, [reloadTick]);

  useEffect(() => {
    if (!lockoutUntilMs) {
      setRemainingLockoutSec(0);
      return;
    }
    const tick = () => {
      const diff = Math.ceil((lockoutUntilMs - Date.now()) / 1000);
      if (diff <= 0) {
        setLockoutUntilMs(0);
        setRemainingLockoutSec(0);
        setFailedAttempts(0);
      } else {
        setRemainingLockoutSec(diff);
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [lockoutUntilMs]);

  const isLockedOut = remainingLockoutSec > 0;

  const registerFailedAttempt = () => {
    const next = failedAttempts + 1;
    if (next >= MAX_FAILED_ATTEMPTS) {
      setFailedAttempts(next);
      setLockoutUntilMs(Date.now() + LOCKOUT_SECONDS * 1000);
      setError(`Çok fazla hatalı deneme. Lütfen ${LOCKOUT_SECONDS} saniye bekleyin.`);
    } else {
      setFailedAttempts(next);
      setError(`Şifre hatalı. (${MAX_FAILED_ATTEMPTS - next} deneme hakkı kaldı)`);
    }
  };

  const handleSetupPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    if (newPassword.length < RESET_PASSWORD_MIN_LENGTH) {
      setError(`Şifre en az ${RESET_PASSWORD_MIN_LENGTH} karakter olmalıdır.`);
      return;
    }
    if (newPassword.length > RESET_PASSWORD_MAX_LENGTH) {
      setError(`Şifre en fazla ${RESET_PASSWORD_MAX_LENGTH} karakter olabilir.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Girdiğiniz şifreler birbiriyle eşleşmiyor.');
      return;
    }

    setBusy(true);
    try {
      const hashed = await hashResetPassword(newPassword);
      await saveResetSecuritySettings(uid, hashed, false);
      setSecurityDoc({
        id: 'resetGuard',
        userId: uid,
        ...hashed,
      });
      setNewPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setInfoMessage('Sıfırlama şifresi kaydedildi. Sıfırlamak için şifrenizi girin.');
      setMode('reset');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Şifre kaydedilirken bir hata oluştu.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReset = async (e: FormEvent) => {
    e.preventDefault();
    if (!securityDoc || isLockedOut || busy) return;
    setError(null);
    setInfoMessage(null);

    if (!password) {
      setError('Sıfırlama işlemi için şifrenizi girmeniz zorunludur.');
      return;
    }

    setBusy(true);
    try {
      const valid = await verifyResetPassword(
        password,
        securityDoc.passwordHash,
        securityDoc.passwordSalt,
        securityDoc.iterations
      );
      if (!valid) {
        setPassword('');
        registerFailedAttempt();
        return;
      }

      const result = await resetAllHatcheryData();
      setFailedAttempts(0);
      setPassword('');
      setResetResult(result);
      setMode('done');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Veriler sıfırlanırken bir hata oluştu. Lütfen tekrar deneyin.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!securityDoc || isLockedOut || busy) return;
    setError(null);
    setInfoMessage(null);

    if (!currentPassword) {
      setError('Mevcut şifrenizi girin.');
      return;
    }
    if (newPassword.length < RESET_PASSWORD_MIN_LENGTH) {
      setError(`Yeni şifre en az ${RESET_PASSWORD_MIN_LENGTH} karakter olmalıdır.`);
      return;
    }
    if (newPassword.length > RESET_PASSWORD_MAX_LENGTH) {
      setError(`Yeni şifre en fazla ${RESET_PASSWORD_MAX_LENGTH} karakter olabilir.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Yeni şifre ve tekrar alanı eşleşmiyor.');
      return;
    }

    setBusy(true);
    try {
      const valid = await verifyResetPassword(
        currentPassword,
        securityDoc.passwordHash,
        securityDoc.passwordSalt,
        securityDoc.iterations
      );
      if (!valid) {
        setCurrentPassword('');
        registerFailedAttempt();
        return;
      }

      const hashed = await hashResetPassword(newPassword);
      await saveResetSecuritySettings(uid, hashed, true);
      setSecurityDoc({
        ...securityDoc,
        ...hashed,
      });
      setFailedAttempts(0);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setInfoMessage('Sıfırlama şifresi başarıyla güncellendi.');
      setMode('reset');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Şifre güncellenirken bir hata oluştu.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyGoogleForRecovery = async () => {
    if (busy) return;
    setError(null);
    setInfoMessage(null);
    setBusy(true);
    try {
      await reauthenticateCurrentGoogleUser();
      setRecoveryVerifiedAt(Date.now());
      setInfoMessage('Google hesabınız doğrulandı. Şimdi yeni sıfırlama şifrenizi belirleyin.');
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setError('Google doğrulama penceresi kapatıldı. İşlem iptal edildi.');
      } else if (code === 'auth/popup-blocked') {
        setError(
          'Tarayıcı doğrulama penceresini engelledi. Açılır pencerelere izin verip tekrar deneyin.'
        );
      } else if (code === 'auth/user-mismatch') {
        setError('Lütfen uygulamada oturum açtığınız Google hesabı ile doğrulama yapın.');
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Google kimlik doğrulaması tamamlanamadı. Lütfen tekrar deneyin.'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRecoveredPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!securityDoc || busy) return;
    setError(null);
    setInfoMessage(null);

    if (!recoveryWindowActive) {
      setRecoveryVerifiedAt(0);
      setError('Doğrulama süresi doldu. Lütfen Google hesabınızla yeniden doğrulama yapın.');
      return;
    }
    if (newPassword.length < RESET_PASSWORD_MIN_LENGTH) {
      setError(`Yeni şifre en az ${RESET_PASSWORD_MIN_LENGTH} karakter olmalıdır.`);
      return;
    }
    if (newPassword.length > RESET_PASSWORD_MAX_LENGTH) {
      setError(`Yeni şifre en fazla ${RESET_PASSWORD_MAX_LENGTH} karakter olabilir.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Yeni şifre ve tekrar alanı eşleşmiyor.');
      return;
    }

    setBusy(true);
    try {
      const hashed = await hashResetPassword(newPassword);
      await saveResetSecuritySettings(uid, hashed, true);
      setSecurityDoc({
        ...securityDoc,
        ...hashed,
      });
      setRecoveryVerifiedAt(0);
      setFailedAttempts(0);
      setLockoutUntilMs(0);
      setNewPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setInfoMessage(
        'Yeni sıfırlama şifreniz kaydedildi. Verileri sıfırlamak için yeni şifrenizi girin.'
      );
      setMode('reset');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Yeni şifre kaydedilirken bir hata oluştu.'
      );
    } finally {
      setBusy(false);
    }
  };

  const switchMode = (next: ModalMode) => {
    setError(null);
    setInfoMessage(null);
    setPassword('');
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setRecoveryVerifiedAt(0);
    setMode(next);
  };

  const handleFinishDone = () => {
    onResetComplete();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="fixed inset-0"
        onClick={() => {
          if (!busy) onClose();
        }}
      />
      <div className="relative z-10 bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col pb-safe">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0">
              {mode === 'setup' || mode === 'change' || mode === 'forgot' ? (
                <KeyRound className="w-4 h-4 text-rose-700" />
              ) : mode === 'done' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
              ) : (
                <RotateCcw className="w-4 h-4 text-rose-700" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-slate-900 truncate">
                {mode === 'setup'
                  ? 'Sıfırlama Şifresi Belirle'
                  : mode === 'change'
                  ? 'Sıfırlama Şifresini Değiştir'
                  : mode === 'forgot'
                  ? 'Sıfırlama Şifresini Kurtar'
                  : mode === 'done'
                  ? 'Veriler Sıfırlandı'
                  : 'Uygulamayı Sıfırla'}
              </h2>
              <p className="text-xs text-slate-500 truncate">
                Şifre korumalı tam veri sıfırlama
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Kapat"
            className="min-w-[40px] min-h-[40px] -mr-1.5 flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {mode === 'loading' && (
            <div className="py-10 flex flex-col items-center justify-center gap-2.5 text-slate-500">
              <Lock className="w-5 h-5 animate-pulse text-slate-400" />
              <p className="text-xs font-medium">Güvenlik ayarları kontrol ediliyor...</p>
            </div>
          )}

          {mode === 'loadError' && (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>
                  {error || 'Sıfırlama güvenlik ayarları yüklenemedi. Lütfen tekrar deneyin.'}
                </span>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors"
                >
                  Kapat
                </button>
                <button
                  type="button"
                  onClick={() => setReloadTick((t) => t + 1)}
                  className="min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors"
                >
                  Tekrar Dene
                </button>
              </div>
            </div>
          )}

          {infoMessage && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <span>{infoMessage}</span>
            </div>
          )}

          {error && mode !== 'loadError' && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* First-run Password Setup */}
          {mode === 'setup' && (
            <form onSubmit={handleSetupPassword} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed space-y-1.5">
                <p className="font-semibold text-slate-900">
                  Sıfırlama koruması henüz kurulmadı
                </p>
                <p>
                  Yanlışlıkla veri silinmesini önlemek için bir sıfırlama şifresi belirleyin.
                  Şifre kaydedildikten sonra sıfırlama ekranı yalnızca bu şifre ile açılır.
                </p>
              </div>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="reset-setup-password"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Yeni Sıfırlama Şifresi
                  </label>
                  <div className="relative">
                    <input
                      id="reset-setup-password"
                      type={showPassword ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      autoComplete="new-password"
                      placeholder={`En az ${RESET_PASSWORD_MIN_LENGTH} karakter`}
                      minLength={RESET_PASSWORD_MIN_LENGTH}
                      maxLength={RESET_PASSWORD_MAX_LENGTH}
                      required
                      disabled={busy}
                      className="w-full min-h-[44px] pl-3.5 pr-11 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="reset-setup-confirm"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Şifre Tekrar
                  </label>
                  <input
                    id="reset-setup-confirm"
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder="Şifreyi tekrar yazın"
                    minLength={RESET_PASSWORD_MIN_LENGTH}
                    maxLength={RESET_PASSWORD_MAX_LENGTH}
                    required
                    disabled={busy}
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={busy}
                  className="min-h-[44px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  disabled={busy || newPassword.length < RESET_PASSWORD_MIN_LENGTH || !confirmPassword}
                  className="min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl transition-colors"
                >
                  {busy ? 'Kaydediliyor...' : 'Şifreyi Kaydet ve Devam Et'}
                </button>
              </div>
            </form>
          )}

          {/* Locked Reset Confirmation */}
          {mode === 'reset' && (
            <form onSubmit={handleConfirmReset} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-rose-50/80 border border-rose-200 space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="text-xs text-rose-900 leading-relaxed">
                    <p className="font-semibold">Bu işlem geri alınamaz</p>
                    <p className="mt-0.5 text-rose-800">
                      Onaylandığında aşağıdaki tüm üretimhane kayıtları kalıcı olarak
                      silinecektir:
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="bg-white/90 border border-rose-100 rounded-lg px-3 py-2 flex items-center justify-between">
                    <span className="text-xs text-slate-600">Canlılar</span>
                    <span className="font-mono text-xs font-semibold text-slate-900">
                      {colonyCount}
                    </span>
                  </div>
                  <div className="bg-white/90 border border-rose-100 rounded-lg px-3 py-2 flex items-center justify-between">
                    <span className="text-xs text-slate-600">Envanter</span>
                    <span className="font-mono text-xs font-semibold text-slate-900">
                      {inventoryCount}
                    </span>
                  </div>
                  <div className="bg-white/90 border border-rose-100 rounded-lg px-3 py-2 flex items-center justify-between">
                    <span className="text-xs text-slate-600">İşlemler</span>
                    <span className="font-mono text-xs font-semibold text-slate-900">
                      {transactionCount}
                    </span>
                  </div>
                  <div className="bg-white/90 border border-rose-100 rounded-lg px-3 py-2 flex items-center justify-between">
                    <span className="text-xs text-slate-600">Kısayollar</span>
                    <span className="font-mono text-xs font-semibold text-slate-900">
                      {shortcutCount}
                    </span>
                  </div>
                </div>

                <p className="text-[11px] text-rose-800/90 leading-relaxed">
                  Hesabınız ve sıfırlama şifreniz korunur. Google Drive yedek dosyalarınız siz
                  yeniden eşitleyene kadar değişmez.
                </p>
              </div>

              <div>
                <label
                  htmlFor="reset-verify-password"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Sıfırlama Şifresi
                </label>
                <div className="relative">
                  <input
                    id="reset-verify-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    placeholder="Devam etmek için şifrenizi girin"
                    maxLength={RESET_PASSWORD_MAX_LENGTH}
                    required
                    disabled={busy || isLockedOut}
                    className="w-full min-h-[44px] pl-3.5 pr-11 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-rose-600/20 focus:border-rose-600 disabled:bg-slate-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {isLockedOut && (
                  <p className="mt-1.5 text-xs font-medium text-rose-700">
                    Tekrar denemek için {remainingLockoutSec} saniye bekleyin.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    disabled={busy}
                    className="text-xs font-medium text-teal-700 hover:text-teal-900 underline underline-offset-2 py-2"
                  >
                    Şifremi Unuttum
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode('change')}
                    disabled={busy}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2 py-2"
                  >
                    Şifreyi Değiştir
                  </button>
                </div>
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={busy}
                    className="min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="submit"
                    disabled={busy || isLockedOut || !password || totalRecords === 0}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-50 rounded-xl transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>
                      {busy
                        ? 'Sıfırlanıyor...'
                        : totalRecords === 0
                        ? 'Silinecek Kayıt Yok'
                        : 'Verileri Sıfırla'}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Forgot Password Recovery via Google Re-authentication */}
          {mode === 'forgot' && (
            <div className="space-y-4">
              {!recoveryWindowActive ? (
                <>
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed space-y-1.5">
                    <p className="font-semibold text-slate-900">
                      Google hesabınızla kimliğinizi doğrulayın
                    </p>
                    <p>
                      Sıfırlama şifrenizi yenilemek için oturum açtığınız{' '}
                      <span className="font-semibold text-slate-900">
                        {auth.currentUser?.email || 'yetkili Google hesabı'}
                      </span>{' '}
                      ile yeniden doğrulama yapmanız gerekir. Bu işlem mevcut verilerinizi silmez.
                    </p>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      disabled={busy}
                      className="min-h-[44px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors"
                    >
                      Geri Dön
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleVerifyGoogleForRecovery()}
                      disabled={busy}
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl transition-colors"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>
                        {busy ? 'Doğrulanıyor...' : 'Google ile Kimliği Doğrula'}
                      </span>
                    </button>
                  </div>
                </>
              ) : (
                <form onSubmit={handleSaveRecoveredPassword} className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="reset-forgot-new"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Yeni Sıfırlama Şifresi
                    </label>
                    <div className="relative">
                      <input
                        id="reset-forgot-new"
                        type={showPassword ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        autoComplete="new-password"
                        placeholder={`En az ${RESET_PASSWORD_MIN_LENGTH} karakter`}
                        minLength={RESET_PASSWORD_MIN_LENGTH}
                        maxLength={RESET_PASSWORD_MAX_LENGTH}
                        required
                        disabled={busy}
                        className="w-full min-h-[44px] pl-3.5 pr-11 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="reset-forgot-confirm"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Yeni Şifre Tekrar
                    </label>
                    <input
                      id="reset-forgot-confirm"
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      autoComplete="new-password"
                      placeholder="Yeni şifreyi tekrar yazın"
                      minLength={RESET_PASSWORD_MIN_LENGTH}
                      maxLength={RESET_PASSWORD_MAX_LENGTH}
                      required
                      disabled={busy}
                      className="w-full min-h-[44px] px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      disabled={busy}
                      className="min-h-[44px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors"
                    >
                      İptal
                    </button>
                    <button
                      type="submit"
                      disabled={
                        busy ||
                        newPassword.length < RESET_PASSWORD_MIN_LENGTH ||
                        !confirmPassword
                      }
                      className="min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl transition-colors"
                    >
                      {busy ? 'Kaydediliyor...' : 'Yeni Şifreyi Kaydet'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Change Existing Password */}
          {mode === 'change' && (
            <form onSubmit={handleChangePassword} className="space-y-3.5">
              <div>
                <label
                  htmlFor="reset-current-password"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Mevcut Şifre
                </label>
                <div className="relative">
                  <input
                    id="reset-current-password"
                    type={showPassword ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    autoComplete="current-password"
                    placeholder="Mevcut sıfırlama şifreniz"
                    maxLength={RESET_PASSWORD_MAX_LENGTH}
                    required
                    disabled={busy || isLockedOut}
                    className="w-full min-h-[44px] pl-3.5 pr-11 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="reset-new-password"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Yeni Şifre
                </label>
                <input
                  id="reset-new-password"
                  type={showPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder={`En az ${RESET_PASSWORD_MIN_LENGTH} karakter`}
                  minLength={RESET_PASSWORD_MIN_LENGTH}
                  maxLength={RESET_PASSWORD_MAX_LENGTH}
                  required
                  disabled={busy || isLockedOut}
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                />
              </div>

              <div>
                <label
                  htmlFor="reset-new-confirm"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Yeni Şifre Tekrar
                </label>
                <input
                  id="reset-new-confirm"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Yeni şifreyi tekrar yazın"
                  minLength={RESET_PASSWORD_MIN_LENGTH}
                  maxLength={RESET_PASSWORD_MAX_LENGTH}
                  required
                  disabled={busy || isLockedOut}
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
                />
              </div>

              {isLockedOut && (
                <p className="text-xs font-medium text-rose-700">
                  Tekrar denemek için {remainingLockoutSec} saniye bekleyin.
                </p>
              )}

              <div className="flex items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  disabled={busy}
                  className="text-xs font-medium text-teal-700 hover:text-teal-900 underline underline-offset-2 py-2"
                >
                  Şifremi Unuttum
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    disabled={busy}
                    className="min-h-[44px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors"
                  >
                    Geri Dön
                  </button>
                  <button
                    type="submit"
                    disabled={
                      busy ||
                      isLockedOut ||
                      !currentPassword ||
                      newPassword.length < RESET_PASSWORD_MIN_LENGTH ||
                      !confirmPassword
                    }
                    className="min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl transition-colors"
                  >
                    {busy ? 'Güncelleniyor...' : 'Şifreyi Güncelle'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Reset Completed */}
          {mode === 'done' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                <div className="flex items-center gap-2 text-emerald-900 font-semibold text-sm">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Tüm üretimhane verileri temizlendi</span>
                </div>
                {resetResult && (
                  <p className="text-xs text-emerald-800 leading-relaxed">
                    {resetResult.coloniesDeleted} canlı, {resetResult.inventoryDeleted} envanter,{' '}
                    {resetResult.transactionsDeleted} işlem ve {resetResult.shortcutsDeleted}{' '}
                    kısayol kaydı silindi. Sıfırlama şifreniz korundu.
                  </p>
                )}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleFinishDone}
                  className="min-h-[44px] px-5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-xl transition-colors"
                >
                  Tamam
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
