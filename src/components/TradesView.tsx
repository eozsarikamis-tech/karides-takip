import { useMemo, useState } from 'react';
import {
  type Colony,
  formatUnitShort,
  type InventoryItem,
  SHIPPING_METHOD_LABELS,
  type Transaction,
} from '../types';
import { deleteTransactionWithRollback } from '../services/hatcheryService';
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
import { formatInputTitleCase } from '../utils/textFormat';
import { CollapsibleCard, CollapsibleKpiCard } from './CollapsibleCard';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react';

interface TradesViewProps {
  colonies: Colony[];
  inventory: InventoryItem[];
  transactions: Transaction[];
  onGoToOverview: () => void;
  onOpenExcelImport?: () => void;
}

type ViewMode = 'products' | 'history' | 'bought_from' | 'sold_to';
type CategoryFilter = 'all' | ProductTradeCategory;
type DirectionFilter = 'all' | 'buy' | 'sale';
type ProductSort = 'recent' | 'top_sales' | 'top_buys' | 'top_net' | 'name';
type PartySort = 'top_amount' | 'recent' | 'count' | 'name';

interface PartyTradeSummary {
  id: string;
  label: string;
  isUnspecified: boolean;
  totalAmount: number;
  txCount: number;
  uniqueItemCount: number;
  lastDate: string;
  canliTotal: number;
  sarfTotal: number;
  demirbasTotal: number;
  transactions: Transaction[];
}

const UNSPECIFIED_PARTY_KEY = '__unspecified__';
const UNSPECIFIED_PARTY_LABEL = 'Belirtilmemiş';

function getBoughtFrom(tx: Transaction): string {
  return (tx.purchaseSource || tx.counterparty || '').trim();
}

function getSoldTo(tx: Transaction): string {
  return (tx.counterparty || '').trim();
}

function buildPartySummaries(
  txs: Transaction[],
  getParty: (tx: Transaction) => string,
  sort: PartySort
): PartyTradeSummary[] {
  const groups = new Map<
    string,
    {
      summary: PartyTradeSummary;
      itemNames: Set<string>;
    }
  >();

  for (const tx of txs) {
    const rawParty = getParty(tx);
    const isUnspecified = !rawParty;
    const key = isUnspecified
      ? UNSPECIFIED_PARTY_KEY
      : rawParty.toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ');

    let entry = groups.get(key);
    if (!entry) {
      entry = {
        summary: {
          id: key,
          label: isUnspecified ? UNSPECIFIED_PARTY_LABEL : rawParty,
          isUnspecified,
          totalAmount: 0,
          txCount: 0,
          uniqueItemCount: 0,
          lastDate: tx.date,
          canliTotal: 0,
          sarfTotal: 0,
          demirbasTotal: 0,
          transactions: [],
        },
        itemNames: new Set<string>(),
      };
      groups.set(key, entry);
    }

    const cat = getTxCategory(tx);
    entry.summary.totalAmount += tx.totalAmount;
    entry.summary.txCount += 1;
    if (tx.date > entry.summary.lastDate) entry.summary.lastDate = tx.date;
    if (cat === 'canli') entry.summary.canliTotal += tx.totalAmount;
    else if (cat === 'sarf') entry.summary.sarfTotal += tx.totalAmount;
    else entry.summary.demirbasTotal += tx.totalAmount;
    entry.itemNames.add(tx.itemLabel.trim().toLocaleLowerCase('tr-TR'));
    entry.summary.transactions.push(tx);
  }

  const result: PartyTradeSummary[] = [];
  for (const entry of groups.values()) {
    entry.summary.uniqueItemCount = entry.itemNames.size;
    result.push(entry.summary);
  }

  return result.sort((a, b) => {
    if (a.isUnspecified !== b.isUnspecified) return a.isUnspecified ? 1 : -1;
    if (sort === 'recent') {
      return b.lastDate.localeCompare(a.lastDate) || b.totalAmount - a.totalAmount;
    }
    if (sort === 'count') {
      return b.txCount - a.txCount || b.totalAmount - a.totalAmount;
    }
    if (sort === 'name') {
      return a.label.localeCompare(b.label, 'tr');
    }
    return b.totalAmount - a.totalAmount || b.txCount - a.txCount;
  });
}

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
  const [partySort, setPartySort] = useState<PartySort>('top_amount');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [expandedBoughtIds, setExpandedBoughtIds] = useState<Record<string, boolean>>({});
  const [expandedSoldIds, setExpandedSoldIds] = useState<Record<string, boolean>>({});
  const [cardDirectionFilter, setCardDirectionFilter] = useState<Record<string, DirectionFilter>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleDeleteTransaction = async (tx: Transaction) => {
    setDeletingId(tx.id);
    try {
      await deleteTransactionWithRollback(tx, colonies, inventory, transactions);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  };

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

  const purchaseTransactions = useMemo(
    () => tradeTransactions.filter((t) => t.direction === 'expense'),
    [tradeTransactions]
  );

  const saleTransactions = useMemo(
    () => tradeTransactions.filter((t) => t.direction === 'income'),
    [tradeTransactions]
  );

  const categoryCounts = useMemo(() => {
    if (viewMode === 'products') {
      return {
        all: productSummaries.length,
        canli: productSummaries.filter((p) => p.category === 'canli').length,
        sarf: productSummaries.filter((p) => p.category === 'sarf').length,
        demirbas: productSummaries.filter((p) => p.category === 'demirbas').length,
      };
    }
    if (viewMode === 'bought_from') {
      return {
        all: purchaseTransactions.length,
        canli: purchaseTransactions.filter((t) => getTxCategory(t) === 'canli').length,
        sarf: purchaseTransactions.filter((t) => getTxCategory(t) === 'sarf').length,
        demirbas: purchaseTransactions.filter((t) => getTxCategory(t) === 'demirbas').length,
      };
    }
    if (viewMode === 'sold_to') {
      return {
        all: saleTransactions.length,
        canli: saleTransactions.filter((t) => getTxCategory(t) === 'canli').length,
        sarf: saleTransactions.filter((t) => getTxCategory(t) === 'sarf').length,
        demirbas: saleTransactions.filter((t) => getTxCategory(t) === 'demirbas').length,
      };
    }
    return {
      all: tradeTransactions.length,
      canli: tradeTransactions.filter((t) => getTxCategory(t) === 'canli').length,
      sarf: tradeTransactions.filter((t) => getTxCategory(t) === 'sarf').length,
      demirbas: tradeTransactions.filter((t) => getTxCategory(t) === 'demirbas').length,
    };
  }, [viewMode, productSummaries, tradeTransactions, purchaseTransactions, saleTransactions]);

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
            (tx.purchaseSource || '').toLocaleLowerCase('tr-TR').includes(normalizedQuery) ||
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
        const hay = `${tx.itemLabel} ${tx.genus} ${tx.purchaseSource ?? ''} ${tx.counterparty} ${tx.notes} ${shipLabel} ${CATEGORY_LABELS[getTxCategory(tx)]}`.toLocaleLowerCase('tr-TR');
        if (!hay.includes(normalizedQuery)) return false;
      }
      return true;
    });
  }, [tradeTransactions, categoryFilter, directionFilter, normalizedQuery]);

  const filteredBoughtFrom = useMemo(() => {
    const scopedBuys = purchaseTransactions.filter((tx) => {
      if (categoryFilter !== 'all' && getTxCategory(tx) !== categoryFilter) return false;
      if (normalizedQuery) {
        const partyLabel = getBoughtFrom(tx) || UNSPECIFIED_PARTY_LABEL;
        const hay = `${partyLabel} ${tx.itemLabel} ${tx.genus} ${tx.notes} ${CATEGORY_LABELS[getTxCategory(tx)]}`.toLocaleLowerCase('tr-TR');
        if (!hay.includes(normalizedQuery)) return false;
      }
      return true;
    });
    return buildPartySummaries(scopedBuys, getBoughtFrom, partySort);
  }, [purchaseTransactions, categoryFilter, normalizedQuery, partySort]);

  const filteredSoldTo = useMemo(() => {
    const scopedSales = saleTransactions.filter((tx) => {
      if (categoryFilter !== 'all' && getTxCategory(tx) !== categoryFilter) return false;
      if (normalizedQuery) {
        const partyLabel = getSoldTo(tx) || UNSPECIFIED_PARTY_LABEL;
        const shipLabel = tx.shippingMethod ? SHIPPING_METHOD_LABELS[tx.shippingMethod] : '';
        const hay = `${partyLabel} ${tx.itemLabel} ${tx.genus} ${tx.notes} ${shipLabel} ${CATEGORY_LABELS[getTxCategory(tx)]}`.toLocaleLowerCase('tr-TR');
        if (!hay.includes(normalizedQuery)) return false;
      }
      return true;
    });
    return buildPartySummaries(scopedSales, getSoldTo, partySort);
  }, [saleTransactions, categoryFilter, normalizedQuery, partySort]);

  const filteredBoughtFromTotal = useMemo(
    () => filteredBoughtFrom.reduce((sum, s) => sum + s.totalAmount, 0),
    [filteredBoughtFrom]
  );

  const filteredSoldToTotal = useMemo(
    () => filteredSoldTo.reduce((sum, s) => sum + s.totalAmount, 0),
    [filteredSoldTo]
  );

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

  const allBoughtExpanded =
    filteredBoughtFrom.length > 0 && filteredBoughtFrom.every((s) => expandedBoughtIds[s.id]);

  const allSoldExpanded =
    filteredSoldTo.length > 0 && filteredSoldTo.every((s) => expandedSoldIds[s.id]);

  const toggleProductExpanded = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleBoughtExpanded = (id: string) => {
    setExpandedBoughtIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleSoldExpanded = (id: string) => {
    setExpandedSoldIds((prev) => ({ ...prev, [id]: !prev[id] }));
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

  const handleToggleAllBoughtExpanded = () => {
    if (allBoughtExpanded) {
      setExpandedBoughtIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const s of filteredBoughtFrom) {
        next[s.id] = true;
      }
      setExpandedBoughtIds(next);
    }
  };

  const handleToggleAllSoldExpanded = () => {
    if (allSoldExpanded) {
      setExpandedSoldIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const s of filteredSoldTo) {
        next[s.id] = true;
      }
      setExpandedSoldIds(next);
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
        'Kimden Alındı',
        'Kime Satıldı',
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
        tx.direction === 'expense' ? getBoughtFrom(tx) : '',
        tx.direction === 'income' ? getSoldTo(tx) : '',
        tx.notes,
      ])
    );
  };

  const handleExportBoughtFromCsv = () => {
    downloadCsv(
      'karideshane-kimden-alindi.csv',
      [
        'Kimden Alındı',
        'Alım İşlemi',
        'Farklı Ürün',
        'Canlı Alımı (TL)',
        'Sarf Alımı (TL)',
        'Demirbaş Alımı (TL)',
        'Toplam Alım (TL)',
        'Son Alım Tarihi',
      ],
      filteredBoughtFrom.map((s) => [
        s.label,
        s.txCount,
        s.uniqueItemCount,
        s.canliTotal,
        s.sarfTotal,
        s.demirbasTotal,
        s.totalAmount,
        s.lastDate,
      ])
    );
  };

  const handleExportSoldToCsv = () => {
    downloadCsv(
      'karideshane-kime-satildi.csv',
      [
        'Kime Satıldı',
        'Satış İşlemi',
        'Farklı Ürün',
        'Canlı Satışı (TL)',
        'Sarf Satışı (TL)',
        'Toplam Satış (TL)',
        'Son Satış Tarihi',
      ],
      filteredSoldTo.map((s) => [
        s.label,
        s.txCount,
        s.uniqueItemCount,
        s.canliTotal,
        s.sarfTotal,
        s.totalAmount,
        s.lastDate,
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
                  className={`min-h-[40px] sm:min-h-[36px] px-2.5 sm:px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    viewMode === 'products'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Ürün Bazlı
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('history')}
                  className={`min-h-[40px] sm:min-h-[36px] px-2.5 sm:px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    viewMode === 'history'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tüm Hareketler
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('bought_from')}
                  className={`min-h-[40px] sm:min-h-[36px] px-2.5 sm:px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    viewMode === 'bought_from'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Kimden Alındı
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('sold_to')}
                  className={`min-h-[40px] sm:min-h-[36px] px-2.5 sm:px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    viewMode === 'sold_to'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Kime Satıldı
                </button>
              </div>

              {/* Search Bar */}
              <div className="relative flex-1 md:max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(formatInputTitleCase(e))}
                  placeholder="Ürün, kimden alındı veya kime satıldı ara..."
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
              ) : viewMode === 'bought_from' || viewMode === 'sold_to' ? (
                <div className="flex items-center justify-between sm:justify-end gap-2 flex-wrap">
                  <select
                    aria-label={viewMode === 'bought_from' ? 'Kimden alındı sıralaması' : 'Kime satıldı sıralaması'}
                    value={partySort}
                    onChange={(e) => setPartySort(e.target.value as PartySort)}
                    className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                  >
                    <option value="top_amount">
                      {viewMode === 'bought_from' ? 'En Çok Alım' : 'En Çok Satış'}
                    </option>
                    <option value="recent">Son İşleme Göre</option>
                    <option value="count">İşlem Sayısına Göre</option>
                    <option value="name">Ada Göre (A-Z)</option>
                  </select>

                  {(viewMode === 'bought_from'
                    ? filteredBoughtFrom.length
                    : filteredSoldTo.length) > 0 && (
                    <button
                      type="button"
                      onClick={
                        viewMode === 'bought_from'
                          ? handleToggleAllBoughtExpanded
                          : handleToggleAllSoldExpanded
                      }
                      className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                    >
                      {(viewMode === 'bought_from' ? allBoughtExpanded : allSoldExpanded)
                        ? 'Tümünü Kapat'
                        : 'Tümünü Aç'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={
                      viewMode === 'bought_from'
                        ? handleExportBoughtFromCsv
                        : handleExportSoldToCsv
                    }
                    disabled={
                      (viewMode === 'bought_from'
                        ? filteredBoughtFrom.length
                        : filteredSoldTo.length) === 0
                    }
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
                    confirmDeleteId={confirmDeleteId}
                    deletingId={deletingId}
                    onRequestDelete={setConfirmDeleteId}
                    onCancelDelete={() => setConfirmDeleteId(null)}
                    onConfirmDelete={handleDeleteTransaction}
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
                  <div className="sm:hidden divide-y divide-slate-100">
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

                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                              {(() => {
                                const partyLabel = isSale ? getSoldTo(tx) : getBoughtFrom(tx);
                                if (!tx.shippingMethod && !partyLabel && !tx.notes) return null;
                                return (
                                  <>
                                    {tx.shippingMethod && (
                                      <span className="text-teal-700 font-medium">
                                        {SHIPPING_METHOD_LABELS[tx.shippingMethod]}
                                        {formatShippingAmountsTag(tx)}
                                      </span>
                                    )}
                                    {tx.shippingMethod && (partyLabel || tx.notes) && (
                                      <span className="text-slate-300">·</span>
                                    )}
                                    {partyLabel && (
                                      <span className="inline-flex items-center gap-1 text-teal-700 font-medium">
                                        <User className="w-3 h-3 shrink-0" />
                                        {isSale ? `Kime: ${partyLabel}` : `Kimden: ${partyLabel}`}
                                      </span>
                                    )}
                                    {partyLabel && tx.notes && (
                                      <span className="text-slate-300">·</span>
                                    )}
                                    {tx.notes && <span className="truncate">{tx.notes}</span>}
                                  </>
                                );
                              })()}
                            </div>
                            <InlineTxDeleteControl
                              tx={tx}
                              isConfirming={confirmDeleteId === tx.id}
                              isDeleting={deletingId === tx.id}
                              onRequestDelete={setConfirmDeleteId}
                              onCancelDelete={() => setConfirmDeleteId(null)}
                              onConfirmDelete={handleDeleteTransaction}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Clean Table */}
                  <div className="hidden sm:block overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-500 bg-slate-50/60">
                          <th className="py-2.5 pl-5 pr-3">Tarih</th>
                          <th className="py-2.5 px-3">İşlem</th>
                          <th className="py-2.5 px-3">Ürün &amp; Kategori</th>
                          <th className="py-2.5 px-3">Gönderim · Kimden / Kime</th>
                          <th className="py-2.5 px-3 text-right">Miktar × Birim</th>
                          <th className="py-2.5 px-3 text-right">Toplam</th>
                          <th className="py-2.5 pl-2 pr-5 text-right">İşlem</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {filteredTransactions.map((tx) => {
                          const isSale = tx.direction === 'income';
                          const unitPrice = getTxUnitPrice(tx);
                          const partyLabel = isSale ? getSoldTo(tx) : getBoughtFrom(tx);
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
                                {partyLabel && (
                                  <div className="inline-flex items-center gap-1 text-teal-700 font-medium max-w-full">
                                    <User className="w-3 h-3 shrink-0" />
                                    <span className="truncate">
                                      {isSale ? `Kime: ${partyLabel}` : `Kimden: ${partyLabel}`}
                                    </span>
                                  </div>
                                )}
                                {tx.notes && (
                                  <div className="text-slate-400 truncate">{tx.notes}</div>
                                )}
                                {!tx.shippingMethod && !partyLabel && !tx.notes && (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                              <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                                {tx.quantity > 0
                                  ? `${formatQty(tx.quantity)} × ${formatUnitPrice(unitPrice)}`
                                  : '—'}
                              </td>
                              <td
                                className={`py-3 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                                  isSale ? 'text-emerald-700' : 'text-slate-900'
                                }`}
                              >
                                {isSale ? '+' : '−'}
                                {formatTRY(tx.totalAmount)}
                              </td>
                              <td className="py-3 pl-2 pr-5 text-right whitespace-nowrap">
                                <InlineTxDeleteControl
                                  tx={tx}
                                  isConfirming={confirmDeleteId === tx.id}
                                  isDeleting={deletingId === tx.id}
                                  onRequestDelete={setConfirmDeleteId}
                                  onCancelDelete={() => setConfirmDeleteId(null)}
                                  onConfirmDelete={handleDeleteTransaction}
                                />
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

          {/* MODE C: Grouped by Who We Bought From ("Kimden Alındı") */}
          {viewMode === 'bought_from' && (
            <div className="space-y-3">
              {filteredBoughtFrom.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2.5">
                  <p className="text-sm text-slate-600">
                    {purchaseTransactions.length === 0
                      ? 'Henüz kayıtlı ürün alım işlemi bulunmuyor.'
                      : 'Arama veya filtreye uygun satıcı/tedarikçi bulunamadı.'}
                  </p>
                  {(categoryFilter !== 'all' || searchQuery) && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 rounded-lg transition-colors"
                    >
                      Filtreleri Temizle
                    </button>
                  )}
                </div>
              ) : (
                filteredBoughtFrom.map((party) => (
                  <PartyTradeCard
                    key={party.id}
                    variant="buy"
                    party={party}
                    totalScopeAmount={filteredBoughtFromTotal}
                    expanded={Boolean(expandedBoughtIds[party.id])}
                    onToggle={() => toggleBoughtExpanded(party.id)}
                    confirmDeleteId={confirmDeleteId}
                    deletingId={deletingId}
                    onRequestDelete={setConfirmDeleteId}
                    onCancelDelete={() => setConfirmDeleteId(null)}
                    onConfirmDelete={handleDeleteTransaction}
                  />
                ))
              )}
            </div>
          )}

          {/* MODE D: Grouped by Who We Sold To ("Kime Satıldı") */}
          {viewMode === 'sold_to' && (
            <div className="space-y-3">
              {filteredSoldTo.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2.5">
                  <p className="text-sm text-slate-600">
                    {saleTransactions.length === 0
                      ? 'Henüz kayıtlı ürün satış işlemi bulunmuyor.'
                      : 'Arama veya filtreye uygun alıcı/müşteri bulunamadı.'}
                  </p>
                  {(categoryFilter !== 'all' || searchQuery) && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 rounded-lg transition-colors"
                    >
                      Filtreleri Temizle
                    </button>
                  )}
                </div>
              ) : (
                filteredSoldTo.map((party) => (
                  <PartyTradeCard
                    key={party.id}
                    variant="sale"
                    party={party}
                    totalScopeAmount={filteredSoldToTotal}
                    expanded={Boolean(expandedSoldIds[party.id])}
                    onToggle={() => toggleSoldExpanded(party.id)}
                    confirmDeleteId={confirmDeleteId}
                    deletingId={deletingId}
                    onRequestDelete={setConfirmDeleteId}
                    onCancelDelete={() => setConfirmDeleteId(null)}
                    onConfirmDelete={handleDeleteTransaction}
                  />
                ))
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

interface InlineTxDeleteControlProps {
  tx: Transaction;
  isConfirming: boolean;
  isDeleting: boolean;
  onRequestDelete: (txId: string) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (tx: Transaction) => void;
}

function InlineTxDeleteControl({
  tx,
  isConfirming,
  isDeleting,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: InlineTxDeleteControlProps) {
  if (isConfirming) {
    return (
      <div className="inline-flex items-center gap-1 shrink-0">
        <button
          type="button"
          disabled={isDeleting}
          onClick={() => onConfirmDelete(tx)}
          className="min-h-[30px] sm:min-h-0 px-2.5 py-1 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-60 rounded-md transition-colors"
        >
          {isDeleting ? 'Siliniyor...' : 'Sil'}
        </button>
        <button
          type="button"
          disabled={isDeleting}
          onClick={onCancelDelete}
          className="min-h-[30px] sm:min-h-0 px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-md"
        >
          İptal
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onRequestDelete(tx.id)}
      aria-label="İşlemi sil"
      title="İşlemi sil ve stoğu geri al"
      className="min-w-[32px] min-h-[32px] sm:min-w-0 sm:min-h-0 p-1.5 inline-flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50 active:bg-rose-50 rounded-md transition-colors shrink-0"
    >
      <Trash2 className="w-3.5 h-3.5" />
    </button>
  );
}

interface ProductTradeCardProps {
  product: ProductTradeSummary;
  expanded: boolean;
  onToggle: () => void;
  directionFilter: DirectionFilter;
  onDirectionFilterChange: (next: DirectionFilter) => void;
  confirmDeleteId: string | null;
  deletingId: string | null;
  onRequestDelete: (txId: string) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (tx: Transaction) => void;
}

function ProductTradeCard({
  product,
  expanded,
  onToggle,
  directionFilter,
  onDirectionFilterChange,
  confirmDeleteId,
  deletingId,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: ProductTradeCardProps) {
  const displayUnit =
    product.category === 'sarf' ? formatUnitShort(product.unit) || product.unit : product.unit;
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
                    Stok: {formatQty(product.currentStock)} {displayUnit}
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
                ? `${formatQty(product.buyQty)} ${displayUnit} · ${formatUnitPrice(product.avgBuyPrice)}`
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
                ? `${formatQty(product.saleQty)} ${displayUnit} · ${formatUnitPrice(product.avgSellPrice)}`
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
                ? `Maliyet çıktı · / ${displayUnit}`
                : product.unitCostMetrics.status === 'cost'
                  ? `Kalan / ${displayUnit}`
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

                      {(() => {
                        const partyLabel = isSale ? getSoldTo(tx) : getBoughtFrom(tx);
                        if (!tx.shippingMethod && !partyLabel && !tx.notes) return null;
                        return (
                          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            {tx.shippingMethod && (
                              <span className="text-teal-700 font-medium">
                                {SHIPPING_METHOD_LABELS[tx.shippingMethod]}
                                {formatShippingAmountsTag(tx)}
                              </span>
                            )}
                            {tx.shippingMethod && (partyLabel || tx.notes) && (
                              <span className="text-slate-300">·</span>
                            )}
                            {partyLabel && (
                              <span className="inline-flex items-center gap-1 text-teal-700 font-medium">
                                <User className="w-3 h-3 shrink-0" />
                                {isSale ? `Kime: ${partyLabel}` : `Kimden: ${partyLabel}`}
                              </span>
                            )}
                            {partyLabel && tx.notes && <span className="text-slate-300">·</span>}
                            {tx.notes && <span className="break-words">{tx.notes}</span>}
                          </div>
                        );
                      })()}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div
                        className={`font-mono tabular-nums text-sm font-semibold ${
                          isSale ? 'text-emerald-700' : 'text-slate-900'
                        }`}
                      >
                        {isSale ? '+' : '−'}
                        {formatTRY(tx.totalAmount)}
                      </div>
                      <InlineTxDeleteControl
                        tx={tx}
                        isConfirming={confirmDeleteId === tx.id}
                        isDeleting={deletingId === tx.id}
                        onRequestDelete={onRequestDelete}
                        onCancelDelete={onCancelDelete}
                        onConfirmDelete={onConfirmDelete}
                      />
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
              Başlangıç envanter maliyeti dahil: {formatQty(product.buyQty)} {displayUnit} ×{' '}
              {formatUnitPrice(product.avgBuyPrice)} = {formatTRY(product.buyTotal)}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

interface PartyTradeCardProps {
  variant: 'buy' | 'sale';
  party: PartyTradeSummary;
  totalScopeAmount: number;
  expanded: boolean;
  onToggle: () => void;
  confirmDeleteId: string | null;
  deletingId: string | null;
  onRequestDelete: (txId: string) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (tx: Transaction) => void;
}

function PartyTradeCard({
  variant,
  party,
  totalScopeAmount,
  expanded,
  onToggle,
  confirmDeleteId,
  deletingId,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: PartyTradeCardProps) {
  const isSale = variant === 'sale';
  const sharePct =
    totalScopeAmount > 0 ? Math.round((party.totalAmount / totalScopeAmount) * 100) : 0;

  return (
    <article className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className="w-full px-4 sm:px-5 py-3.5 sm:py-4 text-left hover:bg-slate-50/70 active:bg-slate-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-700"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <User
                className={`w-4 h-4 shrink-0 ${
                  party.isUnspecified ? 'text-slate-400' : 'text-teal-700'
                }`}
              />
              <h3
                className={`font-display text-sm sm:text-base font-semibold leading-snug break-words ${
                  party.isUnspecified ? 'text-slate-600' : 'text-slate-900'
                }`}
              >
                {party.label}
              </h3>
            </div>
            <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="font-mono tabular-nums">
                {party.txCount} {isSale ? 'satış' : 'alım'}
              </span>
              <span className="text-slate-300">·</span>
              <span className="font-mono tabular-nums">{party.uniqueItemCount} farklı ürün</span>
              {party.lastDate && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="font-mono tabular-nums">
                    Son: {formatDateTR(party.lastDate)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="text-right">
              <div
                className={`font-mono tabular-nums text-sm sm:text-base font-semibold ${
                  isSale ? 'text-teal-700' : 'text-slate-900'
                }`}
              >
                {formatTRY(party.totalAmount)}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-slate-500">
                {isSale ? `Toplam satışın %${sharePct}'i` : `Toplam alımın %${sharePct}'i`}
              </div>
            </div>
            <span className="min-w-[32px] min-h-[32px] flex items-center justify-center text-slate-400 rounded-lg">
              <ChevronDown
                className={`w-4 h-4 transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`}
              />
            </span>
          </div>
        </div>

        {(party.canliTotal > 0 || party.sarfTotal > 0 || party.demirbasTotal > 0) && (
          <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
            {party.canliTotal > 0 && (
              <span className="font-mono tabular-nums">
                Canlı: <strong className="text-slate-900">{formatTRY(party.canliTotal)}</strong>
              </span>
            )}
            {party.sarfTotal > 0 && (
              <span className="font-mono tabular-nums">
                Sarf: <strong className="text-slate-900">{formatTRY(party.sarfTotal)}</strong>
              </span>
            )}
            {party.demirbasTotal > 0 && (
              <span className="font-mono tabular-nums">
                Demirbaş:{' '}
                <strong className="text-slate-900">{formatTRY(party.demirbasTotal)}</strong>
              </span>
            )}
          </div>
        )}
      </button>

      {expanded && (
        <div className="border-t border-slate-100 bg-slate-50/60">
          <div className="px-4 sm:px-5 py-2.5 border-b border-slate-100 text-xs font-semibold text-slate-700">
            {isSale ? 'Satış Geçmişi' : 'Alım Geçmişi'} ({party.transactions.length})
          </div>
          <div className="divide-y divide-slate-100 bg-white">
            {party.transactions.map((tx) => {
              const unitPrice = getTxUnitPrice(tx);
              return (
                <div
                  key={tx.id}
                  className="px-4 sm:px-5 py-3 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                      <span className="font-mono tabular-nums text-slate-500">
                        {formatDateTR(tx.date)}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-600 font-medium">
                        {CATEGORY_LABELS[getTxCategory(tx)]}
                      </span>
                      {tx.quantity > 0 && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span className="font-mono tabular-nums text-slate-700">
                            {formatQty(tx.quantity)} × {formatUnitPrice(unitPrice)}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="text-sm font-medium text-slate-900 break-words">
                      {tx.itemLabel}
                    </div>
                    {(tx.shippingMethod || tx.notes) && (
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        {tx.shippingMethod && (
                          <span className="text-teal-700 font-medium">
                            {SHIPPING_METHOD_LABELS[tx.shippingMethod]}
                            {formatShippingAmountsTag(tx)}
                          </span>
                        )}
                        {tx.shippingMethod && tx.notes && (
                          <span className="text-slate-300">·</span>
                        )}
                        {tx.notes && <span className="break-words">{tx.notes}</span>}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div
                      className={`font-mono tabular-nums text-sm font-semibold ${
                        isSale ? 'text-emerald-700' : 'text-slate-900'
                      }`}
                    >
                      {isSale ? '+' : '−'}
                      {formatTRY(tx.totalAmount)}
                    </div>
                    <InlineTxDeleteControl
                      tx={tx}
                      isConfirming={confirmDeleteId === tx.id}
                      isDeleting={deletingId === tx.id}
                      onRequestDelete={onRequestDelete}
                      onCancelDelete={onCancelDelete}
                      onConfirmDelete={onConfirmDelete}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </article>
  );
}
