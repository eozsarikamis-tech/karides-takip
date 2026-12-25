import React, { useMemo, useState } from 'react';
import {
  type Colony,
  type FinanceTab,
  type InventoryItem,
  type PurchaseShortcut,
  SHIPPING_METHOD_LABELS,
  SHIPPING_METHOD_OPTIONS,
  type Transaction,
  type TransactionType,
  TX_TYPE_LABELS,
} from '../types';
import {
  deleteTransactionWithRollback,
  type TransactionInput,
  updateTransaction,
} from '../services/hatcheryService';
import {
  buildColonyPriceStats,
  calculatePnL,
  downloadCsv,
  findHeaterPackInventoryItem,
  findStraforInventoryItem,
  formatDateTR,
  formatNumber,
  formatShippingAmountsTag,
  formatTRY,
  getAllSpeciesGroups,
  getTransactionShippingCollected,
  getTransactionShippingTotal,
  todayISO,
} from '../utils/analytics';
import { formatInputTitleCase } from '../utils/textFormat';
import { CollapsibleCard } from './CollapsibleCard';
import { MonthlyProfitView } from './MonthlyProfitView';
import { PurchaseSourceField } from './PurchaseSourceField';
import { Download, Pencil, Search, Trash2, X } from 'lucide-react';

interface FinanceViewProps {
  uid: string;
  colonies: Colony[];
  inventory: InventoryItem[];
  transactions: Transaction[];
  purchaseShortcuts: PurchaseShortcut[];
  activeTab: FinanceTab;
  onTabChange: (tab: FinanceTab) => void;
}

const DEFAULT_TX: TransactionInput = {
  txType: 'sale_livestock',
  date: todayISO(),
  colonyId: '',
  itemLabel: '',
  genus: 'Caridina',
  quantity: 10,
  unitPrice: 250,
  totalAmount: 2500,
  counterparty: '',
  purchaseSource: '',
  shippingMethod: '',
  shippingCost: 0,
  packagingCost: 0,
  shippingFeeCollected: 0,
  notes: '',
};

export function FinanceView({
  uid,
  colonies,
  inventory,
  transactions,
  purchaseShortcuts,
  activeTab,
  onTabChange,
}: FinanceViewProps) {
  const [typeFilter, setTypeFilter] = useState<'ALL' | TransactionType>('ALL');
  const [search, setSearch] = useState('');

  // Edit-only modal state for existing ledger items
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [form, setForm] = useState<TransactionInput>(DEFAULT_TX);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const allGroups = useMemo(() => getAllSpeciesGroups(colonies), [colonies]);

  const pnl = useMemo(
    () => calculatePnL(transactions, colonies, []),
    [transactions, colonies]
  );

  const priceStats = useMemo(
    () => buildColonyPriceStats(colonies, transactions),
    [colonies, transactions]
  );

  const filteredTxs = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    return transactions
      .filter((t) => (typeFilter === 'ALL' ? true : t.txType === typeFilter))
      .filter((t) => {
        if (!q) return true;
        const shipLabel = t.shippingMethod ? SHIPPING_METHOD_LABELS[t.shippingMethod] : '';
        return (
          t.itemLabel.toLocaleLowerCase('tr-TR').includes(q) ||
          t.counterparty.toLocaleLowerCase('tr-TR').includes(q) ||
          (t.purchaseSource ?? '').toLocaleLowerCase('tr-TR').includes(q) ||
          t.notes.toLocaleLowerCase('tr-TR').includes(q) ||
          shipLabel.toLocaleLowerCase('tr-TR').includes(q)
        );
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions, typeFilter, search]);

  const openEdit = (tx: Transaction) => {
    const isSale = tx.direction === 'income';
    setEditingTx(tx);
    setForm({
      txType: tx.txType,
      date: tx.date,
      colonyId: tx.colonyId,
      itemLabel: tx.itemLabel,
      genus: tx.genus,
      quantity: tx.quantity,
      unitPrice: tx.unitPrice,
      totalAmount: tx.totalAmount,
      counterparty: isSale ? tx.counterparty : '',
      purchaseSource: isSale ? '' : (tx.purchaseSource || tx.counterparty || '').trim(),
      shippingMethod: tx.shippingMethod ?? '',
      shippingCost: tx.shippingCost ?? 0,
      packagingCost: tx.packagingCost ?? 0,
      shippingFeeCollected: tx.shippingFeeCollected ?? 0,
      notes: tx.notes,
    });
  };

  const defaultStraforUnitCost = useMemo(
    () => findStraforInventoryItem(inventory)?.unitCost ?? 0,
    [inventory]
  );
  const defaultHeaterUnitCost = useMemo(
    () => findHeaterPackInventoryItem(inventory)?.unitCost ?? 0,
    [inventory]
  );

  const computedEditUnitPrice =
    form.quantity > 0 && form.totalAmount >= 0
      ? Number((form.totalAmount / form.quantity).toFixed(2))
      : 0;

  const handleColonySelect = (colId: string) => {
    const col = colonies.find((c) => c.id === colId);
    if (!col) {
      setForm((prev) => ({ ...prev, colonyId: '' }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      colonyId: col.id,
      itemLabel: col.name,
      genus: col.genus,
    }));
  };

  const handleTypeChange = (txType: TransactionType) => {
    const isLivestock = txType === 'sale_livestock' || txType === 'buy_livestock';
    const isSale = txType === 'sale_livestock' || txType === 'sale_consumable';
    setForm((prev) => ({
      ...prev,
      txType,
      colonyId: isLivestock ? prev.colonyId : '',
      genus: isLivestock ? prev.genus : 'Genel',
      counterparty: isSale ? prev.counterparty || prev.purchaseSource || '' : '',
      purchaseSource: isSale ? '' : prev.purchaseSource || prev.counterparty || '',
      shippingMethod: isSale ? prev.shippingMethod || 'elden' : '',
      shippingCost: isSale ? prev.shippingCost ?? 0 : 0,
      packagingCost: isSale ? prev.packagingCost ?? 0 : 0,
      shippingFeeCollected: isSale ? prev.shippingFeeCollected ?? 0 : 0,
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTx || !form.itemLabel.trim()) return;
    setSaving(true);
    try {
      await updateTransaction(editingTx.id, {
        ...form,
        unitPrice: computedEditUnitPrice,
      });
      setEditingTx(null);
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'Tarih',
      'İşlem Tipi',
      'Yön',
      'Açıklama',
      'Tür',
      'Miktar',
      'Birim Fiyat (TL)',
      'Toplam Tutar (TL)',
      'Gönderim',
      'Alınan Kargo (TL)',
      'Kargo Maliyeti (TL)',
      'Kimden Alındı',
      'Kime Satıldı',
      'Not',
    ];
    const rows = filteredTxs.map((t) => [
      t.date,
      TX_TYPE_LABELS[t.txType],
      t.direction === 'income' ? 'Gelir' : 'Gider',
      t.itemLabel,
      t.genus,
      t.quantity,
      t.unitPrice,
      t.totalAmount,
      t.shippingMethod ? SHIPPING_METHOD_LABELS[t.shippingMethod] : '',
      getTransactionShippingCollected(t),
      getTransactionShippingTotal(t),
      t.direction === 'expense' ? (t.purchaseSource || t.counterparty || '') : '',
      t.direction === 'income' ? t.counterparty : '',
      t.notes,
    ]);
    downloadCsv(`KaridesHane_Finans_${todayISO()}.csv`, headers, rows);
  };

  const isLivestockTx = form.txType === 'sale_livestock' || form.txType === 'buy_livestock';
  const isSaleTx = form.txType === 'sale_livestock' || form.txType === 'sale_consumable';
  const isEditKargo =
    isSaleTx &&
    (form.shippingMethod === 'kargo' ||
      form.shippingMethod === 'kargo_strafor' ||
      form.shippingMethod === 'kargo_strafor_isitici');
  const isEditPackaged =
    isSaleTx &&
    (form.shippingMethod === 'kargo_strafor' || form.shippingMethod === 'kargo_strafor_isitici');

  return (
    <div className="space-y-6">
      {/* Sub-navigation inside Finans & Kâr-Zarar */}
      <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-stretch sm:self-start">
        <button
          type="button"
          onClick={() => onTabChange('summary')}
          className={`min-h-[40px] sm:min-h-0 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            activeTab === 'summary'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Kâr-Zarar & Hareketler
        </button>
        <button
          type="button"
          onClick={() => onTabChange('monthly')}
          className={`min-h-[40px] sm:min-h-0 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            activeTab === 'monthly'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Aylık Kâr
        </button>
      </div>

      {activeTab === 'monthly' ? (
        <MonthlyProfitView transactions={transactions} />
      ) : (
        <>
          {/* Row 1: Compact P&L Statement + Price Margin Table (Collapsible) */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-6 items-start">
        {/* P&L Statement */}
        <CollapsibleCard
          title="Kâr - Zarar Tablosu (P&L)"
          subtitle="Canlı ve sarf satış gelirleri ile tüm giderlerin kârlılık özeti"
          summary={
            <span className={pnl.operatingProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
              {pnl.operatingProfit >= 0 ? '+' : ''}
              {formatTRY(pnl.operatingProfit)}
            </span>
          }
          className="md:col-span-5"
        >
          <div className="divide-y divide-slate-100 text-sm">
            <div className="py-2 flex items-center justify-between text-xs text-slate-700">
              <span>Canlı Satış Gelirleri</span>
              <span className="font-mono tabular-nums font-medium text-emerald-700">
                +{formatTRY(pnl.livestockSalesRevenue)}
              </span>
            </div>
            <div className="py-2 flex items-center justify-between text-xs text-slate-700">
              <span>Sarf Malzeme Satış Gelirleri</span>
              <span className="font-mono tabular-nums font-medium text-emerald-700">
                +{formatTRY(pnl.consumableSalesRevenue)}
              </span>
            </div>
            {pnl.shippingRevenue > 0 && (
              <div className="py-2 flex items-center justify-between text-xs text-slate-700">
                <span>Alınan Kargo Ücretleri</span>
                <span className="font-mono tabular-nums font-medium text-emerald-700">
                  +{formatTRY(pnl.shippingRevenue)}
                </span>
              </div>
            )}
            <div className="py-2.5 flex items-center justify-between">
              <span className="font-semibold text-slate-900">Toplam Satış Geliri</span>
              <span className="font-mono tabular-nums font-semibold text-emerald-700">
                +{formatTRY(pnl.totalSalesRevenue)}
              </span>
            </div>
            <div className="py-2 flex items-center justify-between text-xs text-slate-600">
              <span>Canlı (Damızlık) Alımları</span>
              <span className="font-mono tabular-nums">−{formatTRY(pnl.livestockPurchaseCost)}</span>
            </div>
            <div className="py-2 flex items-center justify-between text-xs text-slate-600">
              <span>Sarf Malzeme Alımları</span>
              <span className="font-mono tabular-nums">−{formatTRY(pnl.consumableCost)}</span>
            </div>
            <div className="py-2 flex items-center justify-between text-xs text-slate-600">
              <span>İşletme Giderleri (Elektrik, Su, Kargo)</span>
              <span className="font-mono tabular-nums">−{formatTRY(pnl.operatingExpense)}</span>
            </div>
            {pnl.shippingExpense > 0 && (
              <div className="py-2 flex items-center justify-between text-xs text-slate-600">
                <span>Satış Kargo &amp; Paket Maliyeti</span>
                <span className="font-mono tabular-nums">−{formatTRY(pnl.shippingExpense)}</span>
              </div>
            )}
            <div className="py-3 flex items-center justify-between">
              <div>
                <div className="font-semibold text-slate-900">Toplam Kâr</div>
                <div className="text-xs text-slate-500">
                  Kâr Marjı: %{formatNumber(pnl.operatingMarginPct, 1)}
                </div>
              </div>
              <span
                className={`font-mono tabular-nums text-base font-bold ${
                  pnl.operatingProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {pnl.operatingProfit >= 0 ? '+' : ''}
                {formatTRY(pnl.operatingProfit)}
              </span>
            </div>
            <div className="py-2 flex items-center justify-between text-xs text-slate-600">
              <span>Demirbaş Yatırımları (CapEx)</span>
              <span className="font-mono tabular-nums">−{formatTRY(pnl.equipmentInvestment)}</span>
            </div>
            <div className="pt-3 flex items-center justify-between">
              <span className="font-medium text-slate-900">Net Nakit Akışı (Yatırım Dahil)</span>
              <span
                className={`font-mono tabular-nums font-semibold ${
                  pnl.netCashFlow >= 0 ? 'text-emerald-700' : 'text-slate-900'
                }`}
              >
                {pnl.netCashFlow >= 0 ? '+' : ''}
                {formatTRY(pnl.netCashFlow)}
              </span>
            </div>
          </div>
        </CollapsibleCard>

        {/* Unit Buy/Sell Price Tracking per Colony */}
        <CollapsibleCard
          title="Tür Bazlı Alış & Satış Fiyat Analizi"
          subtitle="Gerçekleşen işlem ortalamaları ve birim başına kâr marjları"
          summary={`${priceStats.length} tür`}
          className="md:col-span-7"
        >
          {priceStats.length === 0 ? (
            <div className="flex items-center justify-center text-xs text-slate-400 py-8">
              Fiyat karşılaştırması için önce koloni ekleyin.
            </div>
          ) : (
            <>
              {/* Mobile Portrait Species Price Cards */}
              <div className="sm:hidden divide-y divide-slate-100">
                {priceStats.map((row) => (
                  <div key={row.colonyId} className="py-3 first:pt-0 last:pb-0 space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <div className="font-medium text-sm text-slate-900">{row.name}</div>
                        <div className="text-xs text-slate-500">{row.genus}</div>
                      </div>
                      <div className="text-right font-mono tabular-nums text-xs">
                        <div className="font-semibold text-slate-900">{formatTRY(row.totalSalesRevenue)}</div>
                        <div className="text-slate-500">{formatNumber(row.totalSoldQty)} adet</div>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <div className="text-slate-500">Ort. Alış</div>
                        <div className="font-mono tabular-nums text-slate-800 font-medium mt-0.5">
                          {formatTRY(row.avgBuyPrice)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Ort. Satış</div>
                        <div className="font-mono tabular-nums text-slate-900 font-medium mt-0.5">
                          {row.totalSoldQty > 0 ? formatTRY(row.avgSellPrice) : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Birim Kâr</div>
                        <div className="font-mono tabular-nums mt-0.5">
                          {row.totalSoldQty > 0 ? (
                            <span
                              className={
                                row.unitMargin >= 0 ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-semibold'
                              }
                            >
                              {row.unitMargin >= 0 ? '+' : ''}
                              {formatTRY(row.unitMargin)}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Wide Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-2 pr-3 font-medium">Koloni</th>
                      <th className="py-2 px-2 font-medium text-right">Ort. Alış</th>
                      <th className="py-2 px-2 font-medium text-right">Ort. Satış</th>
                      <th className="py-2 px-2 font-medium text-right">Birim Kâr</th>
                      <th className="py-2 pl-2 font-medium text-right">Satılan · Ciro</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {priceStats.map((row) => (
                      <tr key={row.colonyId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-slate-900">{row.name}</div>
                          <div className="text-xs text-slate-500">{row.genus}</div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                          {formatTRY(row.avgBuyPrice)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-xs font-medium text-slate-900 whitespace-nowrap">
                          {row.totalSoldQty > 0 ? formatTRY(row.avgSellPrice) : '—'}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                          {row.totalSoldQty > 0 ? (
                            <>
                              <span
                                className={
                                  row.unitMargin >= 0 ? 'text-emerald-700 font-semibold' : 'text-rose-700 font-semibold'
                                }
                              >
                                {row.unitMargin >= 0 ? '+' : ''}
                                {formatTRY(row.unitMargin)}
                              </span>
                              <span className="text-slate-400 ml-1">(%{formatNumber(row.marginPct, 0)})</span>
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-xs whitespace-nowrap">
                          <div className="font-semibold text-slate-900">{formatTRY(row.totalSalesRevenue)}</div>
                          <div className="text-slate-500">{formatNumber(row.totalSoldQty)} adet</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CollapsibleCard>
      </div>

      {/* Row 2: Transaction Filter Bar + Full Ledger */}
      <div className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto no-scrollbar max-w-full self-stretch lg:self-start">
            {(
              [
                ['ALL', 'Tümü'],
                ['sale_livestock', 'Canlı Satışı'],
                ['sale_consumable', 'Sarf Satışı'],
                ['buy_livestock', 'Canlı Alımı'],
                ['buy_consumable', 'Sarf Alımı'],
                ['buy_equipment', 'Demirbaş'],
                ['operating_expense', 'İşletme'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setTypeFilter(val)}
                className={`min-h-[38px] sm:min-h-0 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  typeFilter === val
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-60">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(formatInputTitleCase(e))}
                placeholder="Açıklama veya müşteri/tedarikçi ara..."
                className="w-full min-h-[42px] sm:min-h-0 pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-teal-600"
              />
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="min-h-[42px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="sm:hidden">CSV</span>
              <span className="hidden sm:inline">CSV İndir</span>
            </button>
          </div>
        </div>

        <CollapsibleCard
          title="Finansal Hareketler Defteri"
          subtitle="Tüm gelir ve gider kayıtları"
          summary={`${filteredTxs.length} kayıt`}
          noPadding
        >
          {filteredTxs.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Seçili kriterlere uygun finansal hareket bulunamadı.
            </div>
          ) : (
            <>
              {/* Mobile Portrait Ledger Cards */}
              <div className="sm:hidden divide-y divide-slate-100">
                {filteredTxs.map((tx) => (
                  <div key={tx.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-sm text-slate-900">{tx.itemLabel}</div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span className="font-mono tabular-nums">{formatDateTR(tx.date)}</span>
                          <span>·</span>
                          <span>{TX_TYPE_LABELS[tx.txType]}</span>
                          {tx.shippingMethod ? (
                            <>
                              <span>·</span>
                              <span className="text-teal-700 font-medium">
                                {SHIPPING_METHOD_LABELS[tx.shippingMethod]}
                                {formatShippingAmountsTag(tx)}
                              </span>
                            </>
                          ) : null}
                          {tx.direction === 'expense' ? (
                            (tx.purchaseSource || tx.counterparty) ? (
                              <>
                                <span>·</span>
                                <span className="text-teal-700 font-medium">
                                  Kimden: {tx.purchaseSource || tx.counterparty}
                                </span>
                              </>
                            ) : null
                          ) : tx.counterparty ? (
                            <>
                              <span>·</span>
                              <span className="text-slate-700 font-medium">
                                Kime: {tx.counterparty}
                              </span>
                            </>
                          ) : null}
                        </div>
                        {tx.notes && <div className="text-xs text-slate-400 mt-0.5">{tx.notes}</div>}
                      </div>
                      <div
                        className={`font-mono tabular-nums text-sm font-semibold whitespace-nowrap shrink-0 ${
                          tx.direction === 'income' ? 'text-emerald-700' : 'text-slate-900'
                        }`}
                      >
                        {tx.direction === 'income' ? '+' : '−'}
                        {formatTRY(tx.totalAmount)}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="font-mono tabular-nums text-xs text-slate-500">
                        {tx.quantity > 0 ? `${formatNumber(tx.quantity)} × ${formatTRY(tx.unitPrice)}` : '—'}
                      </span>
                      <div>
                        {confirmDeleteId === tx.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteTransactionWithRollback(
                                  tx,
                                  colonies,
                                  inventory,
                                  transactions
                                );
                                setConfirmDeleteId(null);
                              }}
                              className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-white bg-rose-600 rounded-lg"
                            >
                              Sil
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-[36px] px-2.5 py-1.5 text-xs text-slate-600"
                            >
                              İptal
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(tx)}
                              aria-label="İşlemi düzenle"
                              className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-500 active:bg-slate-100 rounded-lg border border-slate-200"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(tx.id)}
                              aria-label="İşlemi sil"
                              className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-400 active:bg-rose-50 active:text-rose-700 rounded-lg border border-slate-200"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Wide Ledger Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                    <th className="py-3 px-4 font-medium">Tarih</th>
                    <th className="py-3 px-3 font-medium">Açıklama · Kimden / Kime</th>
                    <th className="py-3 px-3 font-medium">Kategori</th>
                    <th className="py-3 px-3 font-medium text-right">Miktar × Birim</th>
                    <th className="py-3 px-3 font-medium text-right">Toplam</th>
                    <th className="py-3 px-4 font-medium text-right">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTxs.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                        {formatDateTR(tx.date)}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-medium text-slate-900">{tx.itemLabel}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {tx.direction === 'expense' ? (
                            <span className="text-teal-700 font-medium">
                              {tx.purchaseSource || tx.counterparty || 'Genel'}
                            </span>
                          ) : (
                            <span className="text-slate-700 font-medium">
                              {tx.counterparty || 'Genel'}
                            </span>
                          )}
                          {tx.genus !== 'Genel' ? ` · ${tx.genus}` : ''}
                          {tx.shippingMethod ? (
                            <span className="text-teal-700 font-medium">
                              {` · ${SHIPPING_METHOD_LABELS[tx.shippingMethod]}${formatShippingAmountsTag(tx)}`}
                            </span>
                          ) : null}
                          {tx.notes ? ` · ${tx.notes}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600 whitespace-nowrap">
                        {TX_TYPE_LABELS[tx.txType]}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                        {tx.quantity > 0 ? `${formatNumber(tx.quantity)} × ${formatTRY(tx.unitPrice)}` : '—'}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          tx.direction === 'income' ? 'text-emerald-700' : 'text-slate-900'
                        }`}
                      >
                        {tx.direction === 'income' ? '+' : '−'}
                        {formatTRY(tx.totalAmount)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {confirmDeleteId === tx.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteTransactionWithRollback(
                                  tx,
                                  colonies,
                                  inventory,
                                  transactions
                                );
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-1 text-xs font-medium text-white bg-rose-600 rounded"
                            >
                              Sil
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-xs text-slate-600"
                            >
                              İptal
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(tx)}
                              aria-label="İşlemi düzenle"
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(tx.id)}
                              aria-label="İşlemi sil"
                              className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-md"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          )}
        </CollapsibleCard>
      </div>
        </>
      )}

      {/* Edit Existing Transaction Modal — Mobile Bottom Sheet */}
      {editingTx && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white border-t sm:border border-slate-200 rounded-t-2xl sm:rounded-xl max-w-lg w-full max-h-[92dvh] overflow-y-auto p-4 sm:p-6 pb-safe space-y-4">
            <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto -mt-1 mb-1 sm:hidden" />
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                Finansal İşlemi Düzenle
              </h3>
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                aria-label="Kapat"
                className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center text-slate-400 hover:text-slate-700 active:bg-slate-100 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">İşlem Tipi</label>
                  <select
                    value={form.txType}
                    onChange={(e) => handleTypeChange(e.target.value as TransactionType)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="sale_livestock">Canlı Satışı (Gelir)</option>
                    <option value="sale_consumable">Sarf Malzeme Satışı (Gelir)</option>
                    <option value="buy_livestock">Canlı Alımı (Gider)</option>
                    <option value="buy_consumable">Sarf Malzeme Alımı (Gider)</option>
                    <option value="buy_equipment">Demirbaş Alımı (Yatırım)</option>
                    <option value="operating_expense">İşletme Gideri (Elektrik/Su/Kargo)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tarih</label>
                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              {isLivestockTx && colonies.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Bağlı Koloni</label>
                    <select
                      value={form.colonyId}
                      onChange={(e) => handleColonySelect(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="">Genel / Kolonisiz</option>
                      {colonies.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.genus})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Tür Grubu</label>
                    <select
                      value={form.genus}
                      onChange={(e) => setForm({ ...form, genus: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      {allGroups.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                      {!allGroups.includes(form.genus) && form.genus !== 'Genel' && (
                        <option value={form.genus}>{form.genus}</option>
                      )}
                      <option value="Genel">Genel</option>
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Açıklama / Ürün</label>
                <input
                  required
                  maxLength={100}
                  value={form.itemLabel}
                  onChange={(e) => setForm({ ...form, itemLabel: formatInputTitleCase(e) })}
                  placeholder={
                    form.txType === 'sale_consumable'
                      ? 'Örn: SaltyShrimp GH+ 50g bölünmüş paket'
                      : 'Örn: Crystal Red PRL satışı, Kasım elektrik faturası'
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Miktar / Adet</label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Toplam Fiyat (₺)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    required
                    value={form.totalAmount}
                    onChange={(e) => setForm({ ...form, totalAmount: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono font-semibold border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Birim Fiyat (Oto)
                  </label>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={`₺${formatNumber(
                      computedEditUnitPrice,
                      computedEditUnitPrice % 1 === 0 ? 0 : 2
                    )}`}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-slate-50 text-slate-600"
                  />
                </div>
              </div>

              {isSaleTx && (
                <div className="space-y-2.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">
                      Gönderim Şekli
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {SHIPPING_METHOD_OPTIONS.map((opt) => {
                        const selected = form.shippingMethod === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => {
                              const next = form.shippingMethod === opt.value ? '' : opt.value;
                              const nextPkg =
                                next === 'kargo_strafor'
                                  ? defaultStraforUnitCost
                                  : next === 'kargo_strafor_isitici'
                                    ? Number((defaultStraforUnitCost + defaultHeaterUnitCost).toFixed(2))
                                    : 0;
                              setForm((prev) => ({
                                ...prev,
                                shippingMethod: next,
                                shippingCost:
                                  next === '' || next === 'elden' ? 0 : prev.shippingCost ?? 0,
                                shippingFeeCollected:
                                  next === '' || next === 'elden'
                                    ? 0
                                    : prev.shippingFeeCollected ?? 0,
                                packagingCost: nextPkg,
                              }));
                            }}
                            aria-pressed={selected}
                            className={`min-h-[40px] px-3 py-2 text-xs font-medium rounded-lg border text-left transition-colors ${
                              selected
                                ? 'bg-teal-50 border-teal-700 text-teal-900 font-semibold'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {isEditKargo && (
                    <div
                      className={`grid grid-cols-1 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-lg ${
                        isEditPackaged ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
                      }`}
                    >
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Alınan Kargo (₺)
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="0.5"
                          value={form.shippingFeeCollected ?? 0}
                          onChange={(e) =>
                            setForm({ ...form, shippingFeeCollected: Number(e.target.value) })
                          }
                          className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Ödenen Kargo (₺)
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="0.5"
                          value={form.shippingCost ?? 0}
                          onChange={(e) =>
                            setForm({ ...form, shippingCost: Number(e.target.value) })
                          }
                          className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                        />
                      </div>
                      {isEditPackaged && (
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            {form.shippingMethod === 'kargo_strafor_isitici'
                              ? 'Strafor + Isıtıcı (₺)'
                              : 'Strafor (₺)'}
                          </label>
                          <input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step="0.5"
                            value={form.packagingCost ?? 0}
                            onChange={(e) =>
                              setForm({ ...form, packagingCost: Number(e.target.value) })
                            }
                            className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {isSaleTx ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-medium text-slate-700">
                      Kime Satıldı
                    </label>
                    {form.counterparty.trim() && (
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, counterparty: '' })}
                        className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
                      >
                        Temizle
                      </button>
                    )}
                  </div>
                  <input
                    maxLength={80}
                    value={form.counterparty}
                    onChange={(e) => setForm({ ...form, counterparty: formatInputTitleCase(e) })}
                    placeholder="Alıcı / müşteri, hobici veya petshop adı..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              ) : (
                <PurchaseSourceField
                  uid={uid}
                  value={form.purchaseSource ?? ''}
                  onChange={(next) => setForm({ ...form, purchaseSource: next })}
                  shortcuts={purchaseShortcuts}
                  placeholder="Kişi, üretici, petshop veya mağaza adı..."
                  inputClassName="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notlar</label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: formatInputTitleCase(e) })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingTx(null)}
                  className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-none px-4 py-2.5 sm:py-2 text-xs font-medium text-slate-600 bg-slate-100 sm:bg-transparent rounded-xl sm:rounded-lg"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] sm:min-h-0 flex-[2] sm:flex-none px-5 py-2.5 sm:py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-xl sm:rounded-lg"
                >
                  {saving ? 'Kaydediliyor...' : 'Kaydet'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
