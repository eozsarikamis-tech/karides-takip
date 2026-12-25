import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Transaction } from '../types';
import {
  buildMonthlyProfitPeriods,
  currentMonthKey,
  downloadCsv,
  formatNumber,
  formatTRY,
  todayISO,
} from '../utils/analytics';
import { CollapsibleCard, CollapsibleKpiCard } from './CollapsibleCard';
import { Download } from 'lucide-react';

interface MonthlyProfitViewProps {
  transactions: Transaction[];
}

export function MonthlyProfitView({ transactions }: MonthlyProfitViewProps) {
  const periods = useMemo(() => buildMonthlyProfitPeriods(transactions), [transactions]);
  const curKey = currentMonthKey();

  const currentPeriod = periods.find((p) => p.monthKey === curKey) ?? periods[0];
  const previousPeriod = periods.find((p) => p.monthKey < curKey) ?? null;

  const activePeriods = periods.filter((p) => p.txCount > 0);
  const avgMonthlyProfit =
    activePeriods.length > 0
      ? activePeriods.reduce((s, p) => s + p.operatingProfit, 0) / activePeriods.length
      : 0;

  const bestPeriod =
    activePeriods.length > 0
      ? activePeriods.reduce((best, p) => (p.operatingProfit > best.operatingProfit ? p : best), activePeriods[0])
      : null;

  const chartData = useMemo(
    () =>
      [...periods]
        .reverse()
        .slice(-12)
        .map((p) => ({
          label: p.shortLabel,
          periodRange: p.periodRange,
          gelir: p.totalRevenue,
          gider: p.operatingExpenseTotal,
          kar: p.operatingProfit,
        })),
    [periods]
  );

  const handleExportCsv = () => {
    const headers = [
      'Aylık Dönem',
      'Canlı Satışı (TL)',
      'Sarf Satışı (TL)',
      'Toplam Gelir (TL)',
      'Toplam Gider (TL)',
      'Aylık Kâr (TL)',
      'Kâr Marjı (%)',
      'Demirbaş Yatırımı (TL)',
      'Net Nakit Kârı (TL)',
    ];
    const rows = periods.map((p) => [
      p.periodRange,
      p.livestockSales,
      p.consumableSales,
      p.totalRevenue,
      p.operatingExpenseTotal,
      p.operatingProfit,
      formatNumber(p.marginPct, 1),
      p.equipmentInvestment,
      p.netCashProfit,
    ]);
    downloadCsv(`KaridesHane_Aylik_Kar_${todayISO()}.csv`, headers, rows);
  };

  return (
    <div className="space-y-6">
      {/* Row 1: 4 Collapsible KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5 sm:gap-4 items-start">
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
          label="Önceki Ay Kârı"
          value={previousPeriod ? formatTRY(previousPeriod.operatingProfit) : '—'}
          valueClassName={
            !previousPeriod
              ? 'text-slate-400'
              : previousPeriod.operatingProfit >= 0
              ? 'text-emerald-700'
              : 'text-rose-700'
          }
          meta={
            previousPeriod ? (
              <span className="font-mono tabular-nums text-slate-500">
                %{formatNumber(previousPeriod.marginPct, 1)}
              </span>
            ) : undefined
          }
          footer={
            previousPeriod ? (
              <div className="space-y-0.5 font-mono tabular-nums">
                <div>{previousPeriod.periodRange}</div>
                <div>
                  Gelir {formatTRY(previousPeriod.totalRevenue)} · Gider{' '}
                  {formatTRY(previousPeriod.operatingExpenseTotal)}
                </div>
              </div>
            ) : (
              'Önceki döneme ait kayıt yok'
            )
          }
        />

        <CollapsibleKpiCard
          label="Aylık Ortalama Kâr"
          value={formatTRY(avgMonthlyProfit)}
          valueClassName={avgMonthlyProfit >= 0 ? 'text-slate-900' : 'text-rose-700'}
          footer={`${activePeriods.length} aktif dönem ortalaması`}
        />

        <CollapsibleKpiCard
          label="En Kârlı Dönem"
          value={bestPeriod ? formatTRY(bestPeriod.operatingProfit) : '—'}
          valueClassName={bestPeriod && bestPeriod.operatingProfit >= 0 ? 'text-teal-700' : 'text-slate-500'}
          footer={
            bestPeriod ? (
              <span className="font-mono tabular-nums">{bestPeriod.periodRange}</span>
            ) : (
              'Henüz işlem yok'
            )
          }
        />
      </div>

      {/* Row 2: Monthly 1st-to-1st Profit Chart */}
      <CollapsibleCard
        title="Aylık Kâr Grafiği"
        subtitle="Aylık gelir, gider ve kâr özeti"
        summary={currentPeriod ? `${currentPeriod.shortLabel}: ${formatTRY(currentPeriod.operatingProfit)}` : undefined}
      >
        {chartData.length === 0 ? (
          <div className="h-[240px] flex items-center justify-center text-sm text-slate-400">
            Grafik için henüz finansal hareket bulunmuyor.
          </div>
        ) : (
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#475569' }} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`}
                />
                <ReferenceLine y={0} stroke="#cbd5e1" />
                <Tooltip
                  formatter={(value: unknown) => formatTRY(Number(value))}
                  labelFormatter={(_, payload) =>
                    payload?.[0]?.payload?.periodRange ?? ''
                  }
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="gelir" name="Toplam Gelir (₺)" fill="#94a3b8" radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar dataKey="gider" name="Toplam Gider (₺)" fill="#cbd5e1" radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar dataKey="kar" name="Aylık Kâr (₺)" fill="#0f766e" radius={[4, 4, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CollapsibleCard>

      {/* Row 3: 1st-to-1st Monthly Profit Breakdown Table */}
      <CollapsibleCard
        title="Aylık Kâr Tablosu"
        subtitle="Aylık canlı/sarf satışları, giderler ve kâr dökümü"
        summary={`${periods.length} dönem`}
        noPadding
        headerRight={
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
        }
      >
        {/* Mobile Period Cards */}
        <div className="sm:hidden divide-y divide-slate-100">
          {periods.map((p) => (
            <div key={p.monthKey} className="p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono tabular-nums text-xs font-semibold text-slate-900">
                    {p.periodRange}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {p.monthKey === curKey ? 'Aktif Dönem · ' : ''}
                    {p.txCount} işlem
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums shrink-0">
                  <div
                    className={`text-sm font-semibold ${
                      p.operatingProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {p.operatingProfit >= 0 ? '+' : ''}
                    {formatTRY(p.operatingProfit)}
                  </div>
                  {p.totalRevenue > 0 && (
                    <div className="text-[11px] text-slate-400">%{formatNumber(p.marginPct, 1)}</div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                <div>
                  <div className="text-slate-500">Gelir</div>
                  <div className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                    {formatTRY(p.totalRevenue)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Gider</div>
                  <div className="font-mono tabular-nums text-slate-700 mt-0.5">
                    −{formatTRY(p.operatingExpenseTotal)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Net Nakit</div>
                  <div
                    className={`font-mono tabular-nums font-semibold mt-0.5 ${
                      p.netCashProfit >= 0 ? 'text-emerald-700' : 'text-slate-800'
                    }`}
                  >
                    {p.netCashProfit >= 0 ? '+' : ''}
                    {formatTRY(p.netCashProfit)}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                <th className="py-3 px-4 font-medium">Aylık Dönem</th>
                <th className="py-3 px-3 font-medium text-right">Canlı Satışı</th>
                <th className="py-3 px-3 font-medium text-right">Sarf Satışı</th>
                <th className="py-3 px-3 font-medium text-right">Toplam Gelir</th>
                <th className="py-3 px-3 font-medium text-right">Toplam Gider</th>
                <th className="py-3 px-3 font-medium text-right">Aylık Kâr</th>
                <th className="py-3 px-3 font-medium text-right">Demirbaş</th>
                <th className="py-3 px-4 font-medium text-right">Net Nakit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {periods.map((p) => (
                <tr key={p.monthKey} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="font-mono tabular-nums text-xs font-semibold text-slate-900">
                      {p.periodRange}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {p.monthKey === curKey ? 'Aktif Dönem · ' : ''}
                      {p.txCount} işlem
                    </div>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                    {formatTRY(p.livestockSales)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                    {formatTRY(p.consumableSales)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs font-medium text-slate-900 whitespace-nowrap">
                    {formatTRY(p.totalRevenue)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                    −{formatTRY(p.operatingExpenseTotal)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                    <div
                      className={`font-semibold ${
                        p.operatingProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {p.operatingProfit >= 0 ? '+' : ''}
                      {formatTRY(p.operatingProfit)}
                    </div>
                    {p.totalRevenue > 0 && (
                      <div className="text-xs text-slate-400">%{formatNumber(p.marginPct, 1)}</div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                    {p.equipmentInvestment > 0 ? `−${formatTRY(p.equipmentInvestment)}` : '—'}
                  </td>
                  <td
                    className={`py-3 px-4 text-right font-mono tabular-nums text-xs font-semibold whitespace-nowrap ${
                      p.netCashProfit >= 0 ? 'text-emerald-700' : 'text-slate-800'
                    }`}
                  >
                    {p.netCashProfit >= 0 ? '+' : ''}
                    {formatTRY(p.netCashProfit)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CollapsibleCard>
    </div>
  );
}
