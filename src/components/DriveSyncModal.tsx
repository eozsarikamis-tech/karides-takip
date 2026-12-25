import { useEffect, useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileJson,
  FileSpreadsheet,
  FolderOpen,
  HardDrive,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { connectGoogleDriveAccount } from '../lib/firebase';
import { createTransaction } from '../services/hatcheryService';
import {
  DRIVE_CSV_FILENAME,
  DRIVE_FOLDER_NAME,
  DRIVE_JSON_FILENAME,
  DriveAuthError,
  buildTimestampedBackupFilename,
  createTimestampedDriveBackup,
  deleteDriveFileById,
  downloadLocalCsvBackup,
  downloadLocalJsonBackup,
  formatDriveBytes,
  formatDriveDateTimeTR,
  inspectDriveFolder,
  readDriveBackupSnapshot,
  syncHatcheryToDrive,
  type DriveFileMeta,
  type DriveFolderState,
  type DriveSyncPrefs,
  type DriveSyncSnapshot,
} from '../services/driveService';
import type { Colony, InventoryItem, Transaction } from '../types';
import { GoogleLogoSvg } from './AuthScreen';

interface DriveSyncModalProps {
  uid: string;
  hatcheryName: string;
  driveToken: string | null;
  colonies: Colony[];
  inventory: InventoryItem[];
  transactions: Transaction[];
  hasPendingChanges: boolean;
  syncPrefs: DriveSyncPrefs;
  autoSyncRunning?: boolean;
  autoSyncApproved?: boolean;
  initialConfirmSync?: boolean;
  onSyncSuccess: (syncedAtIso: string) => void;
  onToggleAutoPrompt: (enabled: boolean) => void;
  onToggleAutoSync: (enabled: boolean) => void;
  onOpenExcelImport?: () => void;
  onClose: () => void;
}

type ConfirmAction =
  | { type: 'sync' }
  | { type: 'backup'; filename: string }
  | { type: 'delete'; file: DriveFileMeta }
  | {
      type: 'restore';
      file: DriveFileMeta;
      snapshot: DriveSyncSnapshot;
      missingTransactions: DriveSyncSnapshot['transactions'];
    };

function txSignature(t: {
  date: string;
  txType: string;
  itemLabel: string;
  quantity: number;
  totalAmount: number;
}): string {
  return `${t.date}|${t.txType}|${t.itemLabel.trim().toLocaleLowerCase('tr-TR')}|${t.quantity}|${t.totalAmount}`;
}

export function DriveSyncModal({
  uid,
  hatcheryName,
  driveToken,
  colonies,
  inventory,
  transactions,
  hasPendingChanges,
  syncPrefs,
  autoSyncRunning = false,
  autoSyncApproved = false,
  initialConfirmSync = false,
  onSyncSuccess,
  onToggleAutoPrompt,
  onToggleAutoSync,
  onOpenExcelImport,
  onClose,
}: DriveSyncModalProps) {
  const [connecting, setConnecting] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [folderState, setFolderState] = useState<DriveFolderState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(
    initialConfirmSync && driveToken ? { type: 'sync' } : null
  );
  const [infoOpen, setInfoOpen] = useState(false);

  const loadDriveFiles = async (token: string) => {
    setLoadingFiles(true);
    setError(null);
    try {
      const state = await inspectDriveFolder(token);
      setFolderState(state);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Drive klasörü okunamadı.');
      }
      setFolderState(null);
    } finally {
      setLoadingFiles(false);
    }
  };

  useEffect(() => {
    if (driveToken) {
      void loadDriveFiles(driveToken);
    } else {
      setFolderState(null);
    }
  }, [driveToken]);

  const handleConnectDrive = async () => {
    setConnecting(true);
    setError(null);
    setNotice(null);
    try {
      const result = await connectGoogleDriveAccount();
      if (!result.accessToken) {
        setError('Google Drive erişim izni alınamadı. Lütfen tekrar deneyin.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('popup-closed-by-user')) {
        setError(
          msg && msg.includes('Google Drive')
            ? msg
            : 'Google Drive bağlantısı kurulamadı. Açılır pencere iznini kontrol edip tekrar deneyin.'
        );
      }
    } finally {
      setConnecting(false);
    }
  };

  const handleRequestRestore = async (file: DriveFileMeta) => {
    if (!driveToken) return;
    setBusyMessage('Drive yedeği okunuyor...');
    setError(null);
    setNotice(null);
    try {
      const snapshot = await readDriveBackupSnapshot(driveToken, file.id);
      const existingSigs = new Set(transactions.map((t) => txSignature(t)));
      const missingTransactions = snapshot.transactions.filter(
        (t) => !existingSigs.has(txSignature(t))
      );
      if (missingTransactions.length === 0) {
        setNotice(
          `"${file.name}" içindeki ${snapshot.transactions.length} işlemin tamamı zaten uygulamada kayıtlı.`
        );
        return;
      }
      setConfirmAction({
        type: 'restore',
        file,
        snapshot,
        missingTransactions,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Drive yedeği okunamadı.');
    } finally {
      setBusyMessage(null);
    }
  };

  const handleExecuteConfirmedAction = async () => {
    if (!confirmAction || !driveToken) return;
    const action = confirmAction;
    setConfirmAction(null);
    setError(null);
    setNotice(null);

    try {
      if (action.type === 'sync') {
        setBusyMessage('Google Drive dosyaları güncelleniyor...');
        const updatedState = await syncHatcheryToDrive({
          accessToken: driveToken,
          hatcheryName,
          transactions,
          colonies,
          inventory,
        });
        setFolderState(updatedState);
        const nowIso = new Date().toISOString();
        onSyncSuccess(nowIso);
        setNotice(
          `Google Drive güncellendi: ${transactions.length} işlem, ${colonies.length} canlı ve ${inventory.length} envanter kaydı aktarıldı.`
        );
      } else if (action.type === 'backup') {
        setBusyMessage('Drive yedeği oluşturuluyor...');
        const { createdFile, folderState: updatedState } = await createTimestampedDriveBackup({
          accessToken: driveToken,
          hatcheryName,
          transactions,
          colonies,
          inventory,
          filename: action.filename,
        });
        setFolderState(updatedState);
        setNotice(`Yeni tarihli yedek Google Drive'a kaydedildi: ${createdFile.name}`);
      } else if (action.type === 'delete') {
        setBusyMessage(`"${action.file.name}" siliniyor...`);
        await deleteDriveFileById(driveToken, action.file.id);
        const updatedState = await inspectDriveFolder(driveToken);
        setFolderState(updatedState);
        setNotice(`"${action.file.name}" Google Drive'dan silindi.`);
      } else if (action.type === 'restore') {
        setBusyMessage(`${action.missingTransactions.length} işlem geri yükleniyor...`);
        const validColonyIds = new Set(colonies.map((c) => c.id));
        let restored = 0;
        for (const tx of action.missingTransactions) {
          await createTransaction(uid, {
            txType: tx.txType,
            date: tx.date,
            colonyId: tx.colonyId && validColonyIds.has(tx.colonyId) ? tx.colonyId : '',
            itemLabel: tx.itemLabel,
            genus: tx.genus,
            quantity: tx.quantity,
            unitPrice: tx.unitPrice,
            totalAmount: tx.totalAmount,
            counterparty: tx.counterparty,
            purchaseSource: tx.purchaseSource,
            shippingMethod: tx.shippingMethod,
            shippingCost: tx.shippingCost,
            packagingCost: tx.packagingCost,
            shippingFeeCollected: tx.shippingFeeCollected,
            notes: tx.notes,
          });
          restored += 1;
        }
        setNotice(`${restored} eksik işlem Drive yedeğinden başarıyla geri yüklendi.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Drive işlemi tamamlanamadı.');
    } finally {
      setBusyMessage(null);
    }
  };

  const hasExistingCsv = Boolean(folderState?.files.some((f) => f.name === DRIVE_CSV_FILENAME));
  const hasExistingJson = Boolean(folderState?.files.some((f) => f.name === DRIVE_JSON_FILENAME));
  const willOverwrite = hasExistingCsv || hasExistingJson;

  const handleDownloadLocalJson = () => {
    setError(null);
    const filename = downloadLocalJsonBackup({
      hatcheryName,
      transactions,
      colonies,
      inventory,
    });
    setNotice(`Tam yedek cihazınıza indirildi: ${filename}`);
  };

  const handleDownloadLocalCsv = () => {
    setError(null);
    const filename = downloadLocalCsvBackup(transactions);
    setNotice(`İşlemler tablosu cihazınıza indirildi: ${filename}`);
  };

  const handleOpenTimestampedBackupConfirm = () => {
    setError(null);
    setConfirmAction({
      type: 'backup',
      filename: buildTimestampedBackupFilename(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-end sm:items-center justify-center sm:p-4">
      <div className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-xl border border-slate-200 max-h-[92vh] overflow-y-auto pb-safe">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white px-4 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <HardDrive className="w-5 h-5 text-teal-700 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-display text-base font-semibold text-slate-900 truncate">
                Google Drive Entegrasyonu
              </h3>
              <p className="text-xs text-slate-500 truncate">
                İşlemlerinizi ve yedeğinizi Drive&apos;da güncel tutun
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 space-y-4">
          {/* Summary counts */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2.5">
              <div className="text-[11px] text-slate-500">İşlem</div>
              <div className="font-mono tabular-nums text-base font-semibold text-slate-900 mt-0.5">
                {transactions.length}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2.5">
              <div className="text-[11px] text-slate-500">Canlı</div>
              <div className="font-mono tabular-nums text-base font-semibold text-slate-900 mt-0.5">
                {colonies.length}
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2.5">
              <div className="text-[11px] text-slate-500">Envanter</div>
              <div className="font-mono tabular-nums text-base font-semibold text-slate-900 mt-0.5">
                {inventory.length}
              </div>
            </div>
          </div>

          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
              {error}
            </div>
          )}

          {notice && (
            <div className="p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-900">
              {notice}
            </div>
          )}

          {!driveToken ? (
            <div className="border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="space-y-1.5">
                <h4 className="text-sm font-semibold text-slate-900">
                  Google Drive Bağlantısını Başlatın
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Google hesabınızla bağlandığınızda yalnızca bu uygulamanın oluşturduğu{' '}
                  <span className="font-medium text-slate-900">{DRIVE_FOLDER_NAME}</span> klasörüne
                  erişilir; işlemleriniz tablo (CSV) ve tam yedek (JSON) olarak güncel tutulur.
                </p>
              </div>
              <button
                type="button"
                onClick={handleConnectDrive}
                disabled={connecting}
                className="w-full min-h-[46px] flex items-center justify-center gap-3 px-4 py-2.5 text-sm font-medium text-[#1f1f1f] bg-white hover:bg-slate-50 active:scale-[0.99] disabled:opacity-60 border border-[#747775] rounded-lg shadow-xs transition-all"
              >
                <GoogleLogoSvg className="w-5 h-5 shrink-0" />
                <span>
                  {connecting ? 'Google Drive bağlanıyor...' : 'Google ile Drive’a Bağlan'}
                </span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Sync status & primary action */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-sm font-semibold text-slate-900">
                      {autoSyncRunning
                        ? 'Drive otomatik senkronize ediliyor...'
                        : hasPendingChanges
                        ? 'Drive güncellemesi bekleniyor'
                        : syncPrefs.lastSyncedAt
                        ? autoSyncApproved && syncPrefs.autoSyncEnabled
                          ? 'Otomatik Drive senkronizasyonu aktif · Güncel'
                          : 'Drive dosyalarınız güncel'
                        : 'İlk Drive yedeği hazır'}
                    </div>
                    <div className="text-xs text-slate-500">
                      Son güncelleme:{' '}
                      <span className="font-mono tabular-nums text-slate-700">
                        {formatDriveDateTimeTR(syncPrefs.lastSyncedAt)}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadDriveFiles(driveToken)}
                    disabled={loadingFiles || Boolean(busyMessage)}
                    title="Drive dosyalarını yenile"
                    className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors shrink-0"
                  >
                    <RefreshCw className={`w-4 h-4 ${loadingFiles ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmAction({ type: 'sync' })}
                    disabled={Boolean(busyMessage)}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 active:scale-[0.99] disabled:opacity-60 rounded-lg transition-all"
                  >
                    <RefreshCw className={`w-4 h-4 ${busyMessage ? 'animate-spin' : ''}`} />
                    <span>
                      {busyMessage
                        ? busyMessage
                        : willOverwrite
                        ? "Drive'ı Şimdi Güncelle"
                        : "Drive'da Dosyaları Oluştur"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenTimestampedBackupConfirm}
                    disabled={Boolean(busyMessage)}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 active:scale-[0.99] disabled:opacity-60 border border-teal-200 rounded-lg transition-all whitespace-nowrap"
                  >
                    <Archive className="w-4 h-4 shrink-0" />
                    <span>Drive&apos;a Yedek Al</span>
                  </button>
                  {folderState?.folder?.webViewLink && (
                    <a
                      href={folderState.folder.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <FolderOpen className="w-4 h-4 text-slate-500" />
                      <span>Klasör</span>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                    </a>
                  )}
                </div>

                {/* Automatic sync & prompt toggles */}
                <div className="pt-2.5 border-t border-slate-100 space-y-2.5">
                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-800">
                        Otomatik Google Drive senkronizasyonu
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Bir kez onaylandıktan sonra her girişte Drive&apos;a otomatik bağlanır ve
                        tekrar onay beklemeden dosyaları güncel tutar.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={syncPrefs.autoSyncEnabled}
                      onChange={(e) => onToggleAutoSync(e.target.checked)}
                      className="w-4 h-4 accent-teal-700 rounded shrink-0"
                    />
                  </label>
                  {!syncPrefs.autoSyncEnabled && (
                    <label className="flex items-center justify-between gap-3 cursor-pointer">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-800">
                          İşlem sonrası manuel güncelleme uyarısı
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Yeni alış, satış veya düzenleme yaptığınızda güncelleme hatırlatıcısı gösterir.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={syncPrefs.autoPromptEnabled}
                        onChange={(e) => onToggleAutoPrompt(e.target.checked)}
                        className="w-4 h-4 accent-teal-700 rounded shrink-0"
                      />
                    </label>
                  )}
                </div>
              </div>

              {/* Files in Google Drive / KaridesHane */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    Google Drive / {DRIVE_FOLDER_NAME}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {folderState?.files.length ?? 0} dosya
                  </span>
                </div>

                {loadingFiles ? (
                  <div className="p-4 text-xs text-slate-500 text-center">
                    Drive dosyaları yükleniyor...
                  </div>
                ) : !folderState || folderState.files.length === 0 ? (
                  <div className="p-4 text-xs text-slate-500 text-center">
                    Henüz oluşturulmuş Drive dosyası yok. Yukarıdaki butonla ilk yedeğinizi oluşturabilirsiniz.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {folderState.files.map((file) => {
                      const isJson = file.name.endsWith('.json');
                      return (
                        <div
                          key={file.id}
                          className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            {isJson ? (
                              <FileJson className="w-4 h-4 text-teal-700 mt-0.5 shrink-0" />
                            ) : (
                              <FileSpreadsheet className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 truncate">
                                {file.name}
                              </div>
                              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                                {formatDriveDateTimeTR(file.modifiedTime)} ·{' '}
                                {formatDriveBytes(file.size)}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
                            {file.webViewLink && (
                              <a
                                href={file.webViewLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>Aç</span>
                              </a>
                            )}
                            {isJson && (
                              <button
                                type="button"
                                onClick={() => void handleRequestRestore(file)}
                                disabled={Boolean(busyMessage)}
                                className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg transition-colors"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Geri Yükle</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setConfirmAction({ type: 'delete', file })}
                              disabled={Boolean(busyMessage)}
                              aria-label={`${file.name} dosyasını sil`}
                              className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Dedicated Local Backup Download Section (available anytime) */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="space-y-0.5">
              <h4 className="text-xs font-semibold text-slate-900">Yedek Al (Cihaza İndir)</h4>
              <p className="text-[11px] text-slate-500">
                Tüm kayıtlarınızın anlık yedeğini telefonunuza veya bilgisayarınıza indirin.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleDownloadLocalJson}
                className="min-h-[42px] inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 active:scale-[0.99] border border-slate-200 rounded-lg transition-all"
              >
                <FileJson className="w-4 h-4 text-teal-700 shrink-0" />
                <span>Tam Yedek İndir (JSON)</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadLocalCsv}
                className="min-h-[42px] inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 active:scale-[0.99] border border-slate-200 rounded-lg transition-all"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>İşlemleri İndir (CSV)</span>
              </button>
            </div>
            {onOpenExcelImport && (
              <button
                type="button"
                onClick={onOpenExcelImport}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 active:scale-[0.99] border border-emerald-200 rounded-lg transition-all"
              >
                <FileSpreadsheet className="w-4 h-4 shrink-0" />
                <span>Excel Şablonu İndir / Eski Verileri Yükle (.xlsx)</span>
              </button>
            )}
          </div>

          {/* Collapsible explanation */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setInfoOpen((prev) => !prev)}
              className="w-full min-h-[42px] px-4 py-2.5 flex items-center justify-between text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <span>Google Drive senkronizasyonu nasıl çalışır?</span>
              {infoOpen ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>
            {infoOpen && (
              <div className="px-4 pb-3.5 pt-1 text-xs text-slate-600 space-y-1.5 border-t border-slate-100 leading-relaxed">
                <p>
                  • <strong className="text-slate-800">{DRIVE_CSV_FILENAME}</strong>: Tüm alış,
                  satış, kargo ve gider kayıtlarınızı Google E-Tablolar veya Excel ile doğrudan
                  açabileceğiniz tablo formatında tutar.
                </p>
                <p>
                  • <strong className="text-slate-800">{DRIVE_JSON_FILENAME}</strong>: İşlemler,
                  canlılar, envanter ve kâr-zarar özetlerinin tam yedeğini saklar; gerekirse eksik
                  işlemleri geri yükleyebilirsiniz.
                </p>
                <p>
                  • Mevcut dosyalar aynı bağlantı korunarak güncellenir ve her Drive değişikliği
                  öncesinde mutlaka onayınız alınır.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Explicit Confirmation Dialog for all mutating Drive operations */}
      {confirmAction && (
        <div className="fixed inset-0 z-[60] bg-slate-900/55 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-xl border border-slate-200 p-5 space-y-4 shadow-xl">
            {confirmAction.type === 'sync' && (
              <>
                <div className="space-y-1.5">
                  <h4 className="font-display text-base font-semibold text-slate-900">
                    {willOverwrite
                      ? 'Google Drive dosyaları güncellensin mi?'
                      : 'Google Drive dosyaları oluşturulsun mu?'}
                  </h4>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Google Drive hesabınızdaki{' '}
                    <span className="font-semibold text-slate-900">{DRIVE_FOLDER_NAME}</span>{' '}
                    klasöründe aşağıdaki 2 dosya{' '}
                    {willOverwrite ? 'mevcut içeriğin üzerine yazılarak güncellenecek' : 'oluşturulacak'}:
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5 text-xs text-slate-700">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900">{DRIVE_CSV_FILENAME}</span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {transactions.length} işlem
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900">{DRIVE_JSON_FILENAME}</span>
                    <span className="font-mono text-[11px] text-slate-500">
                      {transactions.length} işlem · {colonies.length} canlı · {inventory.length}{' '}
                      envanter
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    className="min-h-[42px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    İptal
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExecuteConfirmedAction()}
                    className="min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                  >
                    Onayla ve Güncelle
                  </button>
                </div>
              </>
            )}

            {confirmAction.type === 'backup' && (
              <>
                <div className="space-y-1.5">
                  <h4 className="font-display text-base font-semibold text-slate-900">
                    Google Drive&apos;a tarihli yedek alınsın mı?
                  </h4>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Mevcut dosyalarınızın üzerine yazmadan{' '}
                    <span className="font-semibold text-slate-900">{DRIVE_FOLDER_NAME}</span>{' '}
                    klasöründe ayrı bir tarihli yedek dosyası oluşturulacak:
                  </p>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1 text-xs text-slate-700">
                  <div className="font-medium text-slate-900 break-all">
                    {confirmAction.filename}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {transactions.length} işlem · {colonies.length} canlı · {inventory.length}{' '}
                    envanter
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    className="min-h-[42px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    İptal
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExecuteConfirmedAction()}
                    className="min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                  >
                    Onayla ve Yedek Al
                  </button>
                </div>
              </>
            )}

            {confirmAction.type === 'delete' && (
              <>
                <div className="space-y-1.5">
                  <h4 className="font-display text-base font-semibold text-slate-900">
                    Drive dosyasını silmeyi onaylayın
                  </h4>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    <span className="font-semibold text-slate-900">{confirmAction.file.name}</span>{' '}
                    dosyası Google Drive&apos;dan kalıcı olarak silinecek. Uygulama içindeki kayıtlarınız
                    etkilenmez, ancak silinen Drive dosyası geri alınamaz.
                  </p>
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    className="min-h-[42px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    İptal
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExecuteConfirmedAction()}
                    className="min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg"
                  >
                    Onayla ve Sil
                  </button>
                </div>
              </>
            )}

            {confirmAction.type === 'restore' && (
              <>
                <div className="space-y-1.5">
                  <h4 className="font-display text-base font-semibold text-slate-900">
                    Drive yedeğinden geri yükleme
                  </h4>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    <span className="font-semibold text-slate-900">{confirmAction.file.name}</span>{' '}
                    dosyasında uygulamada bulunmayan{' '}
                    <span className="font-semibold text-slate-900">
                      {confirmAction.missingTransactions.length} işlem
                    </span>{' '}
                    tespit edildi. Bu işlemler mevcut kayıtlarınıza eklensin mi?
                  </p>
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setConfirmAction(null)}
                    className="min-h-[42px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                  >
                    İptal
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExecuteConfirmedAction()}
                    className="min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                  >
                    Onayla ve Geri Yükle
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
