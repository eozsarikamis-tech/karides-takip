import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  type Colony,
  type FinanceTab,
  type InventoryItem,
  type NavSection,
  SHIPPING_METHOD_LABELS,
  type Transaction,
  TX_TYPE_LABELS,
} from '../types';
import {
  buildGroupSummaries,
  buildMonthlyProfitPeriods,
  calculatePnL,
  currentMonthKey,
  formatDateTR,
  formatNumber,
  formatShippingAmountsTag,
  formatTRY,
} from '../utils/analytics';
import { CollapsibleCard, CollapsibleKpiCard } from './CollapsibleCard';
import { ArrowUpRight, ChevronDown, ChevronUp } from 'lucide-react';

interface OverviewViewProps {
  colonies: Colony[];
  inventory: InventoryItem[];
  transactions: Transaction[];
  onNavigate: (section: NavSection, financeTab?: FinanceTab) => void;
  onSeedSample: () => Promise<void>;
  seeding: boolean;
}

export function OverviewView({
  colonies,
  inventory,
  transactions,
  onNavigate,
  onSeedSample,
  seeding,
}: OverviewViewProps) {
  const [showProfitBreakdown, setShowProfitBreakdown] = useState(false);
  const pnl = calculatePnL(transactions, colonies, inventory);
  const hasProfitBreakdown =
    pnl.livestockSalesRevenue > 0 ||
    pnl.consumableSalesRevenue > 0 ||
    pnl.shippingRevenue > 0 ||
    pnl.livestockPurchaseCost > 0 ||
    pnl.consumableCost > 0 ||
    pnl.operatingExpense > 0 ||
    pnl.shippingExpense > 0 ||
    pnl.equipmentInvestment > 0;
  const monthlyPeriods = buildMonthlyProfitPeriods(transactions);
  const curKey = currentMonthKey();
  const currentPeriod = monthlyPeriods.find((p) => p.monthKey === curKey) ?? monthlyPeriods[0];
  const groupSummaries = buildGroupSummaries(colonies, transactions);

  const totalShrimp = colonies.reduce((s, c) => s + c.currentCount, 0);
  const lowStockItems = inventory.filter(
    (item) => item.itemType === 'sarf' && item.quantity <= item.minThreshold
  );
  const recentTxs = [...transactions]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 6);

  const cashflowChart = [...monthlyPeriods]
    .reverse()
    .slice(-8)
    .map((p) => ({
      label: p.shortLabel,
      periodRange: p.periodRange,
      gelir: p.totalRevenue,
      gider: p.operatingExpenseTotal,
      kar: p.operatingProfit,
    }));

  const isEmpty =
    colonies.length === 0 && inventory.length === 0 && transactions.length === 0;

  if (isEmpty) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-10 max-w-3xl">
        <div className="space-y-4">
          <p className="text-xs font-medium text-teal-700">Üretimhane Kurulumu</p>
          <h2 className="font-display text-2xl font-bold text-slate-900">
            Henüz kayıtlı koloni veya envanter bulunmuyor.
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed max-w-xl">
            İlk canlı kolonini ekleyerek sıfırdan başlayabilir ya da uygulamanın tüm aylık kâr,
            envanter ve kâr-zarar ekranlarını hemen incelemek için örnek verileri yükleyebilirsin.
          </p>
          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('colonies')}
              className="px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
            >
              Canlılar Sayfasına Git
            </button>
            <button
              type="button"
              onClick={onSeedSample}
              disabled={seeding}
              className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              {seeding ? 'Test verileri yükleniyor...' : 'Yoğun Test Verisi Yükle'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Row 1: 4 Collapsible KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5 sm:gap-4 items-start">
        <CollapsibleKpiCard
          label="Mevcut Canlı Stoğu"
          value={`${formatNumber(totalShrimp)} adet`}
          meta={<span className="text-slate-500">{colonies.length} tür</span>}
          footer={`${groupSummaries.length} farklı canlı grubu`}
        />

        <CollapsibleKpiCard
          label="Aylık Kâr"
          value={formatTRY(currentPeriod?.operatingProfit ?? 0)}
          valueClassName={
            (currentPeriod?.operatingProfit ?? 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'
          }
          meta={
            <span className="font-mono tabular-nums text-slate-500">
              %{formatNumber(currentPeriod?.marginPct ?? 0, 1)}
            </span>
          }
          footer={
            <div className="space-y-0.5 font-mono tabular-nums">
              <div>{currentPeriod?.periodRange}</div>
              <div>
                Gelir {formatTRY(currentPeriod?.totalRevenue ?? 0)} · Gider{' '}
                {formatTRY(currentPeriod?.operatingExpenseTotal ?? 0)}
              </div>
            </div>
          }
        />

        <CollapsibleKpiCard
          label="Toplam Kâr"
          value={formatTRY(pnl.operatingProfit)}
          valueClassName={pnl.operatingProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}
          meta={
            <span
              className={
                pnl.operatingProfit >= 0 ? 'text-emerald-700 font-medium' : 'text-rose-700 font-medium'
              }
            >
              %{formatNumber(pnl.operatingMarginPct, 1)}
            </span>
          }
          footer={
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono tabular-nums text-slate-600">
                  Gelir {formatTRY(pnl.totalSalesRevenue)} · Gider {formatTRY(pnl.operatingExpensesTotal)}
                </span>
                {hasProfitBreakdown && (
                  <button
                    type="button"
                    onClick={() => setShowProfitBreakdown((prev) => !prev)}
                    aria-expanded={showProfitBreakdown}
                    className="inline-flex items-center gap-0.5 text-[11px] font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>{showProfitBreakdown ? 'Gizle' : 'Detay'}</span>
                    {showProfitBreakdown ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
              {hasProfitBreakdown && showProfitBreakdown && (
                <div className="pt-1.5 border-t border-slate-100 space-y-1 text-[11px]">
                  {pnl.livestockSalesRevenue > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">Canlı Satışı</span>
                      <span className="font-mono tabular-nums font-medium text-emerald-700">
                        +{formatTRY(pnl.livestockSalesRevenue)}
                      </span>
                    </div>
                  )}
                  {pnl.consumableSalesRevenue > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">Sarf Satışı</span>
                      <span className="font-mono tabular-nums font-medium text-emerald-700">
                        +{formatTRY(pnl.consumableSalesRevenue)}
                      </span>
                    </div>
                  )}
                  {pnl.shippingRevenue > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">Alınan Kargo Ücreti</span>
                      <span className="font-mono tabular-nums font-medium text-emerald-700">
                        +{formatTRY(pnl.shippingRevenue)}
                      </span>
                    </div>
                  )}
                  {pnl.livestockPurchaseCost > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">Canlı Alımı</span>
                      <span className="font-mono tabular-nums text-slate-700">
                        −{formatTRY(pnl.livestockPurchaseCost)}
                      </span>
                    </div>
                  )}
                  {pnl.consumableCost > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">Sarf Alımı</span>
                      <span className="font-mono tabular-nums text-slate-700">
                        −{formatTRY(pnl.consumableCost)}
                      </span>
                    </div>
                  )}
                  {pnl.operatingExpense > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">İşletme Gideri</span>
                      <span className="font-mono tabular-nums text-slate-700">
                        −{formatTRY(pnl.operatingExpense)}
                      </span>
                    </div>
                  )}
                  {pnl.shippingExpense > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">Satış Kargo &amp; Paket</span>
                      <span className="font-mono tabular-nums text-slate-700">
                        −{formatTRY(pnl.shippingExpense)}
                      </span>
                    </div>
                  )}
                  {pnl.equipmentInvestment > 0 && (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100/80">
                      <span className="text-slate-400">Demirbaş (Yatırım)</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        −{formatTRY(pnl.equipmentInvestment)}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          }
        />

        <CollapsibleKpiCard
          label="Toplam Envanter Değeri"
          value={formatTRY(
            pnl.estimatedLivestockValue + pnl.consumablesStockValue + pnl.equipmentTotalValue
          )}
          meta={
            lowStockItems.length > 0 ? (
              <span className="text-amber-700 font-medium">{lowStockItems.length} kritik sarf</span>
            ) : (
              <span className="text-emerald-700 font-medium">Stoklar normal</span>
            )
          }
          footer={
            <span className="font-mono tabular-nums">
              Canlı {formatTRY(pnl.estimatedLivestockValue)} · Sarf+Dem.{' '}
              {formatTRY(pnl.consumablesStockValue + pnl.equipmentTotalValue)}
            </span>
          }
        />
      </div>

      {/* Row 2: Monthly 1st-to-1st Chart + Dynamic Group Summary */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-6 items-start">
        <CollapsibleCard
          className="md:col-span-7"
          title="Aylık Gelir, Gider ve Kâr"
          subtitle="Aylık gelir-gider ve dönem kârı"
          summary={
            currentPeriod ? `Bu ay: ${formatTRY(currentPeriod.operatingProfit)}` : undefined
          }
          headerRight={
            <button
              type="button"
              onClick={() => onNavigate('finance', 'monthly')}
              className="text-xs font-medium text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>Aylık Kâr</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          }
        >
          {cashflowChart.length === 0 ? (
            <div className="h-[240px] flex items-center justify-center text-sm text-slate-400">
              Grafik için henüz finansal hareket bulunmuyor.
            </div>
          ) : (
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cashflowChart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 12, fill: '#64748b' }}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`}
                  />
                  <Tooltip
                    formatter={(value: unknown) => formatTRY(Number(value))}
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.periodRange ?? ''}
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="gelir" name="Gelir (₺)" fill="#94a3b8" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="gider" name="Gider (₺)" fill="#cbd5e1" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="kar" name="Aylık Kâr (₺)" fill="#0f766e" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CollapsibleCard>

        <CollapsibleCard
          className="md:col-span-5"
          title="Canlı Grupları Özeti"
          subtitle="Tanımlı tüm canlı gruplarının stok ve satış özeti"
          summary={`${groupSummaries.length} grup`}
          headerRight={
            <button
              type="button"
              onClick={() => onNavigate('colonies')}
              className="text-xs font-medium text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>Canlılar</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          }
        >
          <div className="divide-y divide-slate-100">
            {groupSummaries.length === 0 ? (
              <p className="py-4 text-xs text-slate-500">Henüz canlı grubu kaydı bulunmuyor.</p>
            ) : (
              groupSummaries.map((g) => (
                <div key={g.group} className="py-3 first:pt-0 space-y-1.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-display font-semibold text-slate-900">{g.group}</span>
                    <span className="text-xs text-slate-500 font-mono tabular-nums">
                      {g.colonyCount} tür · {formatNumber(g.currentCount)} adet
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <div className="text-slate-500">Stok Değeri</div>
                      <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                        {formatTRY(g.stockValue)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Satılan</div>
                      <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                        {formatNumber(g.soldCount)} adet
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Ciro</div>
                      <div className="font-mono tabular-nums font-semibold text-teal-700 mt-0.5">
                        {formatTRY(g.salesRevenue)}
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
            <span>Sarf Malzeme Satış Geliri</span>
            <span className="font-mono tabular-nums font-semibold text-emerald-700">
              +{formatTRY(pnl.consumableSalesRevenue)}
            </span>
          </div>
        </CollapsibleCard>
      </div>

      {/* Row 3: Unified Inventory Summary + Recent Transactions */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-6 items-start">
        <CollapsibleCard
          className="md:col-span-5"
          title="Envanter & Kritik Stok Özeti"
          summary={formatTRY(
            pnl.estimatedLivestockValue + pnl.consumablesStockValue + pnl.equipmentTotalValue
          )}
          headerRight={
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
            >
              Envantere Git
            </button>
          }
        >
          <div className="divide-y divide-slate-100 text-sm">
            <div className="py-2.5 first:pt-0 flex items-center justify-between">
              <div>
                <div className="font-medium text-slate-900">Canlı Envanteri</div>
                <div className="text-xs text-slate-500">
                  {colonies.length} tür · {formatNumber(totalShrimp)} adet
                </div>
              </div>
              <div className="font-mono tabular-nums font-semibold text-slate-900">
                {formatTRY(pnl.estimatedLivestockValue)}
              </div>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <div>
                <div className="font-medium text-slate-900">Sarf Malzemeler</div>
                <div className="text-xs text-slate-500">
                  {inventory.filter((i) => i.itemType === 'sarf').length} kalem
                  {lowStockItems.length > 0 ? ` · ${lowStockItems.length} kritik` : ''}
                </div>
              </div>
              <div className="font-mono tabular-nums font-semibold text-slate-900">
                {formatTRY(pnl.consumablesStockValue)}
              </div>
            </div>
            <div className="py-2.5 flex items-center justify-between">
              <div>
                <div className="font-medium text-slate-900">Demirbaş Ekipman</div>
                <div className="text-xs text-slate-500">
                  {inventory.filter((i) => i.itemType === 'demirbas').length} ekipman kalemi
                </div>
              </div>
              <div className="font-mono tabular-nums font-semibold text-slate-900">
                {formatTRY(pnl.equipmentTotalValue)}
              </div>
            </div>

            {lowStockItems.slice(0, 3).map((item) => (
              <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 truncate">{item.name}</div>
                  <div className="text-xs text-amber-700">
                    Kritik stok · Eşik {item.minThreshold} {item.unit}
                  </div>
                </div>
                <div className="font-mono tabular-nums text-xs font-semibold text-amber-700 shrink-0">
                  {item.quantity} {item.unit}
                </div>
              </div>
            ))}
          </div>
        </CollapsibleCard>

        <CollapsibleCard
          className="md:col-span-7"
          title="Son Finansal Hareketler"
          summary={`${recentTxs.length} kayıt`}
          headerRight={
            <button
              type="button"
              onClick={() => onNavigate('finance', 'summary')}
              className="text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
            >
              Tüm Hareketler
            </button>
          }
        >
          {recentTxs.length === 0 ? (
            <p className="py-4 text-xs text-slate-500">Henüz alış veya satış işlemi kaydedilmedi.</p>
          ) : (
            <>
              {/* Mobile Portrait Compact List */}
              <div className="sm:hidden divide-y divide-slate-100">
                {recentTxs.map((tx) => (
                  <div key={tx.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">{tx.itemLabel}</div>
                      <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="font-mono tabular-nums">{formatDateTR(tx.date)}</span>
                        <span>·</span>
                        <span>{TX_TYPE_LABELS[tx.txType]}</span>
                        {tx.shippingMethod && (
                          <>
                            <span>·</span>
                            <span className="text-teal-700 font-medium">
                              {SHIPPING_METHOD_LABELS[tx.shippingMethod]}
                              {formatShippingAmountsTag(tx)}
                            </span>
                          </>
                        )}
                        {tx.direction === 'expense'
                          ? (tx.purchaseSource || tx.counterparty) && (
                              <>
                                <span>·</span>
                                <span className="text-teal-700 font-medium">
                                  Kimden: {tx.purchaseSource || tx.counterparty}
                                </span>
                              </>
                            )
                          : tx.counterparty && (
                              <>
                                <span>·</span>
                                <span className="text-slate-700 font-medium">
                                  Kime: {tx.counterparty}
                                </span>
                              </>
                            )}
                      </div>
                      {tx.quantity > 0 &&
                        (tx.txType === 'sale_livestock' ||
                          tx.txType === 'buy_livestock' ||
                          tx.txType === 'sale_consumable') && (
                          <div className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                            {tx.quantity} × {formatTRY(tx.unitPrice)}
                          </div>
                        )}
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
                ))}
              </div>

              {/* Wide Table (Landscape Mobile + Tablet + Desktop) */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500 font-medium">
                      <th className="py-2 pr-3 font-medium">Tarih</th>
                      <th className="py-2 pr-3 font-medium">Açıklama</th>
                      <th className="py-2 pr-3 font-medium">Tür</th>
                      <th className="py-2 text-right font-medium">Tutar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recentTxs.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-3 text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {formatDateTR(tx.date)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-slate-900 truncate max-w-[240px]">
                            {tx.itemLabel}
                          </div>
                          {tx.quantity > 0 &&
                            (tx.txType === 'sale_livestock' ||
                              tx.txType === 'buy_livestock' ||
                              tx.txType === 'sale_consumable') && (
                              <div className="text-xs text-slate-500 font-mono tabular-nums">
                                {tx.quantity} × {formatTRY(tx.unitPrice)}
                              </div>
                            )}
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-slate-600 whitespace-nowrap">
                          <div>{TX_TYPE_LABELS[tx.txType]}</div>
                          {tx.shippingMethod && (
                            <div className="text-[11px] text-teal-700 font-medium">
                              {SHIPPING_METHOD_LABELS[tx.shippingMethod]}
                              {formatShippingAmountsTag(tx)}
                            </div>
                          )}
                          {tx.direction === 'expense'
                            ? (tx.purchaseSource || tx.counterparty) && (
                                <div className="text-[11px] text-teal-700 font-medium truncate max-w-[180px]">
                                  Kimden: {tx.purchaseSource || tx.counterparty}
                                </div>
                              )
                            : tx.counterparty && (
                                <div className="text-[11px] text-slate-600 font-medium truncate max-w-[180px]">
                                  Kime: {tx.counterparty}
                                </div>
                              )}
                        </td>
                        <td
                          className={`py-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            tx.direction === 'income' ? 'text-emerald-700' : 'text-slate-900'
                          }`}
                        >
                          {tx.direction === 'income' ? '+' : '−'}
                          {formatTRY(tx.totalAmount)}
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
    </div>
  );
}
