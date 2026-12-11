import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import { importHatcheryBulkData } from '../services/hatcheryService';
import { TX_TYPE_LABELS, type Colony, type InventoryItem, type Transaction } from '../types';
import { formatDateTR, formatTRY } from '../utils/analytics';
import {
  downloadExcelTemplate,
  parseExcelFileForImport,
  type ParsedExcelImport,
} from '../utils/excelTemplate';

interface ExcelImportModalProps {
  uid: string;
  colonies: Colony[];
  inventory: InventoryItem[];
  transactions: Transaction[];
  onClose: () => void;
}

export function ExcelImportModal({
  uid,
  colonies,
  inventory,
  transactions,
  onClose,
}: ExcelImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [parsed, setParsed] = useState<ParsedExcelImport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(true);
  const [warningsOpen, setWarningsOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const hasExistingData = colonies.length > 0 || inventory.length > 0 || transactions.length > 0;

  const handleDownloadTemplate = (mode: 'template' | 'with_data') => {
    setError(null);
    const filename = downloadExcelTemplate({
      mode,
      colonies,
      inventory,
      transactions,
    });
    setNotice(
      mode === 'with_data'
        ? `Mevcut verilerinizle Excel dosyası indirildi: ${filename}`
        : `Boş Excel şablonu indirildi: ${filename}`
    );
  };

  const processFile = async (file: File) => {
    setParsing(true);
    setError(null);
    setNotice(null);
    setParsed(null);
    try {
      const result = await parseExcelFileForImport({
        file,
        existingColonies: colonies,
        existingInventory: inventory,
        existingTransactions: transactions,
        skipExamples: true,
      });
      setParsed(result);
      setPreviewOpen(true);
      setWarningsOpen(result.warnings.length > 0 && result.warnings.length <= 5);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Dosya okunamadı: ${err.message}`
          : 'Excel dosyası okunamadı. Geçerli bir .xlsx, .xls veya .csv dosyası seçin.'
      );
    } finally {
      setParsing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  const totalToImport = parsed
    ? parsed.transactions.length + parsed.colonies.length + parsed.inventory.length
    : 0;

  const totalDuplicatesSkipped = parsed
    ? parsed.skippedDuplicates.transactions +
      parsed.skippedDuplicates.colonies +
      parsed.skippedDuplicates.inventory
    : 0;

  const handleConfirmImport = async () => {
    if (!parsed || totalToImport === 0) return;
    setImporting(true);
    setError(null);
    setNotice(null);
    try {
      const summary = await importHatcheryBulkData({
        uid,
        colonies: parsed.colonies,
        inventory: parsed.inventory,
        transactions: parsed.transactions,
        existingColonies: colonies,
      });
      const parts: string[] = [];
      if (summary.transactionsAdded > 0) parts.push(`${summary.transactionsAdded} işlem`);
      if (summary.coloniesAdded > 0) parts.push(`${summary.coloniesAdded} canlı`);
      if (summary.inventoryAdded > 0) parts.push(`${summary.inventoryAdded} envanter`);
      setNotice(`Excel verileri uygulamaya aktarıldı: ${parts.join(', ')}.`);
      setParsed(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Aktarım sırasında hata oluştu: ${err.message}`
          : 'Veriler aktarılırken bir hata oluştu.'
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-end sm:items-center justify-center sm:p-4">
      <div className="bg-white w-full sm:max-w-xl rounded-t-2xl sm:rounded-xl border border-slate-200 max-h-[92vh] overflow-y-auto pb-safe">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white px-4 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileSpreadsheet className="w-5 h-5 text-emerald-700 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-display text-base font-semibold text-slate-900 truncate">
                Excel Şablonu & Toplu Yükleme
              </h3>
              <p className="text-xs text-slate-500 truncate">
                Önceki kayıtlarınızı Excel&apos;de hazırlayıp tek adımda içeri aktarın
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
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800">
              {error}
            </div>
          )}

          {notice && (
            <div className="p-3 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-900 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {/* Step 1: Download Template */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="space-y-0.5">
              <h4 className="text-xs font-semibold text-slate-900">1. Excel Şablonunu İndir</h4>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                İçinde <span className="font-medium text-slate-700">İşlemler</span>,{' '}
                <span className="font-medium text-slate-700">Canlılar</span>,{' '}
                <span className="font-medium text-slate-700">Envanter</span> ve{' '}
                <span className="font-medium text-slate-700">Kılavuz</span> sekmeleri bulunan hazır
                Excel dosyasını indirin.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => handleDownloadTemplate('template')}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 active:scale-[0.99] rounded-lg transition-all"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>Boş Şablonu İndir (.xlsx)</span>
              </button>
              {hasExistingData && (
                <button
                  type="button"
                  onClick={() => handleDownloadTemplate('with_data')}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 active:scale-[0.99] border border-slate-200 rounded-lg transition-all whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>Mevcut Verilerimle İndir</span>
                </button>
              )}
            </div>
          </div>

          {/* Step 2: Upload Excel */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="space-y-0.5">
              <h4 className="text-xs font-semibold text-slate-900">
                2. Doldurduğunuz Excel Dosyasını Yükleyin
              </h4>
              <p className="text-[11px] text-slate-500">
                .xlsx, .xls veya .csv dosyalarını seçin; yüklemeden önce tüm kayıtları önizleyebilirsiniz.
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
              onChange={handleFileChange}
              className="hidden"
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`cursor-pointer border-2 border-dashed rounded-xl px-4 py-6 text-center transition-colors ${
                dragging
                  ? 'border-teal-500 bg-teal-50/60'
                  : 'border-slate-300 hover:border-teal-500 hover:bg-slate-50'
              }`}
            >
              <Upload className="w-6 h-6 text-teal-700 mx-auto mb-2" />
              <div className="text-xs font-semibold text-slate-900">
                {parsing
                  ? 'Excel dosyası okunuyor...'
                  : parsed
                  ? `Seçili dosya: ${parsed.fileName}`
                  : 'Excel dosyasını seçmek için dokunun veya sürükleyin'}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Desteklenen biçimler: .xlsx · .xls · .csv
              </div>
            </div>
          </div>

          {/* Parsed Preview */}
          {parsed && (
            <div className="border border-teal-200 bg-teal-50/30 rounded-xl p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-900">Aktarım Önizlemesi</div>
                <button
                  type="button"
                  onClick={() => setParsed(null)}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-900"
                >
                  Temizle
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
                  <div className="text-[11px] text-slate-500">Yeni İşlem</div>
                  <div className="font-mono tabular-nums text-base font-semibold text-slate-900">
                    {parsed.transactions.length}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
                  <div className="text-[11px] text-slate-500">Yeni Canlı</div>
                  <div className="font-mono tabular-nums text-base font-semibold text-slate-900">
                    {parsed.colonies.length}
                  </div>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg px-3 py-2">
                  <div className="text-[11px] text-slate-500">Yeni Envanter</div>
                  <div className="font-mono tabular-nums text-base font-semibold text-slate-900">
                    {parsed.inventory.length}
                  </div>
                </div>
              </div>

              {(parsed.skippedExamples > 0 || totalDuplicatesSkipped > 0) && (
                <div className="text-[11px] text-slate-600 space-y-0.5">
                  {parsed.skippedExamples > 0 && (
                    <div>• {parsed.skippedExamples} adet [ÖRNEK] satır otomatik atlandı.</div>
                  )}
                  {totalDuplicatesSkipped > 0 && (
                    <div>
                      • {totalDuplicatesSkipped} adet zaten kayıtlı satır tekrar eklenmemesi için
                      atlandı.
                    </div>
                  )}
                </div>
              )}

              {/* Preview items (collapsible) */}
              {totalToImport > 0 && (
                <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setPreviewOpen((p) => !p)}
                    className="w-full px-3 py-2 flex items-center justify-between text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <span>Eklenecek kayıtları önizle ({totalToImport})</span>
                    {previewOpen ? (
                      <ChevronUp className="w-4 h-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    )}
                  </button>
                  {previewOpen && (
                    <div className="border-t border-slate-100 divide-y divide-slate-100 max-h-52 overflow-y-auto text-xs">
                      {parsed.transactions.slice(0, 8).map((t, idx) => (
                        <div
                          key={`tx-${idx}`}
                          className="px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate">
                              {t.itemLabel}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {formatDateTR(t.date)} · {TX_TYPE_LABELS[t.txType]} · {t.quantity}{' '}
                              adet (Birim {formatTRY(t.unitPrice)})
                            </div>
                          </div>
                          <div className="font-mono tabular-nums font-semibold text-slate-900 shrink-0">
                            {formatTRY(t.totalAmount)}
                          </div>
                        </div>
                      ))}
                      {parsed.transactions.length > 8 && (
                        <div className="px-3 py-1.5 text-[11px] text-slate-500 bg-slate-50">
                          +{parsed.transactions.length - 8} işlem daha...
                        </div>
                      )}
                      {parsed.colonies.slice(0, 5).map((c, idx) => (
                        <div
                          key={`col-${idx}`}
                          className="px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate">
                              Canlı: {c.name}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {c.genus} · Ort. Alış {formatTRY(c.avgBuyPrice)}
                            </div>
                          </div>
                          <div className="font-mono tabular-nums text-slate-700 shrink-0">
                            {c.currentCount} adet
                          </div>
                        </div>
                      ))}
                      {parsed.inventory.slice(0, 5).map((item, idx) => (
                        <div
                          key={`inv-${idx}`}
                          className="px-3 py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate">
                              {item.itemType === 'demirbas' ? 'Demirbaş' : 'Sarf'}: {item.name}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {item.category} · Birim {formatTRY(item.unitCost)}
                            </div>
                          </div>
                          <div className="font-mono tabular-nums text-slate-700 shrink-0">
                            {item.quantity} {item.unit}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Warnings (collapsible) */}
              {parsed.warnings.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setWarningsOpen((p) => !p)}
                    className="w-full px-3 py-2 flex items-center justify-between text-xs font-medium text-amber-900"
                  >
                    <span>Uyarılar ({parsed.warnings.length})</span>
                    {warningsOpen ? (
                      <ChevronUp className="w-4 h-4 text-amber-700" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-amber-700" />
                    )}
                  </button>
                  {warningsOpen && (
                    <div className="px-3 pb-2.5 pt-1 border-t border-amber-200/70 space-y-1 text-[11px] text-amber-900 max-h-32 overflow-y-auto">
                      {parsed.warnings.map((w, idx) => (
                        <div key={idx}>• {w}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={importing}
                  className="min-h-[42px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
                >
                  Başka Dosya Seç
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmImport()}
                  disabled={importing || totalToImport === 0}
                  className="min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors"
                >
                  {importing
                    ? 'Uygulamaya aktarılıyor...'
                    : totalToImport === 0
                    ? 'Aktarılacak Yeni Kayıt Yok'
                    : `${totalToImport} Kaydı Uygulamaya Aktar`}
                </button>
              </div>
            </div>
          )}

          {/* Collapsible Guide */}
          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <button
              type="button"
              onClick={() => setGuideOpen((p) => !p)}
              className="w-full min-h-[42px] px-4 py-2.5 flex items-center justify-between text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <span>Excel dosyasını doldururken nelere dikkat etmeliyim?</span>
              {guideOpen ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>
            {guideOpen && (
              <div className="px-4 pb-3.5 pt-1 text-xs text-slate-600 space-y-1.5 border-t border-slate-100 leading-relaxed">
                <p>
                  • Sadece doldurmak istediğiniz sekmelere (örneğin yalnızca{' '}
                  <strong className="text-slate-800">İşlemler</strong>) kayıt girebilirsiniz; diğer
                  sekmeler boş bırakılabilir.
                </p>
                <p>
                  • Birim fiyat yazmanız gerekmez: <strong className="text-slate-800">Miktar</strong>{' '}
                  ve <strong className="text-slate-800">Toplam Fiyat (TL)</strong> üzerinden birim
                  fiyat otomatik hesaplanır.
                </p>
                <p>
                  • Şablondaki <strong className="text-slate-800">[ÖRNEK]</strong> satırlar ve
                  uygulamada zaten mevcut olan aynı kayıtlar otomatik olarak atlanır.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
