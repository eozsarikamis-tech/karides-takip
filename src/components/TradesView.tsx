import { useMemo, useState } from 'react';
import {
  type Colony,
  type InventoryItem,
  SHIPPING_METHOD_LABELS,
  type Transaction,
} from '../types';
import {
  buildProductTradeSummaries,
  downloadCsv,
  formatDateTR,
  formatNumber,
  formatShippingAmountsTag,
  formatTRY,
  formatUnitCost,
  getTransactionShippingCollected,
  getTransactionShippingTotal,
  type ProductTradeCategory,
  type ProductTradeSummary,
} from '../utils/analytics';
import { CollapsibleCard, CollapsibleKpiCard } from './CollapsibleCard';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Search,
  X,
} from 'lucide-react';

interface TradesViewProps {
  colonies: Colony[];
  inventory: InventoryItem[];
  transactions: Transaction[];
  onGoToOverview: () => void;
  onOpenExcelImport?: () => void;
}

type ViewMode = 'products' | 'history';
type CategoryFilter = 'all' | ProductTradeCategory;
type DirectionFilter = 'all' | 'buy' | 'sale';
type ProductSort = 'recent' | 'top_sales' | 'top_buys' | 'top_net' | 'name';

const CATEGORY_LABELS: Record<ProductTradeCategory, string> = {
  canli: 'Canlı',
  sarf: 'Sarf',
  demirbas: 'Demirbaş',
};

function formatUnitPrice(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return '₺0';
  const decimals = Math.abs(price % 1) < 0.005 ? 0 : 2;
  return `₺${formatNumber(price, decimals)}`;
}

function formatQty(qty: number): string {
  const decimals = Math.abs(qty % 1) < 0.005 ? 0 : 1;
  return formatNumber(qty, decimals);
}

function getTxCategory(tx: Transaction): ProductTradeCategory {
  if (tx.txType === 'buy_livestock' || tx.txType === 'sale_livestock') return 'canli';
  if (tx.txType === 'buy_equipment') return 'demirbas';
  return 'sarf';
}

function getTxUnitPrice(tx: Transaction): number {
  if (tx.unitPrice > 0) return tx.unitPrice;
  if (tx.quantity > 0 && tx.totalAmount > 0) {
    return Number((tx.totalAmount / tx.quantity).toFixed(2));
  }
  return 0;
}

export function TradesView({
  colonies,
  inventory,
  transactions,
  onGoToOverview,
  onOpenExcelImport,
}: TradesViewProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('products');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>('all');
  const [productSort, setProductSort] = useState<ProductSort>('recent');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [cardDirectionFilter, setCardDirectionFilter] = useState<Record<string, DirectionFilter>>({});

  const productSummaries = useMemo(
    () => buildProductTradeSummaries(colonies, inventory, transactions),
    [colonies, inventory, transactions]
  );

  // All purchase & sale transactions (excluding operating expenses like electricity/water)
  const tradeTransactions = useMemo(
    () =>
      transactions
        .filter((t) => t.txType !== 'operating_expense')
        .sort((a, b) => b.date.localeCompare(a.date)),
    [transactions]
  );

  const kpiTotals = useMemo(() => {
    const scopedTxs =
      categoryFilter === 'all'
        ? tradeTransactions
        : tradeTransactions.filter((tx) => getTxCategory(tx) === categoryFilter);

    const scopedProductCount =
      categoryFilter === 'all'
        ? productSummaries.length
        : productSummaries.filter((p) => p.category === categoryFilter).length;

    let buyTotal = 0;
    let buyCount = 0;
    let buyQty = 0;
    let saleTotal = 0;
    let saleCount = 0;
    let saleQty = 0;
    let shippingCollectedTotal = 0;
    let shippingTotal = 0;
    let livestockBuy = 0;
    let sarfBuy = 0;
    let equipmentBuy = 0;
    let livestockSale = 0;
    let sarfSale = 0;

    for (const tx of scopedTxs) {
      if (tx.direction === 'expense') {
        buyTotal += tx.totalAmount;
        buyCount += 1;
        buyQty += tx.quantity;
        if (tx.txType === 'buy_livestock') livestockBuy += tx.totalAmount;
        else if (tx.txType === 'buy_consumable') sarfBuy += tx.totalAmount;
        else if (tx.txType === 'buy_equipment') equipmentBuy += tx.totalAmount;
      } else {
        saleTotal += tx.totalAmount;
        saleCount += 1;
        saleQty += tx.quantity;
        shippingCollectedTotal += getTransactionShippingCollected(tx);
        shippingTotal += getTransactionShippingTotal(tx);
        if (tx.txType === 'sale_livestock') livestockSale += tx.totalAmount;
        else if (tx.txType === 'sale_consumable') sarfSale += tx.totalAmount;
      }
    }

    return {
      buyTotal,
      buyCount,
      buyQty,
      saleTotal,
      saleCount,
      saleQty,
      shippingCollectedTotal,
      shippingTotal,
      netDiff: saleTotal + shippingCollectedTotal - buyTotal - shippingTotal,
      scopedProductCount,
      livestockBuy,
      sarfBuy,
      equipmentBuy,
      livestockSale,
      sarfSale,
    };
  }, [tradeTransactions, productSummaries, categoryFilter]);

  const kpiCopy = useMemo(() => {
    const shipParts: string[] = [];
    if (kpiTotals.shippingCollectedTotal > 0) {
      shipParts.push(`Alınan kargo +${formatTRY(kpiTotals.shippingCollectedTotal)}`);
    }
    if (kpiTotals.shippingTotal > 0) {
      shipParts.push(`Kargo maliyeti −${formatTRY(kpiTotals.shippingTotal)}`);
    }
    const shippingHint = shipParts.length > 0 ? ` · ${shipParts.join(' · ')}` : '';
    if (categoryFilter === 'canli') {
      return {
        buyLabel: 'Canlı Alışı',
        saleLabel: 'Canlı Satışı',
        netLabel: 'Canlı Alış / Satış Farkı',
        itemUnit: 'canlı',
        buyFooter:
          kpiTotals.buyCount > 0
            ? `${formatQty(kpiTotals.buyQty)} adet canlı alımı`
            : 'Canlı alım kaydı yok',
        saleFooter:
          kpiTotals.saleCount > 0
            ? `${formatQty(kpiTotals.saleQty)} adet canlı satışı`
            : 'Henüz canlı satışı yok',
        netFooter: `Canlı satış geliri − alım toplamı${shippingHint}`,
      };
    }
    if (categoryFilter === 'sarf') {
      return {
        buyLabel: 'Sarf Alışı',
        saleLabel: 'Sarf Satışı',
        netLabel: 'Sarf Alış / Satış Farkı',
        itemUnit: 'sarf',
        buyFooter:
          kpiTotals.buyCount > 0
            ? `${kpiTotals.buyCount} sarf alım işlemi`
            : 'Sarf alım kaydı yok',
        saleFooter:
          kpiTotals.saleCount > 0
            ? `${kpiTotals.saleCount} sarf satış işlemi`
            : 'Henüz sarf satışı yok',
        netFooter: `Sarf satış geliri − alım toplamı${shippingHint}`,
      };
    }
    if (categoryFilter === 'demirbas') {
      return {
        buyLabel: 'Demirbaş Alışı',
        saleLabel: 'Demirbaş Satışı',
        netLabel: 'Demirbaş Alış / Satış Farkı',
        itemUnit: 'demirbaş',
        buyFooter:
          kpiTotals.buyCount > 0
            ? `${formatQty(kpiTotals.buyQty)} adet demirbaş alımı`
            : 'Demirbaş alım kaydı yok',
        saleFooter:
          kpiTotals.saleCount > 0
            ? `${kpiTotals.saleCount} demirbaş satış işlemi`
            : 'Demirbaş satış kaydı bulunmuyor',
        netFooter: `Demirbaş satış geliri − alım toplamı${shippingHint}`,
      };
    }
    return {
      buyLabel: 'Toplam Ürün Alışı',
      saleLabel: 'Toplam Ürün Satışı',
      netLabel: 'Alış / Satış Farkı',
      itemUnit: 'ürün',
      buyFooter: `Canlı ${formatTRY(kpiTotals.livestockBuy)} · Sarf ${formatTRY(kpiTotals.sarfBuy)}${
        kpiTotals.equipmentBuy > 0 ? ` · Demirbaş ${formatTRY(kpiTotals.equipmentBuy)}` : ''
      }`,
      saleFooter: `Canlı ${formatTRY(kpiTotals.livestockSale)}${
        kpiTotals.sarfSale > 0 ? ` · Sarf ${formatTRY(kpiTotals.sarfSale)}` : ''
      }`,
      netFooter: `Satış geliri − ürün alım toplamı${shippingHint}`,
    };
  }, [categoryFilter, kpiTotals]);

  const categoryCounts = useMemo(() => {
    if (viewMode === 'products') {
      return {
        all: productSummaries.length,
        canli: productSummaries.filter((p) => p.category === 'canli').length,
        sarf: productSummaries.filter((p) => p.category === 'sarf').length,
        demirbas: productSummaries.filter((p) => p.category === 'demirbas').length,
      };
    }
    return {
      all: tradeTransactions.length,
      canli: tradeTransactions.filter((t) => getTxCategory(t) === 'canli').length,
      sarf: tradeTransactions.filter((t) => getTxCategory(t) === 'sarf').length,
      demirbas: tradeTransactions.filter((t) => getTxCategory(t) === 'demirbas').length,
    };
  }, [viewMode, productSummaries, tradeTransactions]);

  const normalizedQuery = searchQuery.trim().toLocaleLowerCase('tr-TR');

  const filteredProducts = useMemo(() => {
    const list = productSummaries.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (normalizedQuery) {
        const matchesMeta =
          p.name.toLocaleLowerCase('tr-TR').includes(normalizedQuery) ||
          p.subLabel.toLocaleLowerCase('tr-TR').includes(normalizedQuery) ||
          CATEGORY_LABELS[p.category].toLocaleLowerCase('tr-TR').includes(normalizedQuery);
        const matchesTx = p.transactions.some((tx) => {
          const shipLabel = tx.shippingMethod ? SHIPPING_METHOD_LABELS[tx.shippingMethod] : '';
          return (
            tx.itemLabel.toLocaleLowerCase('tr-TR').includes(normalizedQuery) ||
            (tx.counterparty || '').toLocaleLowerCase('tr-TR').includes(normalizedQuery) ||
            (tx.notes || '').toLocaleLowerCase('tr-TR').includes(normalizedQuery) ||
            shipLabel.toLocaleLowerCase('tr-TR').includes(normalizedQuery)
          );
        });
        if (!matchesMeta && !matchesTx) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (productSort === 'top_sales') return b.saleTotal - a.saleTotal || b.buyTotal - a.buyTotal;
      if (productSort === 'top_buys') return b.buyTotal - a.buyTotal || b.saleTotal - a.saleTotal;
      if (productSort === 'top_net') return b.netResult - a.netResult;
      if (productSort === 'name') return a.name.localeCompare(b.name, 'tr');
      return (
        b.lastTxDate.localeCompare(a.lastTxDate) ||
        b.saleTotal + b.buyTotal - (a.saleTotal + a.buyTotal)
      );
    });
  }, [productSummaries, categoryFilter, normalizedQuery, productSort]);

  const filteredTransactions = useMemo(() => {
    return tradeTransactions.filter((tx) => {
      if (categoryFilter !== 'all' && getTxCategory(tx) !== categoryFilter) return false;
      if (directionFilter === 'buy' && tx.direction !== 'expense') return false;
      if (directionFilter === 'sale' && tx.direction !== 'income') return false;
      if (normalizedQuery) {
        const shipLabel = tx.shippingMethod ? SHIPPING_METHOD_LABELS[tx.shippingMethod] : '';
        const hay = `${tx.itemLabel} ${tx.genus} ${tx.counterparty} ${tx.notes} ${shipLabel} ${CATEGORY_LABELS[getTxCategory(tx)]}`.toLocaleLowerCase('tr-TR');
        if (!hay.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [tradeTransactions, categoryFilter, directionFilter, normalizedQuery]);

  const filteredHistoryTotals = useMemo(() => {
    let buys = 0;
    let sales = 0;
    for (const tx of filteredTransactions) {
      if (tx.direction === 'expense') buys += tx.totalAmount;
      else sales += tx.totalAmount;
    }
    return { buys, sales };
  }, [filteredTransactions]);

  const allProductsExpanded =
    filteredProducts.length > 0 && filteredProducts.every((p) => expandedIds[p.id]);

  const toggleProductExpanded = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleToggleAllExpanded = () => {
    if (allProductsExpanded) {
      setExpandedIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const p of filteredProducts) {
        next[p.id] = true;
      }
      setExpandedIds(next);
    }
  };

  const resetFilters = () => {
    setCategoryFilter('all');
    setDirectionFilter('all');
    setSearchQuery('');
  };

  const handleExportProductsCsv = () => {
    downloadCsv(
      'karideshane-urun-bazli-alis-satis.csv',
      [
        'Ürün',
        'Kategori',
        'Alt Grup',
        'Mevcut Stok',
        'Birim',
        'Alış İşlem',
        'Alınan Miktar',
        'Ort. Alış Birim (TL)',
        'Toplam Alış (TL)',
        'Satış İşlem',
        'Satılan Miktar',
        'Ort. Satış Birim (TL)',
        'Toplam Satış (TL)',
        'Ort. Birim Maliyet',
        'Alınan Kargo (TL)',
        'Kargo Maliyeti (TL)',
        'Net Fark (TL)',
        'Son İşlem Tarihi',
      ],
      filteredProducts.map((p) => [
        p.name,
        CATEGORY_LABELS[p.category],
        p.subLabel,
        p.currentStock ?? '',
        p.unit,
        p.buyCount,
        p.buyQty,
        p.avgBuyPrice,
        p.buyTotal,
        p.saleCount,
        p.saleQty,
        p.avgSellPrice,
        p.saleTotal,
        formatUnitCost(p.unitCostMetrics),
        p.shippingCollectedTotal,
        p.shippingTotal,
        p.netResult,
        p.lastTxDate,
      ])
    );
  };

  const handleExportHistoryCsv = () => {
    downloadCsv(
      'karideshane-tum-alis-satislar.csv',
      [
        'Tarih',
        'İşlem',
        'Kategori',
        'Ürün',
        'Miktar',
        'Birim Fiyat (TL)',
        'Toplam (TL)',
        'Gönderim',
        'Alınan Kargo (TL)',
        'Kargo Maliyeti (TL)',
        'Karşı Taraf',
        'Not',
      ],
      filteredTransactions.map((tx) => [
        tx.date,
        tx.direction === 'income' ? 'Satış' : 'Alış',
        CATEGORY_LABELS[getTxCategory(tx)],
        tx.itemLabel,
        tx.quantity,
        getTxUnitPrice(tx),
        tx.totalAmount,
        tx.shippingMethod ? SHIPPING_METHOD_LABELS[tx.shippingMethod] : '',
        getTransactionShippingCollected(tx),
        getTransactionShippingTotal(tx),
        tx.counterparty,
        tx.notes,
      ])
    );
  };

  const hasAnyData = productSummaries.length > 0 || tradeTransactions.length > 0;

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Row 1: 3 Collapsible Summary KPI Cards (synced with active category filter) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <CollapsibleKpiCard
          label={kpiCopy.buyLabel}
          value={formatTRY(kpiTotals.buyTotal)}
          meta={
            <span className="font-mono tabular-nums text-slate-500">
              {kpiTotals.buyCount} işlem
            </span>
          }
          footer={kpiCopy.buyFooter}
        />

        <CollapsibleKpiCard
          label={kpiCopy.saleLabel}
          value={formatTRY(kpiTotals.saleTotal)}
          valueClassName={kpiTotals.saleTotal > 0 ? 'text-teal-700' : 'text-slate-900'}
          meta={
            <span className="font-mono tabular-nums text-teal-700">
              {kpiTotals.saleCount} işlem
            </span>
          }
          footer={kpiCopy.saleFooter}
        />

        <CollapsibleKpiCard
          label={kpiCopy.netLabel}
          value={`${kpiTotals.netDiff >= 0 ? '+' : '−'}${formatTRY(Math.abs(kpiTotals.netDiff))}`}
          valueClassName={kpiTotals.netDiff >= 0 ? 'text-emerald-700' : 'text-slate-900'}
          meta={
            <span className="font-mono tabular-nums text-slate-500">
              {kpiTotals.scopedProductCount} {kpiCopy.itemUnit}
            </span>
          }
          footer={kpiCopy.netFooter}
        />
      </div>

      {!hasAnyData ? (
        <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-10 text-center space-y-3">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Henüz alış veya satış kaydı bulunmuyor
          </h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Genel Bakış sayfasından yaptığınız her ürün alışı ve satışı burada ürün bazlı olarak
            otomatik gruplanır ve tek dokunuşla takip edilir.
          </p>
          <div className="pt-1 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onGoToOverview}
              className="min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 active:scale-[0.98] rounded-lg transition-all"
            >
              Genel Bakış&apos;a Git
            </button>
            {onOpenExcelImport && (
              <button
                type="button"
                onClick={onOpenExcelImport}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 active:scale-[0.98] rounded-lg transition-all"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Excel ile Yükle</span>
              </button>
            )}
          </div>
        </section>
      ) : (
        <>
          {/* Row 2: Mode Switcher + Filters + Search Toolbar */}
          <section className="bg-white border border-slate-200 rounded-xl p-3.5 sm:p-4 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              {/* Primary View Mode Switcher */}
              <div className="grid grid-cols-2 sm:inline-flex bg-slate-100 p-1 rounded-xl gap-1">
                <button
                  type="button"
                  onClick={() => setViewMode('products')}
                  className={`min-h-[40px] sm:min-h-[36px] px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    viewMode === 'products'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Ürün Bazlı Takip
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('history')}
                  className={`min-h-[40px] sm:min-h-[36px] px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    viewMode === 'history'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tüm Alış &amp; Satışlar
                </button>
              </div>

              {/* Search Bar */}
              <div className="relative flex-1 md:max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Ürün, tür, müşteri veya tedarikçi ara..."
                  className="w-full min-h-[40px] sm:min-h-[36px] pl-9 pr-9 py-1.5 text-base sm:text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Aramayı temizle"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] flex items-center justify-center text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Secondary Filter Strip */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-2.5 border-t border-slate-100">
              {/* Category Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1 pb-0.5">
                {(
                  [
                    { id: 'all', label: 'Tümü', count: categoryCounts.all },
                    { id: 'canli', label: 'Canlı', count: categoryCounts.canli },
                    { id: 'sarf', label: 'Sarf', count: categoryCounts.sarf },
                    { id: 'demirbas', label: 'Demirbaş', count: categoryCounts.demirbas },
                  ] as const
                ).map((cat) => {
                  const active = categoryFilter === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoryFilter(cat.id)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-teal-50 text-teal-800 font-semibold'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      {cat.label}{' '}
                      <span className="font-mono tabular-nums text-[11px] opacity-75">
                        {cat.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Right Controls depending on mode */}
              {viewMode === 'products' ? (
                <div className="flex items-center justify-between sm:justify-end gap-2 flex-wrap">
                  <select
                    aria-label="Ürün sıralaması"
                    value={productSort}
                    onChange={(e) => setProductSort(e.target.value as ProductSort)}
                    className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                  >
                    <option value="recent">Son İşleme Göre</option>
                    <option value="top_sales">En Çok Satılan</option>
                    <option value="top_buys">En Çok Alınan</option>
                    <option value="top_net">En Yüksek Fark</option>
                    <option value="name">Ada Göre (A-Z)</option>
                  </select>

                  {filteredProducts.length > 0 && (
                    <button
                      type="button"
                      onClick={handleToggleAllExpanded}
                      className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                    >
                      {allProductsExpanded ? 'Tümünü Kapat' : 'Tümünü Aç'}
                    </button>
                  )}

                  {onOpenExcelImport && (
                    <button
                      type="button"
                      onClick={onOpenExcelImport}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>Excel</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleExportProductsCsv}
                    disabled={filteredProducts.length === 0}
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>CSV</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between sm:justify-end gap-2 flex-wrap">
                  <div className="inline-flex bg-slate-100 p-0.5 rounded-lg gap-0.5">
                    {(
                      [
                        { id: 'all', label: 'Tümü' },
                        { id: 'buy', label: 'Alışlar' },
                        { id: 'sale', label: 'Satışlar' },
                      ] as const
                    ).map((dir) => (
                      <button
                        key={dir.id}
                        type="button"
                        onClick={() => setDirectionFilter(dir.id)}
                        className={`min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          directionFilter === dir.id
                            ? 'bg-white text-slate-900 shadow-xs font-semibold'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {dir.label}
                      </button>
                    ))}
                  </div>

                  {onOpenExcelImport && (
                    <button
                      type="button"
                      onClick={onOpenExcelImport}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>Excel</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleExportHistoryCsv}
                    disabled={filteredTransactions.length === 0}
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>CSV</span>
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* MODE A: Product-by-Product Collapsible Cards */}
          {viewMode === 'products' && (
            <div className="space-y-3">
              {filteredProducts.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2.5">
                  <p className="text-sm text-slate-600">Arama veya filtreye uygun ürün bulunamadı.</p>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 rounded-lg transition-colors"
                  >
                    Filtreleri Temizle
                  </button>
                </div>
              ) : (
                filteredProducts.map((product) => (
                  <ProductTradeCard
                    key={product.id}
                    product={product}
                    expanded={Boolean(expandedIds[product.id])}
                    onToggle={() => toggleProductExpanded(product.id)}
                    directionFilter={cardDirectionFilter[product.id] ?? 'all'}
                    onDirectionFilterChange={(next) =>
                      setCardDirectionFilter((prev) => ({ ...prev, [product.id]: next }))
                    }
                  />
                ))
              )}
            </div>
          )}

          {/* MODE B: Chronological All Purchases & Sales Feed */}
          {viewMode === 'history' && (
            <CollapsibleCard
              title="Alış ve Satış Hareketleri"
              subtitle={`${filteredTransactions.length} işlem · Alış ${formatTRY(filteredHistoryTotals.buys)} · Satış ${formatTRY(filteredHistoryTotals.sales)}`}
              summary={`${filteredTransactions.length} işlem`}
              noPadding
            >
              {filteredTransactions.length === 0 ? (
                <div className="p-8 text-center space-y-2.5">
                  <p className="text-sm text-slate-600">Seçili filtreye uygun alış veya satış kaydı yok.</p>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 rounded-lg transition-colors"
                  >
                    Filtreleri Temizle
                  </button>
                </div>
              ) : (
                <>
                  {/* Mobile Touch List */}
                  <div className="md:hidden divide-y divide-slate-100">
                    {filteredTransactions.map((tx) => {
                      const isSale = tx.direction === 'income';
                      const unitPrice = getTxUnitPrice(tx);
                      return (
                        <div key={tx.id} className="px-4 py-3.5 space-y-1.5">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-xs">
                                {isSale ? (
                                  <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                    Satış
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                                    <ArrowDownLeft className="w-3.5 h-3.5 text-slate-500" />
                                    Alış
                                  </span>
                                )}
                                <span className="text-slate-300">·</span>
                                <span className="text-slate-500">{CATEGORY_LABELS[getTxCategory(tx)]}</span>
                                <span className="text-slate-300">·</span>
                                <span className="font-mono tabular-nums text-slate-500">
                                  {formatDateTR(tx.date)}
                                </span>
                              </div>
                              <div className="text-sm font-semibold text-slate-900 mt-0.5 break-words">
                                {tx.itemLabel}
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <div
                                className={`font-mono tabular-nums text-sm font-semibold ${
                                  isSale ? 'text-emerald-700' : 'text-slate-900'
                                }`}
                              >
                                {isSale ? '+' : '−'}
                                {formatTRY(tx.totalAmount)}
                              </div>
                              {tx.quantity > 0 && (
                                <div className="font-mono tabular-nums text-[11px] text-slate-500 mt-0.5">
                                  {formatQty(tx.quantity)} × {formatUnitPrice(unitPrice)}
                                </div>
                              )}
                            </div>
                          </div>

                          {(tx.shippingMethod || tx.counterparty || tx.notes) && (
                            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              {tx.shippingMethod && (
                                <span className="text-teal-700 font-medium">
                                  {SHIPPING_METHOD_LABELS[tx.shippingMethod]}
                                  {formatShippingAmountsTag(tx)}
                                </span>
                              )}
                              {tx.shippingMethod && (tx.counterparty || tx.notes) && (
                                <span className="text-slate-300">·</span>
                              )}
                              {tx.counterparty && <span className="text-slate-600">{tx.counterparty}</span>}
                              {tx.counterparty && tx.notes && <span className="text-slate-300">·</span>}
                              {tx.notes && <span className="truncate">{tx.notes}</span>}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Clean Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-500 bg-slate-50/60">
                          <th className="py-2.5 pl-5 pr-3">Tarih</th>
                          <th className="py-2.5 px-3">İşlem</th>
                          <th className="py-2.5 px-3">Ürün &amp; Kategori</th>
                          <th className="py-2.5 px-3">Gönderim · Karşı Taraf</th>
                          <th className="py-2.5 px-3 text-right">Miktar × Birim</th>
                          <th className="py-2.5 pl-3 pr-5 text-right">Toplam</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {filteredTransactions.map((tx) => {
                          const isSale = tx.direction === 'income';
                          const unitPrice = getTxUnitPrice(tx);
                          return (
                            <tr key={tx.id} className="hover:bg-slate-50/60 transition-colors">
                              <td className="py-3 pl-5 pr-3 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                                {formatDateTR(tx.date)}
                              </td>
                              <td className="py-3 px-3 whitespace-nowrap">
                                {isSale ? (
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                    Satış
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700">
                                    <ArrowDownLeft className="w-3.5 h-3.5 text-slate-500" />
                                    Alış
                                  </span>
                                )}
                              </td>
                              <td className="py-3 px-3">
                                <div className="font-medium text-slate-900">{tx.itemLabel}</div>
                                <div className="text-xs text-slate-500">
                                  {CATEGORY_LABELS[getTxCategory(tx)]}
                                  {tx.genus && tx.genus !== 'Genel' ? ` · ${tx.genus}` : ''}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-xs text-slate-600 max-w-[260px]">
                                {tx.shippingMethod && (
                                  <div className="text-teal-700 font-medium truncate">
                                    {SHIPPING_METHOD_LABELS[tx.shippingMethod]}
                                    {formatShippingAmountsTag(tx)}
                                  </div>
                                )}
                                {tx.counterparty && <div className="truncate">{tx.counterparty}</div>}
                                {tx.notes && (
                                  <div className="text-slate-400 truncate">{tx.notes}</div>
                                )}
                                {!tx.shippingMethod && !tx.counterparty && !tx.notes && (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                                {tx.quantity > 0
                                  ? `${formatQty(tx.quantity)} × ${formatUnitPrice(unitPrice)}`
                                  : '—'}
                              </td>
                              <td
                                className={`py-3 pl-3 pr-5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                                  isSale ? 'text-emerald-700' : 'text-slate-900'
                                }`}
                              >
                                {isSale ? '+' : '−'}
                                {formatTRY(tx.totalAmount)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </CollapsibleCard>
          )}
        </>
      )}
    </div>
  );
}

interface ProductTradeCardProps {
  product: ProductTradeSummary;
  expanded: boolean;
  onToggle: () => void;
  directionFilter: DirectionFilter;
  onDirectionFilterChange: (next: DirectionFilter) => void;
}

function ProductTradeCard({
  product,
  expanded,
  onToggle,
  directionFilter,
  onDirectionFilterChange,
}: ProductTradeCardProps) {
  const hasBothDirections = product.buyCount > 0 && product.saleCount > 0;
  const visibleTxs = useMemo(() => {
    if (directionFilter === 'all') return product.transactions;
    return product.transactions.filter((tx) =>
      directionFilter === 'sale' ? tx.direction === 'income' : tx.direction === 'expense'
    );
  }, [product.transactions, directionFilter]);

  const netPositive = product.netResult >= 0;

  return (
    <article className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Always-visible Product Overview & Clickable Expand Header */}
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="w-full px-4 sm:px-5 py-3.5 sm:py-4 text-left hover:bg-slate-50/70 active:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-700"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900 leading-snug break-words">
              {product.name}
            </h3>
            <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span>{CATEGORY_LABELS[product.category]}</span>
              {product.subLabel && product.subLabel !== CATEGORY_LABELS[product.category] && (
                <>
                  <span className="text-slate-300">·</span>
                  <span>{product.subLabel}</span>
                </>
              )}
              {product.currentStock !== null && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="font-mono tabular-nums text-slate-600">
                    Stok: {formatQty(product.currentStock)} {product.unit}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="text-right">
              <div
                className={`font-mono tabular-nums text-sm sm:text-base font-semibold ${
                  product.saleTotal === 0 && product.buyTotal === 0
                    ? 'text-slate-400'
                    : netPositive
                      ? 'text-emerald-700'
                      : 'text-slate-800'
                }`}
              >
                {netPositive ? '+' : '−'}
                {formatTRY(Math.abs(product.netResult))}
              </div>
              <div className="text-[11px] text-slate-400">
                {product.shippingCollectedTotal > 0 || product.shippingTotal > 0
                  ? `Kargo ${
                      product.shippingCollectedTotal - product.shippingTotal >= 0 ? '+' : '−'
                    }${formatTRY(Math.abs(product.shippingCollectedTotal - product.shippingTotal))}`
                  : 'Net Fark'}
              </div>
            </div>
            <span className="min-w-[32px] min-h-[32px] flex items-center justify-center text-slate-400 rounded-lg">
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`}
              />
            </span>
          </div>
        </div>

        {/* 4-Column Scannable Alış / Satış / Ort. Birim Maliyet / Hareket Strip */}
        <div className="mt-3 pt-3 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
          {/* Alış */}
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
              <ArrowDownLeft className="w-3 h-3 text-slate-400 shrink-0" />
              <span>Alış</span>
            </div>
            <div className="font-mono tabular-nums text-sm sm:text-base font-semibold text-slate-900 mt-0.5 truncate">
              {formatTRY(product.buyTotal)}
            </div>
            <div className="font-mono tabular-nums text-[11px] text-slate-500 truncate mt-0.5">
              {product.buyQty > 0
                ? `${formatQty(product.buyQty)} ${product.unit} · ${formatUnitPrice(product.avgBuyPrice)}`
                : 'Alış kaydı yok'}
            </div>
          </div>

          {/* Satış */}
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700">
              <ArrowUpRight className="w-3 h-3 shrink-0" />
              <span>Satış</span>
            </div>
            <div
              className={`font-mono tabular-nums text-sm sm:text-base font-semibold mt-0.5 truncate ${
                product.saleTotal > 0 ? 'text-teal-700' : 'text-slate-400'
              }`}
            >
              {formatTRY(product.saleTotal)}
            </div>
            <div className="font-mono tabular-nums text-[11px] text-slate-500 truncate mt-0.5">
              {product.saleQty > 0
                ? `${formatQty(product.saleQty)} ${product.unit} · ${formatUnitPrice(product.avgSellPrice)}`
                : 'Henüz satış yok'}
            </div>
          </div>

          {/* Ort. Birim Maliyet */}
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500">Ort. Birim Maliyet</div>
            <div
              className={`font-mono tabular-nums text-sm sm:text-base font-semibold mt-0.5 truncate ${
                product.unitCostMetrics.status === 'profit'
                  ? 'text-emerald-600'
                  : product.unitCostMetrics.status === 'cost'
                    ? 'text-rose-600'
                    : 'text-slate-500'
              }`}
            >
              {formatUnitCost(product.unitCostMetrics)}
            </div>
            <div className="font-mono tabular-nums text-[11px] text-slate-500 truncate mt-0.5">
              {product.unitCostMetrics.status === 'profit'
                ? `Maliyet çıktı · / ${product.unit}`
                : product.unitCostMetrics.status === 'cost'
                  ? `Kalan / ${product.unit}`
                  : 'Stok 0 veya dengede'}
            </div>
          </div>

          {/* Hareket & Son Tarih */}
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-500">İşlem</div>
            <div className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-slate-800 mt-1 truncate">
              {product.buyCount === 0 && product.saleCount === 0
                ? 'Başlangıç kaydı'
                : `${product.buyCount} alış · ${product.saleCount} satış`}
            </div>
            <div className="font-mono tabular-nums text-[11px] text-slate-500 truncate mt-0.5">
              {product.lastTxDate ? `Son: ${formatDateTR(product.lastTxDate)}` : 'Tarih yok'}
            </div>
          </div>
        </div>
      </button>

      {/* Expandable Alış & Satış Transaction List */}
      {expanded && (
        <div className="border-t border-slate-100 bg-slate-50/60">
          <div className="px-4 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100">
            <span className="text-xs font-semibold text-slate-700">
              Alış &amp; Satış Geçmişi ({visibleTxs.length})
            </span>

            {hasBothDirections && (
              <div className="inline-flex bg-white border border-slate-200 p-0.5 rounded-lg gap-0.5">
                {(
                  [
                    { id: 'all', label: 'Tümü' },
                    { id: 'buy', label: `Alış (${product.buyCount})` },
                    { id: 'sale', label: `Satış (${product.saleCount})` },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onDirectionFilterChange(opt.id)}
                    className={`min-h-[28px] px-2 py-0.5 text-[11px] font-medium rounded-md transition-colors ${
                      directionFilter === opt.id
                        ? 'bg-teal-50 text-teal-800 font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {visibleTxs.length > 0 ? (
            <div className="divide-y divide-slate-100 bg-white">
              {visibleTxs.map((tx) => {
                const isSale = tx.direction === 'income';
                const unitPrice = getTxUnitPrice(tx);
                return (
                  <div
                    key={tx.id}
                    className="px-4 sm:px-5 py-3 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        {isSale ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                            <ArrowUpRight className="w-3.5 h-3.5" />
                            Satış
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                            <ArrowDownLeft className="w-3.5 h-3.5 text-slate-500" />
                            Alış
                          </span>
                        )}
                        <span className="font-mono tabular-nums text-slate-500">
                          {formatDateTR(tx.date)}
                        </span>
                        {tx.quantity > 0 && (
                          <>
                            <span className="text-slate-300">·</span>
                            <span className="font-mono tabular-nums text-slate-700">
                              {formatQty(tx.quantity)} {product.unit} × {formatUnitPrice(unitPrice)}
                            </span>
                          </>
                        )}
                      </div>

                      {(tx.shippingMethod || tx.counterparty || tx.notes) && (
                        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {tx.shippingMethod && (
                            <span className="text-teal-700 font-medium">
                              {SHIPPING_METHOD_LABELS[tx.shippingMethod]}
                              {formatShippingAmountsTag(tx)}
                            </span>
                          )}
                          {tx.shippingMethod && (tx.counterparty || tx.notes) && (
                            <span className="text-slate-300">·</span>
                          )}
                          {tx.counterparty && (
                            <span className="text-slate-600">{tx.counterparty}</span>
                          )}
                          {tx.counterparty && tx.notes && <span className="text-slate-300">·</span>}
                          {tx.notes && <span className="break-words">{tx.notes}</span>}
                        </div>
                      )}
                    </div>

                    <div
                      className={`font-mono tabular-nums text-sm font-semibold shrink-0 ${
                        isSale ? 'text-emerald-700' : 'text-slate-900'
                      }`}
                    >
                      {isSale ? '+' : '−'}
                      {formatTRY(tx.totalAmount)}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="px-4 sm:px-5 py-4 text-xs text-slate-500 bg-white">
              Bu ürün için doğrudan kaydedilmiş bir alış/satış hareketi yok.
            </div>
          )}

          {product.hasEstimatedBaseline && (
            <div className="px-4 sm:px-5 py-2.5 text-[11px] text-slate-500 border-t border-slate-100 bg-slate-50/80">
              Başlangıç envanter maliyeti dahil: {formatQty(product.buyQty)} {product.unit} ×{' '}
              {formatUnitPrice(product.avgBuyPrice)} = {formatTRY(product.buyTotal)}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
