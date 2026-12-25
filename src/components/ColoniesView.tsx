import React, { useEffect, useMemo, useState } from 'react';
import type { Colony, Transaction } from '../types';
import {
  type ColonyInput,
  adjustColonyStockWithBirthDetection,
  createColony,
  deleteColony,
  updateColony,
} from '../services/hatcheryService';
import {
  type ColonyCostMetrics,
  formatColonyUnitCost,
  formatNumber,
  formatTRY,
  getAllSpeciesGroups,
  getColonyCostMetrics,
} from '../utils/analytics';
import { formatInputTitleCase } from '../utils/textFormat';
import { CollapsibleCard, CollapsibleKpiCard } from './CollapsibleCard';
import { Pencil, Plus, Search, Trash2, X } from 'lucide-react';

interface ColoniesViewProps {
  uid: string;
  colonies: Colony[];
  transactions: Transaction[];
  autoOpenCreate: boolean;
  onConsumeAutoOpen: () => void;
}

const CUSTOM_GROUP_OPTION = '__custom__';

const DEFAULT_FORM: ColonyInput = {
  name: '',
  genus: 'Caridina',
  initialCount: 10,
  currentCount: 10,
  avgBuyPrice: 0,
  targetSellPrice: 0,
  notes: '',
};

export function ColoniesView({
  uid,
  colonies,
  transactions,
  autoOpenCreate,
  onConsumeAutoOpen,
}: ColoniesViewProps) {
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  // Add/Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingColony, setEditingColony] = useState<Colony | null>(null);
  const [form, setForm] = useState<ColonyInput>(DEFAULT_FORM);
  const [totalBuyCost, setTotalBuyCost] = useState<number>(0);
  const [isCustomGroupMode, setIsCustomGroupMode] = useState(false);
  const [customGroupName, setCustomGroupName] = useState('');
  const [saving, setSaving] = useState(false);

  // Delete confirmation inline ID
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [birthNotice, setBirthNotice] = useState<string | null>(null);

  const allGroups = useMemo(() => getAllSpeciesGroups(colonies), [colonies]);

  const metricsByColonyId = useMemo(() => {
    const map = new Map<string, ColonyCostMetrics>();
    for (const col of colonies) {
      map.set(col.id, getColonyCostMetrics(col, transactions));
    }
    return map;
  }, [colonies, transactions]);

  const computedAvgBuyPrice =
    form.initialCount > 0 && totalBuyCost >= 0
      ? Number((totalBuyCost / form.initialCount).toFixed(2))
      : 0;

  const { modalCostMetrics, detectedBirthCount } = useMemo(() => {
    const safeCurrent = Math.max(0, Math.round(Number(form.currentCount) || 0));
    const safeInitial = Math.max(0, Math.round(Number(form.initialCount) || 0));
    const safeTotalBuy = Math.max(0, Number(totalBuyCost) || 0);

    const existingSaleTotal = editingColony
      ? metricsByColonyId.get(editingColony.id)?.totalSaleAmount ?? 0
      : 0;

    const netRemainingCost = Number((safeTotalBuy - existingSaleTotal).toFixed(2));
    const rawUnitCost =
      safeCurrent > 0 ? Number((netRemainingCost / safeCurrent).toFixed(2)) : 0;
    const effectiveUnitCost = rawUnitCost > 0 ? rawUnitCost : 0;
    const displayAmount = Number(Math.abs(rawUnitCost).toFixed(2));
    const status: ColonyCostMetrics['status'] =
      rawUnitCost < 0 ? 'profit' : rawUnitCost > 0 ? 'cost' : 'neutral';

    const birthCount = editingColony
      ? Math.max(
          0,
          safeCurrent - editingColony.currentCount - Math.max(0, safeInitial - editingColony.initialCount)
        )
      : safeCurrent > safeInitial
        ? safeCurrent - safeInitial
        : 0;

    return {
      modalCostMetrics: {
        totalBuyAmount: safeTotalBuy,
        totalSaleAmount: existingSaleTotal,
        netRemainingCost,
        rawUnitCost,
        effectiveUnitCost,
        displayAmount,
        status,
      } satisfies ColonyCostMetrics,
      detectedBirthCount: birthCount,
    };
  }, [editingColony, form.currentCount, form.initialCount, totalBuyCost, metricsByColonyId]);

  useEffect(() => {
    if (!birthNotice) return;
    const timer = window.setTimeout(() => setBirthNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [birthNotice]);

  useEffect(() => {
    if (autoOpenCreate) {
      setEditingColony(null);
      setIsCustomGroupMode(false);
      setCustomGroupName('');
      setForm({ ...DEFAULT_FORM });
      setTotalBuyCost(0);
      setModalOpen(true);
      onConsumeAutoOpen();
    }
  }, [autoOpenCreate, onConsumeAutoOpen]);

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    return colonies
      .filter((c) => (groupFilter === 'ALL' ? true : c.genus === groupFilter))
      .filter(
        (c) =>
          !q ||
          c.name.toLocaleLowerCase('tr-TR').includes(q) ||
          c.genus.toLocaleLowerCase('tr-TR').includes(q) ||
          c.notes.toLocaleLowerCase('tr-TR').includes(q)
      )
      .sort((a, b) => a.genus.localeCompare(b.genus, 'tr') || a.name.localeCompare(b.name, 'tr'));
  }, [colonies, groupFilter, search]);

  const totalStock = colonies.reduce((s, c) => s + c.currentCount, 0);
  const totalValue = colonies.reduce(
    (s, c) => s + c.currentCount * (metricsByColonyId.get(c.id)?.effectiveUnitCost ?? 0),
    0
  );

  const openCreate = () => {
    setEditingColony(null);
    setIsCustomGroupMode(false);
    setCustomGroupName('');
    setForm({ ...DEFAULT_FORM });
    setTotalBuyCost(0);
    setModalOpen(true);
  };

  const openEdit = (col: Colony) => {
    setEditingColony(col);
    setIsCustomGroupMode(false);
    setCustomGroupName('');
    setForm({
      name: col.name,
      genus: col.genus,
      initialCount: col.initialCount,
      currentCount: col.currentCount,
      avgBuyPrice: col.avgBuyPrice,
      targetSellPrice: col.targetSellPrice,
      notes: col.notes,
    });
    setTotalBuyCost(Number((col.initialCount * col.avgBuyPrice).toFixed(2)));
    setModalOpen(true);
  };

  const handleGroupSelectChange = (value: string) => {
    if (value === CUSTOM_GROUP_OPTION) {
      setIsCustomGroupMode(true);
      setCustomGroupName('');
      return;
    }

    setIsCustomGroupMode(false);
    setCustomGroupName('');
    setForm((prev) => ({ ...prev, genus: value }));
  };

  const handleSaveColony = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedGroup = isCustomGroupMode ? customGroupName.trim() : form.genus.trim();
    if (!form.name.trim() || !resolvedGroup) return;

    setSaving(true);
    try {
      const payload: ColonyInput = {
        ...form,
        genus: resolvedGroup,
        avgBuyPrice: computedAvgBuyPrice,
        avgUnitCost: modalCostMetrics.effectiveUnitCost,
        targetSellPrice: editingColony ? editingColony.targetSellPrice : 0,
      };
      if (editingColony) {
        await updateColony(editingColony.id, payload);
        if (detectedBirthCount > 0) {
          setBirthNotice(
            `Doğum algılandı: ${form.name.trim()} +${formatNumber(detectedBirthCount)} adet (0 ₺ maliyet) · Yeni ort. birim maliyet: ${formatColonyUnitCost(modalCostMetrics)}`
          );
        }
      } else {
        await createColony(uid, payload);
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleQuickAdjust = async (col: Colony, deltaStock: number) => {
    const result = await adjustColonyStockWithBirthDetection(col, deltaStock, transactions);
    if (result.birthCount > 0) {
      setBirthNotice(
        `Doğum algılandı: ${col.name} +${formatNumber(result.birthCount)} adet (0 ₺ maliyet) · Yeni ort. birim maliyet: ${formatColonyUnitCost(result.nextMetrics)}`
      );
    }
  };

  const handleDelete = async (id: string) => {
    await deleteColony(id);
    setConfirmDeleteId(null);
  };

  return (
    <div className="space-y-5">
      {/* Collapsible Summary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start">
        <CollapsibleKpiCard
          label="Kayıtlı Canlı Türü"
          value={`${colonies.length} tür`}
          footer={`${allGroups.length} tanımlı canlı grubu`}
        />
        <CollapsibleKpiCard
          label="Toplam Canlı Stoğu"
          value={`${formatNumber(totalStock)} adet`}
          footer="Tüm gruplardaki mevcut toplam"
        />
        <CollapsibleKpiCard
          label="Canlı Stok Maliyet Değeri"
          value={formatTRY(totalValue)}
          valueClassName="text-teal-700"
          footer="Ortalama birim maliyete göre (doğumlar 0 ₺)"
        />
      </div>

      {birthNotice && (
        <div
          role="status"
          className="px-4 py-2.5 bg-teal-50 border border-teal-200 rounded-xl flex items-center justify-between gap-3 text-xs text-teal-900"
        >
          <span>{birthNotice}</span>
          <button
            type="button"
            onClick={() => setBirthNotice(null)}
            aria-label="Bildirimi kapat"
            className="text-teal-700 hover:text-teal-900 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Toolbar: Dynamic Species Group Filter + Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto no-scrollbar max-w-full self-stretch md:self-start">
          <button
            type="button"
            onClick={() => setGroupFilter('ALL')}
            className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              groupFilter === 'ALL'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tüm Gruplar
          </button>
          {allGroups.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGroupFilter(g)}
              className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                groupFilter === g
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {g}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(formatInputTitleCase(e))}
            placeholder="Canlı adı veya grup ara..."
            className="w-full min-h-[42px] sm:min-h-0 pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-teal-600"
          />
        </div>
      </div>

      {/* Collapsible High-Density Livestock Table */}
      <CollapsibleCard
        title="Canlı Listesi"
        subtitle="Mevcut stok, doğumlara göre ortalama birim maliyet ve alış fiyatları"
        summary={`${filtered.length} tür`}
        noPadding
      >
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-slate-700">
              {colonies.length === 0
                ? 'Henüz kayıtlı canlı bulunmuyor.'
                : 'Seçili filtrelere uyan canlı bulunamadı.'}
            </p>
            {colonies.length === 0 && (
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Yeni Canlı Ekle</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Touch Cards */}
            <div className="sm:hidden divide-y divide-slate-100">
              {filtered.map((col) => {
                const costMetrics =
                  metricsByColonyId.get(col.id) ?? getColonyCostMetrics(col, transactions);
                const stockValue = col.currentCount * costMetrics.effectiveUnitCost;
                const unitCostColor =
                  costMetrics.status === 'profit'
                    ? 'text-emerald-600 font-semibold'
                    : costMetrics.status === 'cost'
                      ? 'text-rose-600 font-semibold'
                      : 'text-slate-600 font-medium';
                return (
                  <div key={col.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 text-sm">{col.name}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {col.genus}
                          {col.notes ? ` · ${col.notes}` : ''}
                        </div>
                      </div>
                      <div className="shrink-0">
                        {confirmDeleteId === col.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDelete(col.id)}
                              className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-white bg-rose-600 rounded-lg"
                            >
                              Sil
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-[36px] px-2.5 py-1.5 text-xs text-slate-600"
                            >
                              Vazgeç
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(col)}
                              aria-label="Canlıyı düzenle"
                              className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-500 active:bg-slate-100 rounded-lg border border-slate-200"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(col.id)}
                              aria-label="Canlıyı sil"
                              className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-400 active:bg-rose-50 active:text-rose-700 rounded-lg border border-slate-200"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-1">
                      <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs flex-1">
                        <div>
                          <div className="text-slate-500">Alınan</div>
                          <div className="font-mono tabular-nums text-slate-700 font-medium mt-0.5">
                            {formatNumber(col.initialCount)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">Ort. Maliyet</div>
                          <div className={`font-mono tabular-nums mt-0.5 ${unitCostColor}`}>
                            {formatColonyUnitCost(costMetrics)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">Ort. Alış</div>
                          <div className="font-mono tabular-nums text-slate-700 font-medium mt-0.5">
                            ₺{formatNumber(col.avgBuyPrice, col.avgBuyPrice % 1 === 0 ? 0 : 2)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">Stok Değeri</div>
                          <div className="font-mono tabular-nums text-slate-900 font-semibold mt-0.5">
                            {formatTRY(stockValue)}
                          </div>
                        </div>
                      </div>

                      <div className="inline-flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleQuickAdjust(col, -1)}
                          aria-label="Stok azalt"
                          className="w-10 h-10 text-base font-medium text-slate-700 bg-slate-50 active:bg-slate-200 rounded-lg border border-slate-200 flex items-center justify-center"
                        >
                          −
                        </button>
                        <span className="font-mono tabular-nums font-semibold text-slate-900 min-w-[36px] text-center text-sm">
                          {formatNumber(col.currentCount)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleQuickAdjust(col, 1)}
                          aria-label="Doğum ekle (0 ₺ maliyet)"
                          title="Doğum ekle (+1 adet, 0 ₺ maliyet)"
                          className="w-10 h-10 text-base font-medium text-teal-800 bg-teal-50/70 active:bg-teal-100 rounded-lg border border-teal-200 flex items-center justify-center"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Canlı Adı · Grup</th>
                  <th className="py-3 px-3 font-medium text-right">Alınan Toplam</th>
                  <th className="py-3 px-3 font-medium text-right">Mevcut Stok</th>
                  <th className="py-3 px-3 font-medium text-right">Ort. Birim Maliyet</th>
                  <th className="py-3 px-3 font-medium text-right">Ort. Birim Alış</th>
                  <th className="py-3 px-3 font-medium text-right">Stok Değeri</th>
                  <th className="py-3 px-4 font-medium text-right">İşlemler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((col) => {
                  const costMetrics =
                    metricsByColonyId.get(col.id) ?? getColonyCostMetrics(col, transactions);
                  const stockValue = col.currentCount * costMetrics.effectiveUnitCost;
                  const unitCostColor =
                    costMetrics.status === 'profit'
                      ? 'font-semibold text-emerald-600'
                      : costMetrics.status === 'cost'
                        ? 'font-semibold text-rose-600'
                        : 'font-medium text-slate-600';
                  return (
                    <tr key={col.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{col.name}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {col.genus}
                          {col.notes ? ` · ${col.notes}` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                        {formatNumber(col.initialCount)} adet
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleQuickAdjust(col, -1)}
                            aria-label="Stok azalt"
                            className="w-6 h-6 text-xs text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200"
                          >
                            −
                          </button>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 w-10 text-center">
                            {formatNumber(col.currentCount)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleQuickAdjust(col, 1)}
                            aria-label="Doğum ekle (0 ₺ maliyet)"
                            title="Doğum ekle (+1 adet, 0 ₺ maliyet)"
                            className="w-6 h-6 text-xs text-teal-700 hover:text-teal-900 hover:bg-teal-50 rounded border border-teal-200"
                          >
                            +
                          </button>
                        </div>
                      </td>

                      <td
                        title={`(Toplam Alış ${formatTRY(costMetrics.totalBuyAmount)} − Toplam Satış ${formatTRY(costMetrics.totalSaleAmount)}) / ${formatNumber(col.currentCount)} adet`}
                        className={`py-3 px-3 text-right font-mono tabular-nums text-xs whitespace-nowrap ${unitCostColor}`}
                      >
                        {formatColonyUnitCost(costMetrics)}
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums text-xs font-medium text-slate-600 whitespace-nowrap">
                        ₺{formatNumber(col.avgBuyPrice, col.avgBuyPrice % 1 === 0 ? 0 : 2)}
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {formatTRY(stockValue)}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {confirmDeleteId === col.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDelete(col.id)}
                              className="px-2 py-1 text-xs font-medium text-white bg-rose-600 hover:bg-rose-700 rounded"
                            >
                              Sil
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900"
                            >
                              Vazgeç
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(col)}
                              aria-label="Canlıyı düzenle"
                              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(col.id)}
                              aria-label="Canlıyı sil"
                              className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-md"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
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

      {/* Add / Edit Livestock Modal — Mobile Bottom Sheet */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white border-t sm:border border-slate-200 rounded-t-2xl sm:rounded-xl max-w-xl w-full max-h-[92dvh] overflow-y-auto p-4 sm:p-6 pb-safe space-y-4 sm:space-y-5">
            <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto -mt-1 mb-1 sm:hidden" />
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                {editingColony ? 'Canlı Kaydını Düzenle' : 'Yeni Canlı Ekle'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Kapat"
                className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center text-slate-400 hover:text-slate-700 active:bg-slate-100 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveColony} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Canlı / Koloni Adı
                </label>
                <input
                  required
                  maxLength={80}
                  placeholder="Örn: Crystal Red PRL, Blue Dream, L144 Vatoz, Sulawesi Cardinal"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: formatInputTitleCase(e) })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className={`grid grid-cols-1 ${isCustomGroupMode ? 'sm:grid-cols-2' : ''} gap-3`}>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Canlı Grubu</label>
                  <select
                    value={isCustomGroupMode ? CUSTOM_GROUP_OPTION : form.genus}
                    onChange={(e) => handleGroupSelectChange(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
                  >
                    {allGroups.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                    <option value={CUSTOM_GROUP_OPTION}>+ Yeni Grup Tanımla...</option>
                  </select>
                </div>

                {isCustomGroupMode && (
                  <div>
                    <label className="block text-xs font-medium text-teal-800 mb-1">
                      Yeni Grup Adı
                    </label>
                    <input
                      required
                      autoFocus
                      maxLength={40}
                      value={customGroupName}
                      onChange={(e) => setCustomGroupName(formatInputTitleCase(e))}
                      placeholder="Örn: Sulawesi, Vatoz, Salyangoz, Kerevit"
                      className="w-full px-3 py-2 text-sm border border-teal-400 rounded-lg focus:outline-none focus:border-teal-700"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Alınan Toplam
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.initialCount}
                    onChange={(e) => setForm({ ...form, initialCount: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Mevcut Adet</label>
                  <input
                    type="number"
                    min={0}
                    value={form.currentCount}
                    onChange={(e) => setForm({ ...form, currentCount: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:border-teal-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Toplam Alış (₺)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={totalBuyCost}
                    onChange={(e) => setTotalBuyCost(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono font-semibold focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Ort. Birim Maliyet (Oto)
                  </label>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={formatColonyUnitCost(modalCostMetrics)}
                    className={`w-full px-3 py-2 text-sm border rounded-lg font-mono ${
                      modalCostMetrics.status === 'profit'
                        ? 'border-emerald-300 bg-emerald-50/70 text-emerald-700 font-semibold'
                        : modalCostMetrics.status === 'cost'
                          ? 'border-rose-300 bg-rose-50/70 text-rose-700 font-semibold'
                          : 'border-slate-200 bg-slate-50 text-slate-600 font-medium'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Ort. Birim Alış (Oto)
                  </label>
                  <input
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={`₺${formatNumber(
                      computedAvgBuyPrice,
                      computedAvgBuyPrice % 1 === 0 ? 0 : 2
                    )}`}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono bg-slate-50 text-slate-600"
                  />
                </div>
              </div>

              {detectedBirthCount > 0 && (
                <div className="px-3 py-2 bg-teal-50 border border-teal-200 rounded-lg text-xs text-teal-900">
                  Doğum algılandı: <strong>+{formatNumber(detectedBirthCount)} adet</strong> yeni
                  doğum <strong>0 ₺ maliyet</strong> ile eklenecek ve ortalama birim maliyet{' '}
                  <strong className="font-mono">{formatColonyUnitCost(modalCostMetrics)}</strong>{' '}
                  olarak güncellenecek.
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Notlar</label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: formatInputTitleCase(e) })}
                  placeholder="Damızlık kaynağı, hat bilgisi veya özel notlar..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-none px-4 py-2.5 sm:py-2 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 sm:bg-transparent rounded-xl sm:rounded-lg"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] sm:min-h-0 flex-[2] sm:flex-none px-5 py-2.5 sm:py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-xl sm:rounded-lg"
                >
                  {saving ? 'Kaydediliyor...' : editingColony ? 'Değişiklikleri Kaydet' : 'Canlı Ekle'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
