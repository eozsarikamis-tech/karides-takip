import React, { useEffect, useMemo, useState } from 'react';
import {
  type Colony,
  CONDITION_LABELS,
  DEMIRBAS_CATEGORIES,
  formatUnitShort,
  type InventoryCondition,
  type InventoryItem,
  isSmallMassUnit,
  SARF_UNIT_OPTIONS,
  type Transaction,
} from '../types';
import {
  adjustColonyStockWithBirthDetection,
  adjustInventoryQuantity,
  createInventoryItem,
  deleteInventoryItem,
  type InventoryItemInput,
  updateInventoryItem,
} from '../services/hatcheryService';
import {
  type ColonyCostMetrics,
  downloadCsv,
  formatColonyUnitCost,
  formatDateTR,
  formatNumber,
  formatTRY,
  formatUnitCost,
  getAllSarfCategories,
  getColonyCostMetrics,
  getInventoryItemCostMetrics,
  todayISO,
  type UnitCostMetrics,
} from '../utils/analytics';
import { formatInputTitleCase } from '../utils/textFormat';
import { CollapsibleCard, CollapsibleKpiCard } from './CollapsibleCard';
import { Download, Pencil, Search, Trash2, X } from 'lucide-react';

const CUSTOM_SARF_CATEGORY_OPTION = '__custom_sarf_category__';

type InventoryTab = 'canli' | 'sarf' | 'demirbas';

interface InventoryViewProps {
  uid: string;
  colonies: Colony[];
  inventory: InventoryItem[];
  transactions: Transaction[];
  autoOpenCreate: boolean;
  onConsumeAutoOpen: () => void;
  onGoToColonies: () => void;
}

const DEFAULT_SARF: InventoryItemInput = {
  itemType: 'sarf',
  category: '',
  name: '',
  quantity: 100,
  unit: 'Gr',
  minThreshold: 25,
  unitCost: 5,
  purchaseDate: todayISO(),
  lifespanMonths: 0,
  condition: 'active',
  notes: '',
};

const DEFAULT_DEMIRBAS: InventoryItemInput = {
  itemType: 'demirbas',
  category: DEMIRBAS_CATEGORIES[0],
  name: '',
  quantity: 1,
  unit: 'adet',
  minThreshold: 0,
  unitCost: 1500,
  purchaseDate: todayISO(),
  lifespanMonths: 36,
  condition: 'active',
  notes: '',
};

export function InventoryView({
  uid,
  colonies,
  inventory,
  transactions,
  autoOpenCreate,
  onConsumeAutoOpen,
  onGoToColonies,
}: InventoryViewProps) {
  const [activeTab, setActiveTab] = useState<InventoryTab>('canli');
  const [search, setSearch] = useState('');

  // Add/Edit inventory item modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [form, setForm] = useState<InventoryItemInput>(DEFAULT_SARF);
  const [isCustomSarfCategoryMode, setIsCustomSarfCategoryMode] = useState(false);
  const [customSarfCategoryName, setCustomSarfCategoryName] = useState('');
  const [totalCost, setTotalCost] = useState<number>(0);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const sarfItems = useMemo(() => inventory.filter((i) => i.itemType === 'sarf'), [inventory]);
  const demirbasItems = useMemo(() => inventory.filter((i) => i.itemType === 'demirbas'), [inventory]);
  const allSarfCategories = useMemo(() => getAllSarfCategories(inventory), [inventory]);

  const computedUnitCost =
    form.quantity > 0 && totalCost >= 0 ? Number((totalCost / form.quantity).toFixed(2)) : 0;

  useEffect(() => {
    if (autoOpenCreate) {
      setEditingItem(null);
      if (activeTab === 'demirbas') {
        setForm({ ...DEFAULT_DEMIRBAS, unitCost: 0, purchaseDate: todayISO() });
        setIsCustomSarfCategoryMode(false);
        setCustomSarfCategoryName('');
      } else {
        const firstCat = allSarfCategories[0] ?? '';
        setForm({ ...DEFAULT_SARF, category: firstCat, unitCost: 0, purchaseDate: todayISO() });
        setIsCustomSarfCategoryMode(allSarfCategories.length === 0);
        setCustomSarfCategoryName('');
      }
      setTotalCost(0);
      setModalOpen(true);
      onConsumeAutoOpen();
    }
  }, [autoOpenCreate, activeTab, allSarfCategories, onConsumeAutoOpen]);

  const metricsByColonyId = useMemo(() => {
    const map = new Map<string, ColonyCostMetrics>();
    for (const col of colonies) {
      map.set(col.id, getColonyCostMetrics(col, transactions));
    }
    return map;
  }, [colonies, transactions]);

  const metricsByInventoryId = useMemo(() => {
    const map = new Map<string, UnitCostMetrics>();
    for (const item of inventory) {
      map.set(item.id, getInventoryItemCostMetrics(item, transactions, inventory));
    }
    return map;
  }, [inventory, transactions]);

  const liveTotalCount = colonies.reduce((s, c) => s + c.currentCount, 0);
  const liveTotalValue = colonies.reduce(
    (s, c) => s + c.currentCount * (metricsByColonyId.get(c.id)?.effectiveUnitCost ?? 0),
    0
  );
  const sarfTotalValue = sarfItems.reduce(
    (s, i) => s + i.quantity * (metricsByInventoryId.get(i.id)?.effectiveUnitCost ?? 0),
    0
  );
  const sarfLowCount = sarfItems.filter((i) => i.quantity <= i.minThreshold).length;
  const demirbasTotalValue = demirbasItems.reduce(
    (s, i) => s + i.quantity * (metricsByInventoryId.get(i.id)?.effectiveUnitCost ?? 0),
    0
  );
  const monthlyDepreciation = demirbasItems.reduce((s, i) => {
    if (i.condition === 'retired' || i.lifespanMonths <= 0) return s;
    return s + (i.quantity * i.unitCost) / i.lifespanMonths;
  }, 0);
  const grandTotalValue = liveTotalValue + sarfTotalValue + demirbasTotalValue;

  const visibleColonies = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    return colonies
      .filter(
        (c) =>
          !q ||
          c.name.toLocaleLowerCase('tr-TR').includes(q) ||
          c.genus.toLocaleLowerCase('tr-TR').includes(q)
      )
      .sort((a, b) => a.genus.localeCompare(b.genus, 'tr') || a.name.localeCompare(b.name, 'tr'));
  }, [colonies, search]);

  const visibleItems = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    const list = activeTab === 'sarf' ? sarfItems : demirbasItems;
    return list
      .filter(
        (i) =>
          !q ||
          i.name.toLocaleLowerCase('tr-TR').includes(q) ||
          i.category.toLocaleLowerCase('tr-TR').includes(q) ||
          i.notes.toLocaleLowerCase('tr-TR').includes(q)
      )
      .sort((a, b) => a.category.localeCompare(b.category, 'tr') || a.name.localeCompare(b.name, 'tr'));
  }, [activeTab, sarfItems, demirbasItems, search]);

  const openEdit = (item: InventoryItem) => {
    setEditingItem(item);
    setForm({
      itemType: item.itemType,
      category: item.category,
      name: item.name,
      quantity: item.quantity,
      unit: item.itemType === 'sarf' ? formatUnitShort(item.unit) || 'Gr' : item.unit,
      minThreshold: item.minThreshold,
      unitCost: item.unitCost,
      purchaseDate: item.purchaseDate,
      lifespanMonths: item.lifespanMonths,
      condition: item.condition,
      notes: item.notes,
    });
    setIsCustomSarfCategoryMode(false);
    setCustomSarfCategoryName('');
    setTotalCost(Number((item.quantity * item.unitCost).toFixed(2)));
    setModalOpen(true);
  };

  const handleSarfCategoryChange = (value: string) => {
    if (value === CUSTOM_SARF_CATEGORY_OPTION) {
      setIsCustomSarfCategoryMode(true);
      setCustomSarfCategoryName('');
    } else {
      setIsCustomSarfCategoryMode(false);
      setCustomSarfCategoryName('');
      setForm((prev) => ({ ...prev, category: value }));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    const resolvedCategory =
      form.itemType === 'sarf'
        ? (isCustomSarfCategoryMode || allSarfCategories.length === 0
            ? customSarfCategoryName
            : form.category
          ).trim()
        : form.category.trim();
    if (!resolvedCategory) return;

    setSaving(true);
    try {
      const payload: InventoryItemInput = {
        ...form,
        category: resolvedCategory,
        unitCost: computedUnitCost,
      };
      if (editingItem) {
        await updateInventoryItem(editingItem.id, payload);
      } else {
        await createInventoryItem(uid, payload);
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStep = async (item: InventoryItem, delta: number) => {
    const step = isSmallMassUnit(item.unit) ? delta * 10 : delta;
    const nextQty = Math.max(0, Number((item.quantity + step).toFixed(2)));
    await adjustInventoryQuantity(item.id, nextQty);
  };

  const handleExportCsv = () => {
    const headers = [
      'Envanter Grubu',
      'Kategori / Tür',
      'Adı',
      'Miktar',
      'Birim',
      'Birim Değer (TL)',
      'Toplam Değer (TL)',
      'Durum',
    ];
    const liveRows = colonies.map((c) => {
      const m = metricsByColonyId.get(c.id) ?? getColonyCostMetrics(c, transactions);
      return [
        'Canlı',
        c.genus,
        c.name,
        c.currentCount,
        'adet',
        m.effectiveUnitCost,
        Math.round(c.currentCount * m.effectiveUnitCost),
        '—',
      ];
    });
    const itemRows = inventory.map((i) => {
      const m =
        metricsByInventoryId.get(i.id) ?? getInventoryItemCostMetrics(i, transactions, inventory);
      return [
        i.itemType === 'sarf' ? 'Sarf Malzeme' : 'Demirbaş',
        i.category,
        i.name,
        i.quantity,
        i.unit,
        m.effectiveUnitCost,
        Math.round(i.quantity * m.effectiveUnitCost),
        CONDITION_LABELS[i.condition],
      ];
    });
    downloadCsv(`KaridesHane_Tum_Envanter_${todayISO()}.csv`, headers, [...liveRows, ...itemRows]);
  };

  const sarfUnitOptions = useMemo(() => {
    const base: Array<{ value: string; label: string }> = SARF_UNIT_OPTIONS.map((u) => ({
      value: u.value,
      label: u.label,
    }));
    if (
      form.itemType === 'sarf' &&
      form.unit &&
      !base.some((u) => u.value === form.unit)
    ) {
      return [...base, { value: form.unit, label: formatUnitShort(form.unit) }];
    }
    return base;
  }, [form.itemType, form.unit]);

  return (
    <div className="space-y-5">
      {/* Unified 3-Part Inventory + Grand Total Summary Row (Collapsible) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5 sm:gap-4 items-start">
        <CollapsibleKpiCard
          label="Canlı Envanter Değeri"
          value={formatTRY(liveTotalValue)}
          footer={
            <span className="font-mono tabular-nums">
              {formatNumber(liveTotalCount)} adet · {colonies.length} tür
            </span>
          }
        />

        <CollapsibleKpiCard
          label="Sarf Malzeme Değeri"
          value={formatTRY(sarfTotalValue)}
          footer={
            <span>
              {sarfItems.length} kalem
              {sarfLowCount > 0 ? (
                <span className="text-amber-700 font-medium"> · {sarfLowCount} kritik stok</span>
              ) : (
                ' · Stoklar normal'
              )}
            </span>
          }
        />

        <CollapsibleKpiCard
          label="Demirbaş Ekipman Değeri"
          value={formatTRY(demirbasTotalValue)}
          footer={
            <span className="font-mono tabular-nums">
              {demirbasItems.length} kalem · {formatTRY(monthlyDepreciation)}/ay amort.
            </span>
          }
        />

        <CollapsibleKpiCard
          label="Toplam Envanter Değeri"
          value={formatTRY(grandTotalValue)}
          valueClassName="text-teal-700"
          footer="Canlı + Sarf + Demirbaş"
        />
      </div>

      {/* Toolbar: 3 Segmented Inventory Tabs + Search + Export */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-stretch sm:self-start">
          <button
            type="button"
            onClick={() => setActiveTab('canli')}
            className={`min-h-[40px] sm:min-h-0 px-2.5 sm:px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'canli'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span className="sm:hidden">Canlı ({colonies.length})</span>
            <span className="hidden sm:inline">Canlı Envanteri ({colonies.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sarf')}
            className={`min-h-[40px] sm:min-h-0 px-2.5 sm:px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'sarf'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span className="sm:hidden">Sarf ({sarfItems.length})</span>
            <span className="hidden sm:inline">Sarf Malzemeler ({sarfItems.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('demirbas')}
            className={`min-h-[40px] sm:min-h-0 px-2.5 sm:px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeTab === 'demirbas'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Demirbaş ({demirbasItems.length})
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-60">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(formatInputTitleCase(e))}
              placeholder="Envanterde ara..."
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
            <span className="hidden sm:inline">Tümünü CSV İndir</span>
          </button>
        </div>
      </div>

      {/* Tab 1: Canlı Envanteri */}
      {activeTab === 'canli' && (
        <CollapsibleCard
          title="Canlı Envanteri"
          subtitle="Tüm canlı gruplarındaki stok adedi, ortalama birim maliyet ve alış fiyatları"
          summary={`${visibleColonies.length} tür · ${formatTRY(liveTotalValue)}`}
          noPadding
        >
          {visibleColonies.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm text-slate-500">Kayıtlı canlı stoğu bulunmuyor.</p>
              <button
                type="button"
                onClick={onGoToColonies}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Canlılar Sekmesine Git
              </button>
            </div>
          ) : (
            <>
              {/* Mobile Live Stock Cards */}
              <div className="sm:hidden divide-y divide-slate-100">
                {visibleColonies.map((col) => {
                  const costMetrics =
                    metricsByColonyId.get(col.id) ?? getColonyCostMetrics(col, transactions);
                  const unitCostColor =
                    costMetrics.status === 'profit'
                      ? 'text-emerald-600 font-semibold'
                      : costMetrics.status === 'cost'
                        ? 'text-rose-600 font-semibold'
                        : 'text-slate-600 font-medium';
                  return (
                    <div key={col.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900 truncate">
                            {col.name}
                          </div>
                          <div className="text-xs text-slate-500">{col.genus}</div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                            {formatTRY(col.currentCount * costMetrics.effectiveUnitCost)}
                          </div>
                          <div className="text-[11px] font-mono tabular-nums text-slate-500">
                            <span className={unitCostColor}>
                              Maliyet {formatColonyUnitCost(costMetrics)}
                            </span>
                            {' · '}Alış ₺
                            {formatNumber(col.avgBuyPrice, col.avgBuyPrice % 1 === 0 ? 0 : 2)}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-xs text-slate-500 font-mono tabular-nums">
                          Alınan: {formatNumber(col.initialCount)} adet
                        </span>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => adjustColonyStockWithBirthDetection(col, -1, transactions)}
                            aria-label="Canlı azalt"
                            className="w-10 h-10 text-base font-medium text-slate-700 bg-slate-50 active:bg-slate-200 rounded-lg border border-slate-200 flex items-center justify-center"
                          >
                            −
                          </button>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 min-w-[38px] text-center text-sm">
                            {formatNumber(col.currentCount)}
                          </span>
                          <button
                            type="button"
                            onClick={() => adjustColonyStockWithBirthDetection(col, 1, transactions)}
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

              {/* Desktop Live Stock Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                      <th className="py-3 px-4 font-medium">Canlı Adı</th>
                      <th className="py-3 px-3 font-medium">Tür Grubu</th>
                      <th className="py-3 px-3 font-medium text-right">Alınan Toplam</th>
                      <th className="py-3 px-3 font-medium text-right">Mevcut Stok</th>
                      <th className="py-3 px-3 font-medium text-right">Ort. Birim Maliyet</th>
                      <th className="py-3 px-3 font-medium text-right">Ort. Birim Alış</th>
                      <th className="py-3 px-4 font-medium text-right">Stok Değeri</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleColonies.map((col) => {
                      const costMetrics =
                        metricsByColonyId.get(col.id) ?? getColonyCostMetrics(col, transactions);
                      const unitCostColor =
                        costMetrics.status === 'profit'
                          ? 'font-semibold text-emerald-600'
                          : costMetrics.status === 'cost'
                            ? 'font-semibold text-rose-600'
                            : 'font-medium text-slate-600';
                      return (
                        <tr key={col.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <span className="font-medium text-slate-900">{col.name}</span>
                          </td>
                          <td className="py-3 px-3 text-xs text-slate-600 whitespace-nowrap">
                            {col.genus}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-600">
                            {formatNumber(col.initialCount)} adet
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => adjustColonyStockWithBirthDetection(col, -1, transactions)}
                                aria-label="Canlı azalt"
                                className="w-6 h-6 text-xs text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200"
                              >
                                −
                              </button>
                              <span className="font-mono tabular-nums font-semibold text-slate-900 min-w-[44px] text-center">
                                {formatNumber(col.currentCount)}
                              </span>
                              <button
                                type="button"
                                onClick={() => adjustColonyStockWithBirthDetection(col, 1, transactions)}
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
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-600">
                            ₺{formatNumber(col.avgBuyPrice, col.avgBuyPrice % 1 === 0 ? 0 : 2)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {formatTRY(col.currentCount * costMetrics.effectiveUnitCost)}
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

      {/* Tab 2 & 3: Sarf Malzemeler & Demirbaşlar */}
      {(activeTab === 'sarf' || activeTab === 'demirbas') && (
        <CollapsibleCard
          title={activeTab === 'sarf' ? 'Sarf Malzemeler' : 'Demirbaş Ekipmanlar'}
          subtitle={
            activeTab === 'sarf'
              ? 'Yem, mineral, aktif toprak ve stok eşiği takibi'
              : 'Akvaryum, RO, filtre, aydınlatma ve amortisman takibi'
          }
          summary={
            activeTab === 'sarf'
              ? `${visibleItems.length} kalem · ${formatTRY(sarfTotalValue)}`
              : `${visibleItems.length} kalem · ${formatTRY(demirbasTotalValue)}`
          }
          noPadding
        >
          {visibleItems.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              {activeTab === 'sarf'
                ? 'Kayıtlı sarf malzeme bulunmuyor. Yem, mineral veya aktif toprak ekleyebilirsiniz.'
                : 'Kayıtlı demirbaş bulunmuyor. Tank, RO cihazı, filtre veya aydınlatma ekleyebilirsiniz.'}
            </div>
          ) : (
            <>
              {/* Mobile Sarf / Demirbaş Cards */}
              <div className="sm:hidden divide-y divide-slate-100">
                {visibleItems.map((item) => {
                  const isLow = item.itemType === 'sarf' && item.quantity <= item.minThreshold;
                  const costMetrics =
                    metricsByInventoryId.get(item.id) ??
                    getInventoryItemCostMetrics(item, transactions, inventory);
                  const totalVal = item.quantity * costMetrics.effectiveUnitCost;
                  const purchaseVal = item.quantity * item.unitCost;
                  const unitCostColor =
                    costMetrics.status === 'profit'
                      ? 'text-emerald-600 font-semibold'
                      : costMetrics.status === 'cost'
                        ? 'text-rose-600 font-semibold'
                        : 'text-slate-600 font-medium';
                  const monthlyDep =
                    item.itemType === 'demirbas' && item.lifespanMonths > 0
                      ? purchaseVal / item.lifespanMonths
                      : 0;
                  return (
                    <div key={item.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-sm text-slate-900">{item.name}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {item.category} · {formatDateTR(item.purchaseDate)}
                            {item.notes ? ` · ${item.notes}` : ''}
                          </div>
                        </div>
                        <div className="shrink-0">
                          {confirmDeleteId === item.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteInventoryItem(item.id);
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
                                onClick={() => openEdit(item)}
                                aria-label="Envanteri düzenle"
                                className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-500 active:bg-slate-100 rounded-lg border border-slate-200"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(item.id)}
                                aria-label="Envanteri sil"
                                className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-400 active:bg-rose-50 active:text-rose-700 rounded-lg border border-slate-200"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="space-y-0.5 text-xs">
                          <div className="font-mono tabular-nums font-semibold text-slate-900">
                            {formatTRY(totalVal)}
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-slate-500">
                            <span className={unitCostColor}>
                              Maliyet {formatUnitCost(costMetrics)}/{formatUnitShort(item.unit)}
                            </span>
                            {' · '}Alış ₺
                            {formatNumber(item.unitCost, item.unitCost % 1 === 0 ? 0 : 2)}
                          </div>
                          {item.itemType === 'sarf' ? (
                            <div className={isLow ? 'text-amber-700 font-medium' : 'text-emerald-700'}>
                              {isLow ? 'Kritik' : 'Yeterli'} · Eşik {item.minThreshold}{' '}
                              {formatUnitShort(item.unit)}
                            </div>
                          ) : (
                            <div className="text-slate-600">
                              {CONDITION_LABELS[item.condition]}
                              {monthlyDep > 0 ? ` · ${formatTRY(monthlyDep)}/ay` : ''}
                            </div>
                          )}
                        </div>

                        {item.itemType === 'sarf' ? (
                          <div className="inline-flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleQuickStep(item, -1)}
                              aria-label="Miktar azalt"
                              className="w-10 h-10 text-base font-medium text-slate-700 bg-slate-50 active:bg-slate-200 rounded-lg border border-slate-200 flex items-center justify-center"
                            >
                              −
                            </button>
                            <span
                              className={`font-mono tabular-nums font-semibold min-w-[54px] text-center text-xs ${
                                isLow ? 'text-amber-700' : 'text-slate-900'
                              }`}
                            >
                              {formatNumber(item.quantity)} {formatUnitShort(item.unit)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleQuickStep(item, 1)}
                              aria-label="Miktar artır"
                              className="w-10 h-10 text-base font-medium text-slate-700 bg-slate-50 active:bg-slate-200 rounded-lg border border-slate-200 flex items-center justify-center"
                            >
                              +
                            </button>
                          </div>
                        ) : (
                          <span className="font-mono tabular-nums font-semibold text-slate-900 text-sm shrink-0">
                            {formatNumber(item.quantity)} {formatUnitShort(item.unit)}
                          </span>
                        )}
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
                    <th className="py-3 px-4 font-medium">Malzeme · Kategori</th>
                    <th className="py-3 px-3 font-medium text-right">Mevcut Miktar</th>
                    <th className="py-3 px-3 font-medium">
                      {activeTab === 'sarf' ? 'Stok Durumu' : 'Ekipman Durumu'}
                    </th>
                    <th className="py-3 px-3 font-medium text-right">Ort. Birim Maliyet</th>
                    <th className="py-3 px-3 font-medium text-right">Ort. Birim Alış</th>
                    <th className="py-3 px-3 font-medium text-right">Toplam Değer</th>
                    <th className="py-3 px-3 font-medium">Alım Tarihi</th>
                    <th className="py-3 px-4 font-medium text-right">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleItems.map((item) => {
                    const isLow = item.itemType === 'sarf' && item.quantity <= item.minThreshold;
                    const costMetrics =
                      metricsByInventoryId.get(item.id) ??
                      getInventoryItemCostMetrics(item, transactions, inventory);
                    const totalVal = item.quantity * costMetrics.effectiveUnitCost;
                    const purchaseVal = item.quantity * item.unitCost;
                    const unitCostColor =
                      costMetrics.status === 'profit'
                        ? 'font-semibold text-emerald-600'
                        : costMetrics.status === 'cost'
                          ? 'font-semibold text-rose-600'
                          : 'font-medium text-slate-600';
                    const monthlyDep =
                      item.itemType === 'demirbas' && item.lifespanMonths > 0
                        ? purchaseVal / item.lifespanMonths
                        : 0;

                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{item.name}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {item.category}
                            {item.notes ? ` · ${item.notes}` : ''}
                          </div>
                        </td>

                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          {item.itemType === 'sarf' ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleQuickStep(item, -1)}
                                aria-label="Miktar azalt"
                                className="w-6 h-6 text-xs text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200"
                              >
                                −
                              </button>
                              <span
                                className={`font-mono tabular-nums font-semibold min-w-[60px] text-center ${
                                  isLow ? 'text-amber-700' : 'text-slate-900'
                                }`}
                              >
                                {formatNumber(item.quantity)} {formatUnitShort(item.unit)}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleQuickStep(item, 1)}
                                aria-label="Miktar artır"
                                className="w-6 h-6 text-xs text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded border border-slate-200"
                              >
                                +
                              </button>
                            </div>
                          ) : (
                            <span className="font-mono tabular-nums font-semibold text-slate-900">
                              {formatNumber(item.quantity)} {formatUnitShort(item.unit)}
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3 text-xs whitespace-nowrap">
                          {item.itemType === 'sarf' ? (
                            isLow ? (
                              <span className="text-amber-700 font-medium">
                                Kritik · Eşik {item.minThreshold} {formatUnitShort(item.unit)}
                              </span>
                            ) : (
                              <span className="text-emerald-700">
                                Yeterli · Eşik {item.minThreshold} {formatUnitShort(item.unit)}
                              </span>
                            )
                          ) : (
                            <div>
                              <span
                                className={
                                  item.condition === 'active'
                                    ? 'text-emerald-700 font-medium'
                                    : item.condition === 'maintenance'
                                    ? 'text-amber-700 font-medium'
                                    : item.condition === 'retired'
                                    ? 'text-rose-700 font-medium'
                                    : 'text-slate-600'
                                }
                              >
                                {CONDITION_LABELS[item.condition]}
                              </span>
                              {monthlyDep > 0 && (
                                <div className="text-slate-400 font-mono tabular-nums mt-0.5">
                                  {formatTRY(monthlyDep)}/ay · {item.lifespanMonths} ay
                                </div>
                              )}
                            </div>
                          )}
                        </td>

                        <td
                          title={`(Toplam Alış ${formatTRY(costMetrics.totalBuyAmount)} − Toplam Satış ${formatTRY(costMetrics.totalSaleAmount)}) / ${formatNumber(item.quantity)} ${item.unit}`}
                          className={`py-3 px-3 text-right font-mono tabular-nums text-xs whitespace-nowrap ${unitCostColor}`}
                        >
                          {formatUnitCost(costMetrics)}
                        </td>

                        <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                          ₺{formatNumber(item.unitCost, item.unitCost % 1 === 0 ? 0 : 2)}
                        </td>

                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {formatTRY(totalVal)}
                        </td>

                        <td className="py-3 px-3 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                          {formatDateTR(item.purchaseDate)}
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {confirmDeleteId === item.id ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteInventoryItem(item.id);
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
                                onClick={() => openEdit(item)}
                                aria-label="Envanteri düzenle"
                                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(item.id)}
                                aria-label="Envanteri sil"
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
      )}

      {/* Add / Edit Inventory Modal — Mobile Bottom Sheet */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white border-t sm:border border-slate-200 rounded-t-2xl sm:rounded-xl max-w-lg w-full max-h-[92dvh] overflow-y-auto p-4 sm:p-6 pb-safe space-y-4">
            <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto -mt-1 mb-1 sm:hidden" />
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                {editingItem ? 'Envanter Kalemini Düzenle' : 'Yeni Sarf / Demirbaş Ekle'}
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

            {!editingItem && (
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    const firstCat = allSarfCategories[0] ?? '';
                    setForm({
                      ...DEFAULT_SARF,
                      category: firstCat,
                      unitCost: 0,
                      purchaseDate: todayISO(),
                    });
                    setIsCustomSarfCategoryMode(allSarfCategories.length === 0);
                    setCustomSarfCategoryName('');
                    setTotalCost(0);
                  }}
                  className={`py-1.5 text-xs font-medium rounded-md ${
                    form.itemType === 'sarf' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Sarf Malzeme
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setForm({ ...DEFAULT_DEMIRBAS, unitCost: 0, purchaseDate: todayISO() });
                    setIsCustomSarfCategoryMode(false);
                    setCustomSarfCategoryName('');
                    setTotalCost(0);
                  }}
                  className={`py-1.5 text-xs font-medium rounded-md ${
                    form.itemType === 'demirbas'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Demirbaş Ekipman
                </button>
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {form.itemType === 'sarf' ? 'Sarf Kategorisi' : 'Kategori'}
                  </label>
                  {form.itemType === 'sarf' ? (
                    <select
                      value={
                        isCustomSarfCategoryMode || allSarfCategories.length === 0
                          ? CUSTOM_SARF_CATEGORY_OPTION
                          : form.category
                      }
                      onChange={(e) => handleSarfCategoryChange(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
                    >
                      {allSarfCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                      <option value={CUSTOM_SARF_CATEGORY_OPTION}>+ Diğer Sarf</option>
                    </select>
                  ) : (
                    <select
                      value={form.category}
                      onChange={(e) => setForm({ ...form, category: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      {DEMIRBAS_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Alım Tarihi</label>
                  <input
                    type="date"
                    required
                    value={form.purchaseDate}
                    onChange={(e) => setForm({ ...form, purchaseDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              {form.itemType === 'sarf' &&
                (isCustomSarfCategoryMode || allSarfCategories.length === 0) && (
                  <div>
                    <label className="block text-xs font-medium text-teal-800 mb-1">
                      Yeni Sarf Kategorisi Adı
                    </label>
                    <input
                      required
                      autoFocus
                      maxLength={40}
                      value={customSarfCategoryName}
                      onChange={(e) => setCustomSarfCategoryName(formatInputTitleCase(e))}
                      placeholder="Örn: Yem, Mineral, Aktif Toprak, Paketleme"
                      className="w-full px-3 py-2 text-sm border border-teal-400 rounded-lg focus:outline-none focus:border-teal-700"
                    />
                  </div>
                )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Ürün / Ekipman Adı</label>
                <input
                  required
                  maxLength={80}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: formatInputTitleCase(e) })}
                  placeholder={
                    form.itemType === 'sarf'
                      ? 'Örn: SaltyShrimp GH+ 230g, ADA Amazonia 9L'
                      : 'Örn: 5 Aşamalı RO Cihazı, Hailea Hava Motoru'
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Miktar {form.unit ? `(${formatUnitShort(form.unit)})` : ''}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    required
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {form.itemType === 'sarf' ? 'Miktar Birimi' : 'Birim'}
                  </label>
                  {form.itemType === 'sarf' ? (
                    <select
                      value={form.unit}
                      onChange={(e) => setForm({ ...form, unit: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
                    >
                      {sarfUnitOptions.map((u) => (
                        <option key={u.value} value={u.value}>
                          {u.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      required
                      maxLength={20}
                      value={form.unit}
                      onChange={(e) => setForm({ ...form, unit: formatInputTitleCase(e) })}
                      placeholder="Adet"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Toplam Fiyat (₺)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    required
                    value={totalCost}
                    onChange={(e) => setTotalCost(Number(e.target.value))}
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
                      computedUnitCost,
                      computedUnitCost % 1 === 0 ? 0 : 2
                    )}`}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-slate-50 text-slate-600"
                  />
                </div>
              </div>

              {form.itemType === 'sarf' ? (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kritik Stok Eşiği ({formatUnitShort(form.unit)})
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.minThreshold}
                    onChange={(e) => setForm({ ...form, minThreshold: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Kullanım Ömrü (Ay)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={600}
                      value={form.lifespanMonths}
                      onChange={(e) => setForm({ ...form, lifespanMonths: Number(e.target.value) })}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Durum</label>
                    <select
                      value={form.condition}
                      onChange={(e) =>
                        setForm({ ...form, condition: e.target.value as InventoryCondition })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="active">Kullanımda</option>
                      <option value="spare">Yedek</option>
                      <option value="maintenance">Bakımda</option>
                      <option value="retired">Kullanım Dışı</option>
                    </select>
                  </div>
                </div>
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
                  onClick={() => setModalOpen(false)}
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
