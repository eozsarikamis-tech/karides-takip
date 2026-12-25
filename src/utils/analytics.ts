import {
  type Colony,
  DEFAULT_SPECIES_GROUPS,
  type InventoryItem,
  type Transaction,
} from '../types';

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function formatTRY(value: number): string {
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatNumber(value: number, decimals = 0): string {
  return new Intl.NumberFormat('tr-TR', {
    maximumFractionDigits: decimals,
    minimumFractionDigits: decimals,
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatDateTR(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return '—';
  const [y, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

export function monthLabelTR(ym: string): string {
  const months = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  const [y, m] = ym.split('-');
  const idx = Number(m) - 1;
  if (idx < 0 || idx > 11) return ym;
  return `${months[idx]} ${y.slice(2)}`;
}

export function formatFirstToFirstRange(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return ym;
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return `01.${String(month).padStart(2, '0')}.${year} – 01.${String(nextMonth).padStart(2, '0')}.${nextYear}`;
}

export function getAllSpeciesGroups(colonies: Colony[]): string[] {
  const defaults = new Set<string>(DEFAULT_SPECIES_GROUPS);
  const custom = new Set<string>();
  for (const col of colonies) {
    const g = (col.genus || '').trim();
    if (g && !defaults.has(g)) {
      custom.add(g);
    }
  }
  return [...DEFAULT_SPECIES_GROUPS, ...Array.from(custom).sort((a, b) => a.localeCompare(b, 'tr'))];
}

export function getAllSarfCategories(inventory: InventoryItem[]): string[] {
  const seen = new Map<string, string>();
  for (const item of inventory) {
    if (item.itemType !== 'sarf') continue;
    const cat = (item.category || '').trim();
    if (!cat) continue;
    const key = cat.toLocaleLowerCase('tr-TR');
    if (!seen.has(key)) {
      seen.set(key, cat);
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, 'tr'));
}

export interface UnitCostMetrics {
  totalBuyAmount: number;
  totalSaleAmount: number;
  netRemainingCost: number;
  rawUnitCost: number;
  effectiveUnitCost: number;
  displayAmount: number;
  status: 'profit' | 'cost' | 'neutral';
}

export type ColonyCostMetrics = UnitCostMetrics;

export function computeNetUnitCostMetrics(
  totalBuyAmount: number,
  totalSaleAmount: number,
  currentStock: number
): UnitCostMetrics {
  const safeBuy = Number(Math.max(0, totalBuyAmount || 0).toFixed(2));
  const safeSale = Number(Math.max(0, totalSaleAmount || 0).toFixed(2));
  const netRemainingCost = Number((safeBuy - safeSale).toFixed(2));
  const safeStock = Math.max(0, currentStock || 0);

  if (safeStock <= 0) {
    return {
      totalBuyAmount: safeBuy,
      totalSaleAmount: safeSale,
      netRemainingCost,
      rawUnitCost: 0,
      effectiveUnitCost: 0,
      displayAmount: 0,
      status: 'neutral',
    };
  }

  const rawUnitCost = Number((netRemainingCost / safeStock).toFixed(2));
  const effectiveUnitCost = rawUnitCost > 0 ? rawUnitCost : 0;
  const displayAmount = Number(Math.abs(rawUnitCost).toFixed(2));
  const status: UnitCostMetrics['status'] =
    rawUnitCost < 0 ? 'profit' : rawUnitCost > 0 ? 'cost' : 'neutral';

  return {
    totalBuyAmount: safeBuy,
    totalSaleAmount: safeSale,
    netRemainingCost,
    rawUnitCost,
    effectiveUnitCost,
    displayAmount,
    status,
  };
}

export function formatUnitCost(metrics: UnitCostMetrics): string {
  const formatted = formatNumber(
    metrics.displayAmount,
    metrics.displayAmount % 1 === 0 ? 0 : 2
  );
  if (metrics.status === 'profit') {
    return `+₺${formatted}`;
  }
  return `₺${formatted}`;
}

export const formatColonyUnitCost = formatUnitCost;

export function getColonyCostMetrics(
  col: Pick<Colony, 'id' | 'name' | 'initialCount' | 'currentCount' | 'avgBuyPrice' | 'avgUnitCost'>,
  transactions: Transaction[] = []
): UnitCostMetrics {
  const normColName = normalizeMatchText(col.name);
  let txBuyTotal = 0;
  let totalSaleAmount = 0;

  for (const tx of transactions) {
    const matchesById = Boolean(tx.colonyId) && tx.colonyId === col.id;
    const matchesByName =
      !tx.colonyId && Boolean(normColName) && normalizeMatchText(tx.itemLabel) === normColName;
    if (!matchesById && !matchesByName) continue;

    if (tx.txType === 'buy_livestock') {
      txBuyTotal += Math.max(0, tx.totalAmount || 0);
    } else if (tx.txType === 'sale_livestock') {
      totalSaleAmount += Math.max(0, tx.totalAmount || 0);
    }
  }

  const colonyBuyBaseline = Number(
    (Math.max(0, col.initialCount || 0) * Math.max(0, col.avgBuyPrice || 0)).toFixed(2)
  );
  const totalBuyAmount =
    colonyBuyBaseline > 0 ? colonyBuyBaseline : Number(txBuyTotal.toFixed(2));

  return computeNetUnitCostMetrics(totalBuyAmount, totalSaleAmount, col.currentCount);
}

export function getInventoryItemCostMetrics(
  item: InventoryItem,
  transactions: Transaction[] = [],
  allInventory: InventoryItem[] = [item]
): UnitCostMetrics {
  const sarfItems = allInventory.filter((i) => i.itemType === 'sarf');
  const normItemName = normalizeMatchText(item.name);

  let txBuyTotal = 0;
  let txSaleTotal = 0;
  let txSaleQty = 0;

  for (const tx of transactions) {
    if (item.itemType === 'sarf') {
      if (tx.txType !== 'buy_consumable' && tx.txType !== 'sale_consumable') continue;
      const matched = matchSarfItem(tx.itemLabel, sarfItems);
      if (!matched || matched.id !== item.id) continue;
      if (tx.txType === 'buy_consumable') {
        txBuyTotal += Math.max(0, tx.totalAmount || 0);
      } else {
        txSaleTotal += Math.max(0, tx.totalAmount || 0);
        txSaleQty += Math.max(0, tx.quantity || 0);
      }
    } else {
      if (tx.txType !== 'buy_equipment') continue;
      if (normalizeMatchText(tx.itemLabel) !== normItemName) continue;
      txBuyTotal += Math.max(0, tx.totalAmount || 0);
    }
  }

  const totalBuyAmount =
    txBuyTotal > 0
      ? txBuyTotal
      : Number(((Math.max(0, item.quantity || 0) + txSaleQty) * Math.max(0, item.unitCost || 0)).toFixed(2));

  return computeNetUnitCostMetrics(totalBuyAmount, txSaleTotal, item.quantity);
}

export function getColonyUnitCost(
  col: Pick<Colony, 'id' | 'name' | 'initialCount' | 'currentCount' | 'avgBuyPrice' | 'avgUnitCost'>,
  transactions?: Transaction[]
): number {
  if (transactions) {
    return getColonyCostMetrics(col, transactions).effectiveUnitCost;
  }
  if (col.currentCount <= 0) return 0;
  if (typeof col.avgUnitCost === 'number' && Number.isFinite(col.avgUnitCost) && col.avgUnitCost >= 0) {
    return Number(col.avgUnitCost.toFixed(2));
  }
  if (col.initialCount > 0 && col.currentCount > col.initialCount) {
    return Number(((col.initialCount * Math.max(0, col.avgBuyPrice)) / col.currentCount).toFixed(2));
  }
  return Number(Math.max(0, col.avgBuyPrice || 0).toFixed(2));
}

export function computeInitialUnitCost(
  initialCount: number,
  currentCount: number,
  totalBuyCost: number
): number {
  const safeCost = Math.max(0, Number(totalBuyCost) || 0);
  if (currentCount <= 0) return 0;
  if (initialCount > 0) {
    if (currentCount > initialCount) {
      return Number((safeCost / currentCount).toFixed(2));
    }
    return Number((safeCost / initialCount).toFixed(2));
  }
  return Number((safeCost / currentCount).toFixed(2));
}

export function computeBirthAdjustedUnitCost(
  prevCount: number,
  prevUnitCost: number,
  nextCount: number
): { nextUnitCost: number; birthCount: number } {
  const safePrevCount = Math.max(0, prevCount);
  const safePrevCost = Math.max(0, prevUnitCost);
  const safeNextCount = Math.max(0, nextCount);

  if (safeNextCount <= 0) {
    return { nextUnitCost: 0, birthCount: 0 };
  }
  if (safeNextCount > safePrevCount) {
    const birthCount = safeNextCount - safePrevCount;
    const nextUnitCost = Number(((safePrevCount * safePrevCost) / safeNextCount).toFixed(2));
    return { nextUnitCost, birthCount };
  }
  return { nextUnitCost: Number(safePrevCost.toFixed(2)), birthCount: 0 };
}

export function getTransactionShippingTotal(tx: Transaction): number {
  if (tx.direction !== 'income') return 0;
  return Number(((tx.shippingCost ?? 0) + (tx.packagingCost ?? 0)).toFixed(2));
}

export function getTransactionShippingCollected(tx: Transaction): number {
  if (tx.direction !== 'income') return 0;
  return Number((tx.shippingFeeCollected ?? 0).toFixed(2));
}

export function formatShippingAmountsTag(tx: Transaction): string {
  const collected = getTransactionShippingCollected(tx);
  const cost = getTransactionShippingTotal(tx);
  const parts: string[] = [];
  if (collected > 0) parts.push(`Alınan +${formatTRY(collected)}`);
  if (cost > 0) parts.push(`Maliyet −${formatTRY(cost)}`);
  return parts.length > 0 ? ` (${parts.join(' · ')})` : '';
}

export function findStraforInventoryItem(inventory: InventoryItem[]): InventoryItem | null {
  const sarf = inventory.filter((i) => i.itemType === 'sarf');
  return (
    sarf.find((i) => {
      const n = i.name.toLocaleLowerCase('tr-TR');
      return n.includes('strafor') || n.includes('köpük') || n.includes('kopuk');
    }) ?? null
  );
}

export function findHeaterPackInventoryItem(inventory: InventoryItem[]): InventoryItem | null {
  const sarf = inventory.filter((i) => i.itemType === 'sarf');
  const exact = sarf.find((i) => {
    const n = i.name.toLocaleLowerCase('tr-TR');
    return (
      (n.includes('ısıtıcı') || n.includes('isitici') || n.includes('heat') || n.includes('ısı')) &&
      (n.includes('pet') || n.includes('ped') || n.includes('pack') || n.includes('paket'))
    );
  });
  if (exact) return exact;
  return (
    sarf.find((i) => {
      const n = i.name.toLocaleLowerCase('tr-TR');
      return n.includes('ısıtıcı') || n.includes('isitici') || n.includes('heat');
    }) ?? null
  );
}

export interface PnLSummary {
  livestockSalesRevenue: number;
  consumableSalesRevenue: number;
  shippingRevenue: number;
  totalSalesRevenue: number;
  livestockPurchaseCost: number;
  consumableCost: number;
  operatingExpense: number;
  shippingExpense: number;
  equipmentInvestment: number;
  monthlyDepreciation: number;
  operatingExpensesTotal: number;
  operatingProfit: number;
  operatingMarginPct: number;
  netCashFlow: number;
  estimatedLivestockValue: number;
  consumablesStockValue: number;
  equipmentTotalValue: number;
}

export function calculatePnL(
  transactions: Transaction[],
  colonies: Colony[],
  inventory: InventoryItem[]
): PnLSummary {
  let livestockSalesRevenue = 0;
  let consumableSalesRevenue = 0;
  let shippingRevenue = 0;
  let livestockPurchaseCost = 0;
  let consumableCost = 0;
  let operatingExpense = 0;
  let shippingExpense = 0;
  let equipmentInvestment = 0;

  for (const tx of transactions) {
    if (tx.txType === 'sale_livestock') {
      livestockSalesRevenue += tx.totalAmount;
      shippingRevenue += getTransactionShippingCollected(tx);
      shippingExpense += getTransactionShippingTotal(tx);
    } else if (tx.txType === 'sale_consumable') {
      consumableSalesRevenue += tx.totalAmount;
      shippingRevenue += getTransactionShippingCollected(tx);
      shippingExpense += getTransactionShippingTotal(tx);
    } else if (tx.txType === 'buy_livestock') livestockPurchaseCost += tx.totalAmount;
    else if (tx.txType === 'buy_consumable') consumableCost += tx.totalAmount;
    else if (tx.txType === 'operating_expense') operatingExpense += tx.totalAmount;
    else if (tx.txType === 'buy_equipment') equipmentInvestment += tx.totalAmount;
  }

  const totalSalesRevenue = livestockSalesRevenue + consumableSalesRevenue + shippingRevenue;
  const operatingExpensesTotal =
    livestockPurchaseCost + consumableCost + operatingExpense + shippingExpense;
  const operatingProfit = totalSalesRevenue - operatingExpensesTotal;
  const operatingMarginPct = totalSalesRevenue > 0 ? (operatingProfit / totalSalesRevenue) * 100 : 0;
  const netCashFlow = totalSalesRevenue - (operatingExpensesTotal + equipmentInvestment);

  const estimatedLivestockValue = colonies.reduce(
    (acc, c) => acc + c.currentCount * getColonyCostMetrics(c, transactions).effectiveUnitCost,
    0
  );

  let consumablesStockValue = 0;
  let equipmentTotalValue = 0;
  let monthlyDepreciation = 0;

  for (const item of inventory) {
    const costMetrics = getInventoryItemCostMetrics(item, transactions, inventory);
    const effectiveVal = item.quantity * costMetrics.effectiveUnitCost;
    const purchaseVal = item.quantity * item.unitCost;
    if (item.itemType === 'sarf') {
      consumablesStockValue += effectiveVal;
    } else {
      equipmentTotalValue += effectiveVal;
      if (item.condition !== 'retired' && item.lifespanMonths > 0) {
        monthlyDepreciation += purchaseVal / item.lifespanMonths;
      }
    }
  }

  return {
    livestockSalesRevenue,
    consumableSalesRevenue,
    shippingRevenue,
    totalSalesRevenue,
    livestockPurchaseCost,
    consumableCost,
    operatingExpense,
    shippingExpense,
    equipmentInvestment,
    monthlyDepreciation,
    operatingExpensesTotal,
    operatingProfit,
    operatingMarginPct,
    netCashFlow,
    estimatedLivestockValue,
    consumablesStockValue,
    equipmentTotalValue,
  };
}

export interface MonthlyProfitPeriod {
  monthKey: string;
  shortLabel: string;
  periodRange: string;
  livestockSales: number;
  consumableSales: number;
  shippingRevenue: number;
  totalRevenue: number;
  livestockBuys: number;
  consumableBuys: number;
  operatingExpenses: number;
  shippingExpenses: number;
  equipmentInvestment: number;
  operatingExpenseTotal: number;
  operatingProfit: number;
  netCashProfit: number;
  marginPct: number;
  txCount: number;
}

export function buildMonthlyProfitPeriods(transactions: Transaction[]): MonthlyProfitPeriod[] {
  const map = new Map<
    string,
    {
      livestockSales: number;
      consumableSales: number;
      shippingRevenue: number;
      livestockBuys: number;
      consumableBuys: number;
      operatingExpenses: number;
      shippingExpenses: number;
      equipmentInvestment: number;
      txCount: number;
    }
  >();

  // Always guarantee current 1st-to-1st period exists
  const curKey = currentMonthKey();
  map.set(curKey, {
    livestockSales: 0,
    consumableSales: 0,
    shippingRevenue: 0,
    livestockBuys: 0,
    consumableBuys: 0,
    operatingExpenses: 0,
    shippingExpenses: 0,
    equipmentInvestment: 0,
    txCount: 0,
  });

  for (const tx of transactions) {
    const key = tx.date.slice(0, 7);
    if (!key || key.length !== 7) continue;
    const entry = map.get(key) ?? {
      livestockSales: 0,
      consumableSales: 0,
      shippingRevenue: 0,
      livestockBuys: 0,
      consumableBuys: 0,
      operatingExpenses: 0,
      shippingExpenses: 0,
      equipmentInvestment: 0,
      txCount: 0,
    };
    entry.txCount += 1;
    if (tx.txType === 'sale_livestock') {
      entry.livestockSales += tx.totalAmount;
      entry.shippingRevenue += getTransactionShippingCollected(tx);
      entry.shippingExpenses += getTransactionShippingTotal(tx);
    } else if (tx.txType === 'sale_consumable') {
      entry.consumableSales += tx.totalAmount;
      entry.shippingRevenue += getTransactionShippingCollected(tx);
      entry.shippingExpenses += getTransactionShippingTotal(tx);
    } else if (tx.txType === 'buy_livestock') entry.livestockBuys += tx.totalAmount;
    else if (tx.txType === 'buy_consumable') entry.consumableBuys += tx.totalAmount;
    else if (tx.txType === 'operating_expense') entry.operatingExpenses += tx.totalAmount;
    else if (tx.txType === 'buy_equipment') entry.equipmentInvestment += tx.totalAmount;
    map.set(key, entry);
  }

  return Array.from(map.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([monthKey, val]) => {
      const totalRevenue = val.livestockSales + val.consumableSales + val.shippingRevenue;
      const operatingExpenseTotal =
        val.livestockBuys + val.consumableBuys + val.operatingExpenses + val.shippingExpenses;
      const operatingProfit = totalRevenue - operatingExpenseTotal;
      const netCashProfit = totalRevenue - (operatingExpenseTotal + val.equipmentInvestment);
      const marginPct = totalRevenue > 0 ? (operatingProfit / totalRevenue) * 100 : 0;
      return {
        monthKey,
        shortLabel: monthLabelTR(monthKey),
        periodRange: formatFirstToFirstRange(monthKey),
        livestockSales: Math.round(val.livestockSales),
        consumableSales: Math.round(val.consumableSales),
        shippingRevenue: Math.round(val.shippingRevenue),
        totalRevenue: Math.round(totalRevenue),
        livestockBuys: Math.round(val.livestockBuys),
        consumableBuys: Math.round(val.consumableBuys),
        operatingExpenses: Math.round(val.operatingExpenses),
        shippingExpenses: Math.round(val.shippingExpenses),
        equipmentInvestment: Math.round(val.equipmentInvestment),
        operatingExpenseTotal: Math.round(operatingExpenseTotal),
        operatingProfit: Math.round(operatingProfit),
        netCashProfit: Math.round(netCashProfit),
        marginPct,
        txCount: val.txCount,
      };
    });
}

export interface GroupStockSummary {
  group: string;
  colonyCount: number;
  currentCount: number;
  stockValue: number;
  soldCount: number;
  salesRevenue: number;
}

export function buildGroupSummaries(
  colonies: Colony[],
  transactions: Transaction[]
): GroupStockSummary[] {
  const groups = getAllSpeciesGroups(colonies);
  return groups
    .map((group) => {
      const cols = colonies.filter((c) => c.genus === group);
      const sales = transactions.filter(
        (t) => t.txType === 'sale_livestock' && t.genus === group
      );
      return {
        group,
        colonyCount: cols.length,
        currentCount: cols.reduce((s, c) => s + c.currentCount, 0),
        stockValue: cols.reduce(
          (s, c) => s + c.currentCount * getColonyCostMetrics(c, transactions).effectiveUnitCost,
          0
        ),
        soldCount: sales.reduce((s, t) => s + t.quantity, 0),
        salesRevenue: sales.reduce((s, t) => s + t.totalAmount, 0),
      };
    })
    .filter((g) => g.colonyCount > 0 || g.salesRevenue > 0);
}

export interface ColonyPriceStats {
  colonyId: string;
  name: string;
  genus: string;
  avgBuyPrice: number;
  avgSellPrice: number;
  unitMargin: number;
  marginPct: number;
  totalSoldQty: number;
  totalSalesRevenue: number;
  totalBoughtQty: number;
  totalBuySpend: number;
  currentCount: number;
}

export function buildColonyPriceStats(
  colonies: Colony[],
  transactions: Transaction[]
): ColonyPriceStats[] {
  return colonies.map((col) => {
    const buys = transactions.filter((t) => t.colonyId === col.id && t.txType === 'buy_livestock');
    const sales = transactions.filter((t) => t.colonyId === col.id && t.txType === 'sale_livestock');

    const totalBoughtQty = buys.reduce((s, t) => s + t.quantity, 0);
    const totalBuySpend = buys.reduce((s, t) => s + t.totalAmount, 0);
    const totalSoldQty = sales.reduce((s, t) => s + t.quantity, 0);
    const totalSalesRevenue = sales.reduce((s, t) => s + t.totalAmount, 0);

    const avgBuyPrice = totalBoughtQty > 0 ? totalBuySpend / totalBoughtQty : col.avgBuyPrice;
    const avgSellPrice = totalSoldQty > 0 ? totalSalesRevenue / totalSoldQty : 0;
    const unitMargin = totalSoldQty > 0 ? avgSellPrice - avgBuyPrice : 0;
    const marginPct = totalSoldQty > 0 && avgSellPrice > 0 ? (unitMargin / avgSellPrice) * 100 : 0;

    return {
      colonyId: col.id,
      name: col.name,
      genus: col.genus,
      avgBuyPrice,
      avgSellPrice,
      unitMargin,
      marginPct,
      totalSoldQty,
      totalSalesRevenue,
      totalBoughtQty,
      totalBuySpend,
      currentCount: col.currentCount,
    };
  });
}

export type ProductTradeCategory = 'canli' | 'sarf' | 'demirbas';

export interface ProductTradeSummary {
  id: string;
  name: string;
  category: ProductTradeCategory;
  subLabel: string;
  unit: string;
  currentStock: number | null;
  buyCount: number;
  buyQty: number;
  buyTotal: number;
  avgBuyPrice: number;
  hasEstimatedBaseline: boolean;
  saleCount: number;
  saleQty: number;
  saleTotal: number;
  avgSellPrice: number;
  shippingCollectedTotal: number;
  shippingTotal: number;
  netResult: number;
  unitCostMetrics: UnitCostMetrics;
  lastTxDate: string;
  transactions: Transaction[];
}

function stripQuantitySuffix(label: string): string {
  return label
    .replace(
      /\s*\(\s*\d+(?:[.,]\d+)?\s*(?:gram|gr|g|kilogram|kg|ml|litre|lt|l|metre|mt|m|adet|adt|ad|paket|kutu)\s*\)\s*$/i,
      ''
    )
    .replace(/\s*\(damızlık\)\s*$/i, '')
    .replace(/\s*\(genç damızlık\)\s*$/i, '')
    .trim();
}

function normalizeMatchText(text: string): string {
  return stripQuantitySuffix(text)
    .toLocaleLowerCase('tr-TR')
    .replace(/[^a-z0-9ğüşöçıİĞÜŞÖÇ\s+]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchSarfItem(txLabel: string, sarfItems: InventoryItem[]): InventoryItem | null {
  const txLower = txLabel.trim().toLocaleLowerCase('tr-TR');
  const txBase = normalizeMatchText(txLabel);
  if (!txBase) return null;

  for (const item of sarfItems) {
    const itemLower = item.name.trim().toLocaleLowerCase('tr-TR');
    const itemBase = normalizeMatchText(item.name);
    if (txLower === itemLower || txLower.startsWith(itemLower) || txBase === itemBase) {
      return item;
    }
  }

  for (const item of sarfItems) {
    const itemBase = normalizeMatchText(item.name);
    if (
      itemBase.length >= 5 &&
      txBase.length >= 5 &&
      (itemBase.includes(txBase) || txBase.includes(itemBase))
    ) {
      return item;
    }
  }

  const txTokens = new Set(txBase.split(' ').filter((w) => w.length >= 3));
  let bestMatch: InventoryItem | null = null;
  let bestScore = 0;
  let tie = false;

  for (const item of sarfItems) {
    const itemTokens = normalizeMatchText(item.name)
      .split(' ')
      .filter((w) => w.length >= 3);
    let score = 0;
    for (const tok of itemTokens) {
      if (txTokens.has(tok)) score += 1;
    }
    if (score >= 2) {
      if (score > bestScore) {
        bestScore = score;
        bestMatch = item;
        tie = false;
      } else if (score === bestScore) {
        tie = true;
      }
    }
  }

  return tie ? null : bestMatch;
}

export function buildProductTradeSummaries(
  colonies: Colony[],
  inventory: InventoryItem[],
  transactions: Transaction[]
): ProductTradeSummary[] {
  const map = new Map<string, ProductTradeSummary>();

  const sarfItems = inventory.filter((i) => i.itemType === 'sarf');
  const demirbasItems = inventory.filter((i) => i.itemType === 'demirbas');

  // 1) Seed all registered colonies
  const emptyMetrics = computeNetUnitCostMetrics(0, 0, 0);
  for (const col of colonies) {
    map.set(`col:${col.id}`, {
      id: `col:${col.id}`,
      name: col.name,
      category: 'canli',
      subLabel: col.genus,
      unit: 'adet',
      currentStock: col.currentCount,
      buyCount: 0,
      buyQty: 0,
      buyTotal: 0,
      avgBuyPrice: col.avgBuyPrice,
      hasEstimatedBaseline: false,
      saleCount: 0,
      saleQty: 0,
      saleTotal: 0,
      avgSellPrice: 0,
      shippingCollectedTotal: 0,
      shippingTotal: 0,
      netResult: 0,
      unitCostMetrics: emptyMetrics,
      lastTxDate: '',
      transactions: [],
    });
  }

  // 2) Seed all registered sarf items
  for (const item of sarfItems) {
    map.set(`inv:${item.id}`, {
      id: `inv:${item.id}`,
      name: item.name,
      category: 'sarf',
      subLabel: item.category,
      unit: item.unit,
      currentStock: item.quantity,
      buyCount: 0,
      buyQty: 0,
      buyTotal: 0,
      avgBuyPrice: item.unitCost,
      hasEstimatedBaseline: false,
      saleCount: 0,
      saleQty: 0,
      saleTotal: 0,
      avgSellPrice: 0,
      shippingCollectedTotal: 0,
      shippingTotal: 0,
      netResult: 0,
      unitCostMetrics: emptyMetrics,
      lastTxDate: item.purchaseDate || '',
      transactions: [],
    });
  }

  // 3) Attach all product transactions (livestock, consumables, equipment)
  for (const tx of transactions) {
    if (tx.txType === 'operating_expense') continue;

    let key = '';
    if (tx.txType === 'buy_livestock' || tx.txType === 'sale_livestock') {
      if (tx.colonyId && map.has(`col:${tx.colonyId}`)) {
        key = `col:${tx.colonyId}`;
      } else {
        const baseName = stripQuantitySuffix(tx.itemLabel) || tx.itemLabel;
        key = `live:${normalizeMatchText(baseName)}`;
        if (!map.has(key)) {
          map.set(key, {
            id: key,
            name: baseName,
            category: 'canli',
            subLabel: tx.genus !== 'Genel' ? tx.genus : 'Canlı',
            unit: 'adet',
            currentStock: null,
            buyCount: 0,
            buyQty: 0,
            buyTotal: 0,
            avgBuyPrice: 0,
            hasEstimatedBaseline: false,
            saleCount: 0,
            saleQty: 0,
            saleTotal: 0,
            avgSellPrice: 0,
            shippingCollectedTotal: 0,
            shippingTotal: 0,
            netResult: 0,
            unitCostMetrics: emptyMetrics,
            lastTxDate: '',
            transactions: [],
          });
        }
      }
    } else if (tx.txType === 'buy_consumable' || tx.txType === 'sale_consumable') {
      const matched = matchSarfItem(tx.itemLabel, sarfItems);
      if (matched) {
        key = `inv:${matched.id}`;
      } else {
        const baseName = stripQuantitySuffix(tx.itemLabel) || tx.itemLabel;
        key = `sarf:${normalizeMatchText(baseName)}`;
        if (!map.has(key)) {
          map.set(key, {
            id: key,
            name: baseName,
            category: 'sarf',
            subLabel: 'Sarf Malzeme',
            unit: 'adet',
            currentStock: null,
            buyCount: 0,
            buyQty: 0,
            buyTotal: 0,
            avgBuyPrice: 0,
            hasEstimatedBaseline: false,
            saleCount: 0,
            saleQty: 0,
            saleTotal: 0,
            avgSellPrice: 0,
            shippingCollectedTotal: 0,
            shippingTotal: 0,
            netResult: 0,
            unitCostMetrics: emptyMetrics,
            lastTxDate: '',
            transactions: [],
          });
        }
      }
    } else if (tx.txType === 'buy_equipment') {
      const baseName = tx.itemLabel.trim();
      key = `eq:${normalizeMatchText(baseName)}`;
      if (!map.has(key)) {
        map.set(key, {
          id: key,
          name: baseName,
          category: 'demirbas',
          subLabel: 'Demirbaş Alımı',
          unit: 'adet',
          currentStock: null,
          buyCount: 0,
          buyQty: 0,
          buyTotal: 0,
          avgBuyPrice: 0,
          hasEstimatedBaseline: false,
          saleCount: 0,
          saleQty: 0,
          saleTotal: 0,
          avgSellPrice: 0,
          shippingCollectedTotal: 0,
          shippingTotal: 0,
          netResult: 0,
          unitCostMetrics: emptyMetrics,
          lastTxDate: '',
          transactions: [],
        });
      }
    }

    const entry = map.get(key);
    if (!entry) continue;

    entry.transactions.push(tx);
    if (!entry.lastTxDate || tx.date > entry.lastTxDate) {
      entry.lastTxDate = tx.date;
    }

    if (tx.direction === 'expense') {
      entry.buyCount += 1;
      entry.buyQty += tx.quantity;
      entry.buyTotal += tx.totalAmount;
    } else {
      entry.saleCount += 1;
      entry.saleQty += tx.quantity;
      entry.saleTotal += tx.totalAmount;
      entry.shippingCollectedTotal += getTransactionShippingCollected(tx);
      entry.shippingTotal += getTransactionShippingTotal(tx);
    }
  }

  // 4) Include demirbaş inventory items that have no direct buy_equipment transaction
  for (const item of demirbasItems) {
    const norm = normalizeMatchText(item.name);
    const alreadyExists = Array.from(map.values()).some(
      (e) => e.category === 'demirbas' && normalizeMatchText(e.name) === norm
    );
    if (!alreadyExists) {
      const baselineTotal = Number((item.quantity * item.unitCost).toFixed(2));
      map.set(`inv:${item.id}`, {
        id: `inv:${item.id}`,
        name: item.name,
        category: 'demirbas',
        subLabel: item.category,
        unit: item.unit,
        currentStock: item.quantity,
        buyCount: 0,
        buyQty: item.quantity,
        buyTotal: baselineTotal,
        avgBuyPrice: item.unitCost,
        hasEstimatedBaseline: true,
        saleCount: 0,
        saleQty: 0,
        saleTotal: 0,
        avgSellPrice: 0,
        shippingCollectedTotal: 0,
        shippingTotal: 0,
        netResult: -baselineTotal,
        unitCostMetrics: computeNetUnitCostMetrics(baselineTotal, 0, item.quantity),
        lastTxDate: item.purchaseDate || '',
        transactions: [],
      });
    }
  }

  // 5) Finalize averages, baselines for directly-added colonies/sarf, and sort histories
  const results: ProductTradeSummary[] = [];
  for (const entry of map.values()) {
    entry.transactions.sort((a, b) => b.date.localeCompare(a.date));

    // If colony was created directly without a buy transaction, use initialCount * avgBuyPrice as purchase baseline
    if (entry.category === 'canli' && entry.buyCount === 0 && entry.id.startsWith('col:')) {
      const col = colonies.find((c) => `col:${c.id}` === entry.id);
      if (col && col.initialCount > 0 && col.avgBuyPrice > 0) {
        entry.buyQty = col.initialCount;
        entry.buyTotal = Number((col.initialCount * col.avgBuyPrice).toFixed(2));
        entry.avgBuyPrice = col.avgBuyPrice;
        entry.hasEstimatedBaseline = true;
      }
    } else if (entry.category === 'sarf' && entry.buyCount === 0 && entry.id.startsWith('inv:')) {
      const item = sarfItems.find((i) => `inv:${i.id}` === entry.id);
      if (item && (item.quantity > 0 || entry.saleQty > 0) && item.unitCost > 0) {
        const baselineQty = item.quantity + entry.saleQty;
        entry.buyQty = baselineQty;
        entry.buyTotal = Number((baselineQty * item.unitCost).toFixed(2));
        entry.avgBuyPrice = item.unitCost;
        entry.hasEstimatedBaseline = true;
      }
    } else if (entry.buyQty > 0) {
      entry.avgBuyPrice = Number((entry.buyTotal / entry.buyQty).toFixed(2));
    }

    if (entry.saleQty > 0) {
      entry.avgSellPrice = Number((entry.saleTotal / entry.saleQty).toFixed(2));
    }

    entry.netResult = Number(
      (entry.saleTotal + entry.shippingCollectedTotal - entry.buyTotal - entry.shippingTotal).toFixed(2)
    );

    const stockForUnitCost =
      entry.currentStock !== null ? entry.currentStock : Math.max(0, entry.buyQty - entry.saleQty);
    entry.unitCostMetrics = computeNetUnitCostMetrics(
      entry.buyTotal,
      entry.saleTotal,
      stockForUnitCost
    );

    // Only include products that have at least some purchase, sale, or active stock
    if (
      entry.buyCount > 0 ||
      entry.saleCount > 0 ||
      entry.hasEstimatedBaseline ||
      (entry.currentStock ?? 0) > 0
    ) {
      results.push(entry);
    }
  }

  return results.sort(
    (a, b) =>
      b.lastTxDate.localeCompare(a.lastTxDate) ||
      b.saleTotal + b.buyTotal - (a.saleTotal + a.buyTotal)
  );
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number>>
): void {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
