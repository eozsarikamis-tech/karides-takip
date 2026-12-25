import React, { useMemo, useState } from 'react';
import {
  type Colony,
  formatUnitShort,
  type InventoryItem,
  isSmallMassUnit,
  type PurchaseShortcut,
  SARF_UNIT_OPTIONS,
  type SarfUnit,
  SHIPPING_METHOD_OPTIONS,
  type ShippingMethod,
  type Transaction,
  type TransactionType,
} from '../types';
import {
  adjustInventoryQuantity,
  createColony,
  createInventoryItem,
  createTransaction,
  quickUpdateColonyCount,
  updateColony,
  updateInventoryItem,
} from '../services/hatcheryService';
import {
  findHeaterPackInventoryItem,
  findStraforInventoryItem,
  formatNumber,
  formatTRY,
  getAllSarfCategories,
  getAllSpeciesGroups,
  getColonyCostMetrics,
  getInventoryItemCostMetrics,
  todayISO,
} from '../utils/analytics';
import { formatInputTitleCase } from '../utils/textFormat';
import { PurchaseSourceField } from './PurchaseSourceField';
import { X } from 'lucide-react';

export type TradeModalMode = 'buy' | 'sale';

interface TradeModalProps {
  mode: TradeModalMode;
  uid: string;
  colonies: Colony[];
  inventory: InventoryItem[];
  transactions: Transaction[];
  purchaseShortcuts: PurchaseShortcut[];
  onClose: () => void;
}

const CUSTOM_GROUP_OPTION = '__custom__';
const CUSTOM_SARF_CATEGORY_OPTION = '__custom_sarf_category__';

const SALE_OPTIONS: Array<{ value: TransactionType; label: string }> = [
  { value: 'sale_livestock', label: 'Canlı Satışı' },
  { value: 'sale_consumable', label: 'Sarf Satışı' },
];

const BUY_OPTIONS: Array<{ value: TransactionType; label: string }> = [
  { value: 'buy_livestock', label: 'Canlı Alımı' },
  { value: 'buy_consumable', label: 'Sarf Alımı' },
  { value: 'buy_equipment', label: 'Demirbaş' },
  { value: 'operating_expense', label: 'İşletme Gideri' },
];

export function TradeModal({
  mode,
  uid,
  colonies,
  inventory,
  transactions,
  purchaseShortcuts,
  onClose,
}: TradeModalProps) {
  const sarfItems = useMemo(() => inventory.filter((i) => i.itemType === 'sarf'), [inventory]);
  const allGroups = useMemo(() => getAllSpeciesGroups(colonies), [colonies]);
  const allSarfCategories = useMemo(() => getAllSarfCategories(inventory), [inventory]);

  const initialTxType: TransactionType = mode === 'sale' ? 'sale_livestock' : 'buy_livestock';
  const firstCol = colonies[0] ?? null;

  const [txType, setTxType] = useState<TransactionType>(initialTxType);
  const [colonyId, setColonyId] = useState<string>(firstCol?.id ?? '');
  const [inventoryItemId, setInventoryItemId] = useState<string>(sarfItems[0]?.id ?? '');

  // Species group & custom group support (for buying a brand new species)
  const [genus, setGenus] = useState<string>(firstCol?.genus ?? 'Caridina');
  const [isCustomGroupMode, setIsCustomGroupMode] = useState(false);
  const [customGroupName, setCustomGroupName] = useState('');

  // Manual consumable unit & dynamic category (for buying an unregistered sarf item)
  const [manualSarfUnit, setManualSarfUnit] = useState<SarfUnit>('Gr');
  const [manualSarfCategory, setManualSarfCategory] = useState<string>(allSarfCategories[0] ?? '');
  const [isCustomSarfCategoryMode, setIsCustomSarfCategoryMode] = useState<boolean>(
    allSarfCategories.length === 0
  );
  const [customSarfCategoryName, setCustomSarfCategoryName] = useState<string>('');

  const [itemLabel, setItemLabel] = useState<string>(firstCol?.name ?? '');
  const [quantity, setQuantity] = useState<number>(
    mode === 'sale' && firstCol ? Math.min(10, Math.max(1, firstCol.currentCount)) : 10
  );
  const [totalAmount, setTotalAmount] = useState<number>(0);
  const [date, setDate] = useState<string>(todayISO());
  const [counterparty, setCounterparty] = useState<string>('');
  const [purchaseSource, setPurchaseSource] = useState<string>('');
  const [shippingMethod, setShippingMethod] = useState<ShippingMethod>(
    mode === 'sale' ? 'elden' : ''
  );

  const defaultStraforItem = useMemo(() => findStraforInventoryItem(inventory), [inventory]);
  const defaultHeaterItem = useMemo(() => findHeaterPackInventoryItem(inventory), [inventory]);

  const [shippingFee, setShippingFee] = useState<number>(0);
  const [shippingFeeCollected, setShippingFeeCollected] = useState<number>(0);
  const [straforItemId, setStraforItemId] = useState<string>(defaultStraforItem?.id ?? '');
  const [straforUnitCost, setStraforUnitCost] = useState<number>(
    defaultStraforItem?.unitCost ?? 0
  );
  const [heaterItemId, setHeaterItemId] = useState<string>(defaultHeaterItem?.id ?? '');
  const [heaterUnitCost, setHeaterUnitCost] = useState<number>(
    defaultHeaterItem?.unitCost ?? 0
  );

  const [notes, setNotes] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const selectedColony = colonies.find((c) => c.id === colonyId) ?? null;
  const selectedSarf = sarfItems.find((i) => i.id === inventoryItemId) ?? null;
  const selectedStraforItem = sarfItems.find((i) => i.id === straforItemId) ?? null;
  const selectedHeaterItem = sarfItems.find((i) => i.id === heaterItemId) ?? null;

  const isLivestock = txType === 'sale_livestock' || txType === 'buy_livestock';
  const isConsumable = txType === 'sale_consumable' || txType === 'buy_consumable';
  const isBuyingNewSpecies = mode === 'buy' && txType === 'buy_livestock' && !colonyId;
  const isBuyingNewSarf = mode === 'buy' && txType === 'buy_consumable' && !inventoryItemId;

  const isKargoMethod =
    mode === 'sale' &&
    (shippingMethod === 'kargo' ||
      shippingMethod === 'kargo_strafor' ||
      shippingMethod === 'kargo_strafor_isitici');
  const needsStrafor =
    mode === 'sale' &&
    (shippingMethod === 'kargo_strafor' || shippingMethod === 'kargo_strafor_isitici');
  const needsHeater = mode === 'sale' && shippingMethod === 'kargo_strafor_isitici';

  const effectiveShippingFee = isKargoMethod ? Math.max(0, Number(shippingFee) || 0) : 0;
  const effectiveShippingCollected = isKargoMethod
    ? Math.max(0, Number(shippingFeeCollected) || 0)
    : 0;
  const effectiveStraforCost = needsStrafor ? Math.max(0, Number(straforUnitCost) || 0) : 0;
  const effectiveHeaterCost = needsHeater ? Math.max(0, Number(heaterUnitCost) || 0) : 0;
  const effectivePackagingCost = Number((effectiveStraforCost + effectiveHeaterCost).toFixed(2));
  const totalShippingCost = Number((effectiveShippingFee + effectivePackagingCost).toFixed(2));

  const productUnitCost =
    mode === 'sale'
      ? txType === 'sale_livestock'
        ? selectedColony
          ? Math.max(0, getColonyCostMetrics(selectedColony, transactions).effectiveUnitCost)
          : 0
        : txType === 'sale_consumable'
          ? selectedSarf
            ? Math.max(
                0,
                getInventoryItemCostMetrics(selectedSarf, transactions, inventory).effectiveUnitCost
              )
            : 0
          : 0
      : 0;
  const productCostTotal = Number((Math.max(0, Number(quantity) || 0) * productUnitCost).toFixed(2));
  const estimatedSaleProfit = Number(
    (
      Math.max(0, Number(totalAmount) || 0) +
      effectiveShippingCollected -
      productCostTotal -
      totalShippingCost
    ).toFixed(2)
  );

  const computedUnitPrice =
    quantity > 0 && totalAmount >= 0 ? Number((totalAmount / quantity).toFixed(2)) : 0;

  const saleUnavailable =
    mode === 'sale' &&
    ((txType === 'sale_livestock' && colonies.length === 0) ||
      (txType === 'sale_consumable' && sarfItems.length === 0));

  const handleShippingMethodChange = (nextMethod: Exclude<ShippingMethod, ''>) => {
    setShippingMethod(nextMethod);
    if (nextMethod === 'elden') {
      setShippingFee(0);
      setShippingFeeCollected(0);
    }
    if (
      (nextMethod === 'kargo_strafor' || nextMethod === 'kargo_strafor_isitici') &&
      !straforItemId &&
      straforUnitCost === 0 &&
      defaultStraforItem
    ) {
      setStraforItemId(defaultStraforItem.id);
      setStraforUnitCost(defaultStraforItem.unitCost);
    }
    if (
      nextMethod === 'kargo_strafor_isitici' &&
      !heaterItemId &&
      heaterUnitCost === 0 &&
      defaultHeaterItem
    ) {
      setHeaterItemId(defaultHeaterItem.id);
      setHeaterUnitCost(defaultHeaterItem.unitCost);
    }
  };

  const handleStraforItemSelect = (nextId: string) => {
    setStraforItemId(nextId);
    const item = sarfItems.find((i) => i.id === nextId);
    if (item) {
      setStraforUnitCost(item.unitCost);
    }
  };

  const handleHeaterItemSelect = (nextId: string) => {
    setHeaterItemId(nextId);
    const item = sarfItems.find((i) => i.id === nextId);
    if (item) {
      setHeaterUnitCost(item.unitCost);
    }
  };

  const handleTxTypeChange = (nextType: TransactionType) => {
    setTxType(nextType);
    setIsCustomGroupMode(false);
    setCustomGroupName('');

    if (nextType === 'sale_livestock' || nextType === 'buy_livestock') {
      const col = colonies.find((c) => c.id === colonyId) ?? colonies[0] ?? null;
      const nextColId = col?.id ?? '';
      const q =
        nextType === 'sale_livestock' && col ? Math.min(10, Math.max(1, col.currentCount)) : 10;
      setColonyId(nextColId);
      setGenus(col?.genus ?? 'Caridina');
      setItemLabel(col?.name ?? '');
      setQuantity(q);
      setTotalAmount(0);
    } else if (nextType === 'sale_consumable' || nextType === 'buy_consumable') {
      const item = sarfItems.find((i) => i.id === inventoryItemId) ?? sarfItems[0] ?? null;
      const nextItemId = item?.id ?? '';
      const q = item
        ? isSmallMassUnit(item.unit)
          ? nextType === 'sale_consumable'
            ? Math.min(20, Math.max(1, item.quantity))
            : 100
          : 1
        : isSmallMassUnit(manualSarfUnit)
          ? 100
          : 1;
      setInventoryItemId(nextItemId);
      setColonyId('');
      setGenus('Genel');
      setItemLabel(item?.name ?? '');
      if (!nextItemId && nextType === 'buy_consumable') {
        if (allSarfCategories.length > 0) {
          setManualSarfCategory(allSarfCategories[0]);
          setIsCustomSarfCategoryMode(false);
        } else {
          setManualSarfCategory('');
          setIsCustomSarfCategoryMode(true);
        }
        setCustomSarfCategoryName('');
      } else {
        setIsCustomSarfCategoryMode(false);
        setCustomSarfCategoryName('');
      }
      setQuantity(q);
      setTotalAmount(0);
    } else {
      setColonyId('');
      setInventoryItemId('');
      setGenus('Genel');
      setItemLabel('');
      setQuantity(1);
      setTotalAmount(0);
    }
  };

  const handleColonyChange = (nextColId: string) => {
    setColonyId(nextColId);
    setIsCustomGroupMode(false);
    setCustomGroupName('');

    if (!nextColId) {
      // Switching to "Listeden bağımsız (Yeni tür ekle)" in buy mode
      setItemLabel('');
      setGenus(allGroups[0] ?? 'Caridina');
      setQuantity(10);
      setTotalAmount(0);
      return;
    }

    const col = colonies.find((c) => c.id === nextColId);
    if (!col) return;
    const q =
      txType === 'sale_livestock'
        ? Math.min(quantity || 10, Math.max(1, col.currentCount))
        : quantity || 10;
    setItemLabel(col.name);
    setGenus(col.genus);
    setQuantity(q);
    setTotalAmount(0);
  };

  const handleGroupChange = (value: string) => {
    if (value === CUSTOM_GROUP_OPTION) {
      setIsCustomGroupMode(true);
      setCustomGroupName('');
    } else {
      setIsCustomGroupMode(false);
      setCustomGroupName('');
      setGenus(value);
    }
  };

  const handleSarfCategoryChange = (value: string) => {
    if (value === CUSTOM_SARF_CATEGORY_OPTION) {
      setIsCustomSarfCategoryMode(true);
      setCustomSarfCategoryName('');
    } else {
      setIsCustomSarfCategoryMode(false);
      setCustomSarfCategoryName('');
      setManualSarfCategory(value);
    }
  };

  const handleSarfChange = (nextItemId: string) => {
    setInventoryItemId(nextItemId);
    if (!nextItemId) {
      // Switching to "Envanter dışı (manuel giriş)" in buy mode
      setItemLabel('');
      setManualSarfUnit('Gr');
      if (allSarfCategories.length > 0) {
        setManualSarfCategory(allSarfCategories[0]);
        setIsCustomSarfCategoryMode(false);
      } else {
        setManualSarfCategory('');
        setIsCustomSarfCategoryMode(true);
      }
      setCustomSarfCategoryName('');
      setQuantity(100);
      setTotalAmount(0);
      return;
    }

    setIsCustomSarfCategoryMode(false);
    setCustomSarfCategoryName('');
    const item = sarfItems.find((i) => i.id === nextItemId);
    if (!item) return;
    setItemLabel(item.name);
    setTotalAmount(0);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saleUnavailable) return;

    // Enforce: never allow selling undefined livestock or consumable
    if (mode === 'sale') {
      if (txType === 'sale_livestock' && !selectedColony) return;
      if (txType === 'sale_consumable' && !selectedSarf) return;
    }

    const resolvedGroup = isBuyingNewSpecies
      ? isCustomGroupMode
        ? customGroupName.trim()
        : genus.trim()
      : selectedColony?.genus ?? genus.trim();

    const resolvedSarfCategory = isBuyingNewSarf
      ? (isCustomSarfCategoryMode || allSarfCategories.length === 0
          ? customSarfCategoryName
          : manualSarfCategory
        ).trim()
      : '';

    if (!itemLabel.trim()) return;
    if (isBuyingNewSpecies && !resolvedGroup) return;
    if (isBuyingNewSarf && !resolvedSarfCategory) return;

    setSaving(true);
    try {
      let linkedColonyId = isLivestock ? colonyId : '';

      // 1) If buying a brand-new species ("Listeden bağımsız"), create the Colony first!
      if (isBuyingNewSpecies) {
        linkedColonyId = await createColony(uid, {
          name: itemLabel.trim(),
          genus: resolvedGroup,
          initialCount: quantity,
          currentCount: quantity,
          avgBuyPrice: computedUnitPrice,
          avgUnitCost: computedUnitPrice,
          targetSellPrice: 0,
          notes,
        });
      }

      // 2) If buying an unregistered consumable ("Envanter dışı"), create it in Inventory!
      if (isBuyingNewSarf) {
        await createInventoryItem(uid, {
          itemType: 'sarf',
          category: resolvedSarfCategory,
          name: itemLabel.trim(),
          quantity,
          unit: manualSarfUnit,
          minThreshold: 0,
          unitCost: computedUnitPrice,
          purchaseDate: date,
          lifespanMonths: 0,
          condition: 'active',
          notes,
        });
      }

      const activeUnit = formatUnitShort(
        isBuyingNewSarf ? manualSarfUnit : selectedSarf?.unit ?? ''
      );
      const label =
        isConsumable && activeUnit && !itemLabel.includes(`(${quantity} ${activeUnit})`)
          ? `${itemLabel.trim()} (${quantity} ${activeUnit})`
          : itemLabel.trim();

      // 3) Create the financial transaction
      await createTransaction(uid, {
        txType,
        date,
        colonyId: linkedColonyId,
        itemLabel: label,
        genus: isLivestock ? resolvedGroup : 'Genel',
        quantity,
        unitPrice: computedUnitPrice,
        totalAmount,
        counterparty: mode === 'sale' ? counterparty : '',
        purchaseSource: mode === 'buy' ? purchaseSource : '',
        shippingMethod: mode === 'sale' ? shippingMethod : '',
        shippingCost: mode === 'sale' ? effectiveShippingFee : 0,
        packagingCost: mode === 'sale' ? effectivePackagingCost : 0,
        shippingFeeCollected: mode === 'sale' ? effectiveShippingCollected : 0,
        notes,
      });

      // 4) Sync existing stock & weighted-average unit cost when linked to an existing item
      const sarfDeductions = new Map<string, number>();

      if (txType === 'sale_livestock' && selectedColony && quantity > 0) {
        const nextCount = Math.max(0, selectedColony.currentCount - quantity);
        const currentMetrics = getColonyCostMetrics(selectedColony, transactions);
        const nextSaleTotal = currentMetrics.totalSaleAmount + Math.max(0, totalAmount);
        const nextUnitCost =
          nextCount > 0
            ? Math.max(0, Number(((currentMetrics.totalBuyAmount - nextSaleTotal) / nextCount).toFixed(2)))
            : 0;
        await quickUpdateColonyCount(selectedColony.id, nextCount, nextUnitCost);
      } else if (txType === 'buy_livestock' && selectedColony && quantity > 0) {
        const nextInitial = selectedColony.initialCount + quantity;
        const nextAvgBuy =
          nextInitial > 0
            ? Number(
                (
                  (selectedColony.initialCount * selectedColony.avgBuyPrice + totalAmount) /
                  nextInitial
                ).toFixed(2)
              )
            : computedUnitPrice;
        const nextCurrent = selectedColony.currentCount + quantity;
        const currentMetrics = getColonyCostMetrics(selectedColony, transactions);
        const nextBuyTotal = currentMetrics.totalBuyAmount + Math.max(0, totalAmount);
        const nextAvgUnitCost =
          nextCurrent > 0
            ? Math.max(
                0,
                Number(((nextBuyTotal - currentMetrics.totalSaleAmount) / nextCurrent).toFixed(2))
              )
            : 0;
        await updateColony(selectedColony.id, {
          name: selectedColony.name,
          genus: selectedColony.genus,
          initialCount: nextInitial,
          currentCount: nextCurrent,
          avgBuyPrice: nextAvgBuy,
          avgUnitCost: nextAvgUnitCost,
          targetSellPrice: selectedColony.targetSellPrice,
          notes: selectedColony.notes,
        });
      } else if (txType === 'sale_consumable' && selectedSarf && quantity > 0) {
        sarfDeductions.set(selectedSarf.id, (sarfDeductions.get(selectedSarf.id) ?? 0) + quantity);
      } else if (txType === 'buy_consumable' && selectedSarf && quantity > 0) {
        const nextQty = Number((selectedSarf.quantity + quantity).toFixed(2));
        const nextUnitCost =
          nextQty > 0
            ? Number(
                ((selectedSarf.quantity * selectedSarf.unitCost + totalAmount) / nextQty).toFixed(2)
              )
            : computedUnitPrice;
        await updateInventoryItem(selectedSarf.id, {
          category: selectedSarf.category,
          name: selectedSarf.name,
          quantity: nextQty,
          unit: selectedSarf.unit,
          minThreshold: selectedSarf.minThreshold,
          unitCost: nextUnitCost,
          purchaseDate: date,
          lifespanMonths: selectedSarf.lifespanMonths,
          condition: selectedSarf.condition,
          notes: selectedSarf.notes,
        });
      }

      // Deduct 1 adet strafor and/or 1 adet ısıtıcı pet from inventory when linked
      if (needsStrafor && selectedStraforItem && selectedStraforItem.quantity >= 1) {
        sarfDeductions.set(
          selectedStraforItem.id,
          (sarfDeductions.get(selectedStraforItem.id) ?? 0) + 1
        );
      }
      if (needsHeater && selectedHeaterItem && selectedHeaterItem.quantity >= 1) {
        sarfDeductions.set(
          selectedHeaterItem.id,
          (sarfDeductions.get(selectedHeaterItem.id) ?? 0) + 1
        );
      }

      for (const [sarfId, deductQty] of sarfDeductions.entries()) {
        const item = sarfItems.find((i) => i.id === sarfId);
        if (item && deductQty > 0) {
          const nextQty = Math.max(0, Number((item.quantity - deductQty).toFixed(2)));
          await adjustInventoryQuantity(item.id, nextQty);
        }
      }

      onClose();
    } finally {
      setSaving(false);
    }
  };

  const options = mode === 'sale' ? SALE_OPTIONS : BUY_OPTIONS;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white border-t sm:border border-slate-200 rounded-t-2xl sm:rounded-xl max-w-lg w-full max-h-[92dvh] overflow-y-auto p-4 sm:p-6 pb-safe space-y-4">
        <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto -mt-1 mb-1 sm:hidden" />
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h3 className="font-display text-lg font-semibold text-slate-900">
              {mode === 'sale' ? 'Satış Kaydet' : 'Alış Kaydet'}
            </h3>
            <p className="text-xs text-slate-500">
              {mode === 'sale'
                ? 'Yalnızca tanımlı canlı ve sarf malzemelerden satış yapabilirsiniz'
                : 'Canlı, sarf, demirbaş alımı veya işletme gideri ekleyin'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center text-slate-400 hover:text-slate-700 active:bg-slate-100 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Category segmented toggle */}
        <div
          className={`grid gap-1 p-1 bg-slate-100 rounded-xl ${
            options.length === 2 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-4'
          }`}
        >
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => handleTxTypeChange(opt.value)}
              className={`min-h-[40px] sm:min-h-0 py-2 sm:py-1.5 px-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                txType === opt.value
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {saleUnavailable ? (
          <div className="py-6 px-4 bg-slate-50 border border-slate-200 rounded-lg text-center space-y-2">
            <p className="text-sm font-medium text-slate-800">
              {txType === 'sale_livestock'
                ? 'Kayıtlı canlı bulunmuyor.'
                : 'Kayıtlı sarf malzeme bulunmuyor.'}
            </p>
            <p className="text-xs text-slate-500">
              {txType === 'sale_livestock'
                ? 'Satış yapabilmek için önce Canlılar sayfasından veya Alış butonundan yeni canlı tanımlayın.'
                : 'Satış yapabilmek için önce Envanter sayfasından veya Alış butonundan sarf malzeme tanımlayın.'}
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                Kapat
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            {/* Livestock picker */}
            {isLivestock && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Kayıtlı Canlı Seç
                    </label>
                    <select
                      value={colonyId}
                      onChange={(e) => handleColonyChange(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
                    >
                      {mode === 'buy' && (
                        <option value="">Listeden bağımsız (Yeni tür ekle)...</option>
                      )}
                      {colonies.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} (Stok: {c.currentCount})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Canlı Grubu
                    </label>
                    {isBuyingNewSpecies ? (
                      <select
                        value={isCustomGroupMode ? CUSTOM_GROUP_OPTION : genus}
                        onChange={(e) => handleGroupChange(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
                      >
                        {allGroups.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                        <option value={CUSTOM_GROUP_OPTION}>+ Yeni Grup Tanımla...</option>
                      </select>
                    ) : (
                      <input
                        type="text"
                        readOnly
                        value={selectedColony?.genus ?? genus}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-slate-50 text-slate-600"
                      />
                    )}
                  </div>
                </div>

                {/* Custom species group input when defining a new group during livestock purchase */}
                {isBuyingNewSpecies && isCustomGroupMode && (
                  <div>
                    <label className="block text-xs font-medium text-teal-800 mb-1">
                      Yeni Canlı Grubu Adı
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
            )}

            {/* Consumable picker */}
            {isConsumable && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Envanterdeki Sarf Malzeme
                  </label>
                  <select
                    value={inventoryItemId}
                    onChange={(e) => handleSarfChange(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
                  >
                    {mode === 'buy' && (
                      <option value="">Envanter dışı (manuel giriş)...</option>
                    )}
                    {sarfItems.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} (Stok: {item.quantity} {formatUnitShort(item.unit)})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Category & Unit selector when buying a new manual consumable */}
                {isBuyingNewSarf && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Sarf Kategorisi
                        </label>
                        <select
                          value={
                            isCustomSarfCategoryMode || allSarfCategories.length === 0
                              ? CUSTOM_SARF_CATEGORY_OPTION
                              : manualSarfCategory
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
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Miktar Birimi
                        </label>
                        <select
                          value={manualSarfUnit}
                          onChange={(e) => setManualSarfUnit(e.target.value as SarfUnit)}
                          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-teal-600"
                        >
                          {SARF_UNIT_OPTIONS.map((u) => (
                            <option key={u.value} value={u.value}>
                              {u.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {(isCustomSarfCategoryMode || allSarfCategories.length === 0) && (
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
                  </div>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {isBuyingNewSpecies
                  ? 'Yeni Canlı / Tür Adı'
                  : isBuyingNewSarf
                  ? 'Yeni Sarf Malzeme Adı'
                  : 'Açıklama / Ürün'}
              </label>
              <input
                required
                maxLength={100}
                value={itemLabel}
                onChange={(e) => setItemLabel(formatInputTitleCase(e))}
                placeholder={
                  isBuyingNewSpecies
                    ? 'Örn: Sulawesi Cardinal, L144 Vatoz, Red Pinto'
                    : isBuyingNewSarf
                    ? 'Örn: SaltyShrimp GH+, Bacter AE, Aktif Toprak'
                    : txType === 'buy_equipment'
                    ? 'Örn: Hava motoru, RO filtresi'
                    : txType === 'operating_expense'
                    ? 'Örn: Aylık elektrik / su / kargo gideri'
                    : 'Ürün / açıklama'
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Miktar{' '}
                  {isBuyingNewSarf
                    ? `(${formatUnitShort(manualSarfUnit)})`
                    : isConsumable && selectedSarf
                    ? `(${formatUnitShort(selectedSarf.unit)})`
                    : ''}
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.5"
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Toplam Fiyat (₺)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.5"
                  required
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(Number(e.target.value))}
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm font-mono font-semibold border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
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
                  value={`₺${formatNumber(computedUnitPrice, computedUnitPrice % 1 === 0 ? 0 : 2)}`}
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-slate-50 text-slate-600"
                />
              </div>
            </div>

            {mode === 'sale' && (
              <div className="space-y-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">
                    Gönderim Şekli
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {SHIPPING_METHOD_OPTIONS.map((opt) => {
                      const selected = shippingMethod === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => handleShippingMethodChange(opt.value)}
                          aria-pressed={selected}
                          className={`min-h-[42px] px-3 py-2 text-xs font-medium rounded-lg border text-left transition-colors ${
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

                {isKargoMethod && (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Alınan Kargo Ücreti (₺)
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="0.5"
                          value={shippingFeeCollected}
                          onChange={(e) => setShippingFeeCollected(Number(e.target.value))}
                          placeholder="0"
                          className="w-full min-h-[42px] sm:min-h-0 px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Ödenen Kargo Ücreti (₺)
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="0.5"
                          value={shippingFee}
                          onChange={(e) => setShippingFee(Number(e.target.value))}
                          placeholder="0"
                          className="w-full min-h-[42px] sm:min-h-0 px-3 py-2 text-sm font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                        />
                      </div>
                    </div>

                    {needsStrafor && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs font-medium text-slate-700">
                            Strafor Maliyeti (1 adet)
                          </label>
                          {selectedStraforItem && (
                            <span className="text-[11px] font-mono tabular-nums text-slate-500">
                              Stok: {selectedStraforItem.quantity}{' '}
                              {formatUnitShort(selectedStraforItem.unit)}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                          <select
                            aria-label="Strafor ürünü seç"
                            value={straforItemId}
                            onChange={(e) => handleStraforItemSelect(e.target.value)}
                            className="sm:col-span-8 min-h-[40px] sm:min-h-0 px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                          >
                            <option value="">Manuel strafor birim fiyatı</option>
                            {sarfItems.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name} (₺
                                {formatNumber(item.unitCost, item.unitCost % 1 === 0 ? 0 : 2)}/
                                {formatUnitShort(item.unit)})
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step="0.5"
                            aria-label="1 adet strafor birim fiyatı"
                            value={straforUnitCost}
                            onChange={(e) => setStraforUnitCost(Number(e.target.value))}
                            className="sm:col-span-4 min-h-[40px] sm:min-h-0 px-2.5 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                          />
                        </div>
                      </div>
                    )}

                    {needsHeater && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs font-medium text-slate-700">
                            Isıtıcı Pet Maliyeti (1 adet)
                          </label>
                          {selectedHeaterItem && (
                            <span className="text-[11px] font-mono tabular-nums text-slate-500">
                              Stok: {selectedHeaterItem.quantity}{' '}
                              {formatUnitShort(selectedHeaterItem.unit)}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                          <select
                            aria-label="Isıtıcı pet ürünü seç"
                            value={heaterItemId}
                            onChange={(e) => handleHeaterItemSelect(e.target.value)}
                            className="sm:col-span-8 min-h-[40px] sm:min-h-0 px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                          >
                            <option value="">Manuel ısıtıcı pet birim fiyatı</option>
                            {sarfItems.map((item) => (
                              <option key={item.id} value={item.id}>
                                {item.name} (₺
                                {formatNumber(item.unitCost, item.unitCost % 1 === 0 ? 0 : 2)}/
                                {formatUnitShort(item.unit)})
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step="0.5"
                            aria-label="1 adet ısıtıcı pet birim fiyatı"
                            value={heaterUnitCost}
                            onChange={(e) => setHeaterUnitCost(Number(e.target.value))}
                            className="sm:col-span-4 min-h-[40px] sm:min-h-0 px-2.5 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                          />
                        </div>
                      </div>
                    )}

                    <div className="pt-2 border-t border-slate-200/80 flex items-center justify-between text-xs">
                      <span className="text-slate-600">
                        Toplam Kargo Maliyeti
                        {needsHeater
                          ? ' (Kargo + 1 Strafor + 1 Isıtıcı Pet)'
                          : needsStrafor
                            ? ' (Kargo + 1 Strafor)'
                            : ''}
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        −{formatTRY(totalShippingCost)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {mode === 'sale' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-700">
                    Kime Satıldı
                  </label>
                  {counterparty.trim() && (
                    <button
                      type="button"
                      onClick={() => setCounterparty('')}
                      className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
                    >
                      Temizle
                    </button>
                  )}
                </div>
                <input
                  maxLength={80}
                  value={counterparty}
                  onChange={(e) => setCounterparty(formatInputTitleCase(e))}
                  placeholder="Alıcı / müşteri, hobici veya petshop adı yazın..."
                  className="w-full min-h-[42px] sm:min-h-0 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>
            )}

            {mode === 'buy' && (
              <PurchaseSourceField
                uid={uid}
                value={purchaseSource}
                onChange={setPurchaseSource}
                shortcuts={purchaseShortcuts}
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5">
                <label className="block text-xs font-medium text-slate-700 mb-1">Tarih</label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>
              <div className="sm:col-span-7">
                <label className="block text-xs font-medium text-slate-700 mb-1">Not</label>
                <input
                  maxLength={400}
                  value={notes}
                  onChange={(e) => setNotes(formatInputTitleCase(e))}
                  placeholder="İsteğe bağlı açıklama"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>
            </div>

            {mode === 'sale' ? (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5 text-xs">
                <div className="flex items-center justify-between text-slate-600">
                  <span>Satış Tutarı</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    +{formatTRY(totalAmount)}
                  </span>
                </div>
                {effectiveShippingCollected > 0 && (
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Alınan Kargo Ücreti</span>
                    <span className="font-mono tabular-nums font-medium text-emerald-700">
                      +{formatTRY(effectiveShippingCollected)}
                    </span>
                  </div>
                )}
                {productCostTotal > 0 && (
                  <div className="flex items-center justify-between text-slate-600">
                    <span>
                      Ürün Maliyeti ({quantity} × ₺
                      {formatNumber(productUnitCost, productUnitCost % 1 === 0 ? 0 : 2)})
                    </span>
                    <span className="font-mono tabular-nums text-slate-700">
                      −{formatTRY(productCostTotal)}
                    </span>
                  </div>
                )}
                {isKargoMethod && (
                  <div className="flex items-center justify-between text-slate-600">
                    <span>
                      Kargo Maliyeti
                      {needsHeater
                        ? ` (${formatTRY(effectiveShippingFee)} + ${formatTRY(effectiveStraforCost)} + ${formatTRY(effectiveHeaterCost)})`
                        : needsStrafor
                          ? ` (${formatTRY(effectiveShippingFee)} + ${formatTRY(effectiveStraforCost)})`
                          : ''}
                    </span>
                    <span className="font-mono tabular-nums text-slate-700">
                      −{formatTRY(totalShippingCost)}
                    </span>
                  </div>
                )}
                <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-slate-900">Satış Kârı</div>
                    <div className="text-[11px] text-slate-500">
                      {txType === 'sale_livestock' && selectedColony
                        ? 'Canlı stoğundan otomatik düşülür'
                        : txType === 'sale_consumable' && selectedSarf
                          ? 'Sarf stoğundan otomatik düşülür'
                          : 'Net kâr hesabı'}
                      {needsStrafor && selectedStraforItem ? ' · 1 strafor' : ''}
                      {needsHeater && selectedHeaterItem ? ' · 1 ısıtıcı pet' : ''}
                    </div>
                  </div>
                  <span
                    className={`font-mono tabular-nums text-base font-bold ${
                      estimatedSaleProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {estimatedSaleProfit >= 0 ? '+' : '−'}
                    {formatTRY(Math.abs(estimatedSaleProfit))}
                  </span>
                </div>
              </div>
            ) : (
              <div className="py-2.5 px-3 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between text-xs">
                <span className="text-slate-600">
                  {isBuyingNewSpecies
                    ? 'Yeni canlı türü tanımlanır ve stoğa eklenir'
                    : isBuyingNewSarf
                      ? `Yeni sarf malzeme (${formatUnitShort(manualSarfUnit)}) envantere eklenir`
                      : txType === 'buy_livestock' && selectedColony
                        ? 'Canlı stoğuna otomatik eklenir'
                        : txType === 'buy_consumable' && selectedSarf
                          ? 'Sarf stoğuna otomatik eklenir'
                          : 'Toplam Alış / Gider'}
                </span>
                <span className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                  −{formatTRY(totalAmount)}
                </span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] sm:min-h-0 flex-1 sm:flex-none px-4 py-2.5 sm:py-2 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 sm:bg-transparent rounded-xl sm:rounded-lg"
              >
                İptal
              </button>
              <button
                type="submit"
                disabled={saving}
                className={`min-h-[44px] sm:min-h-0 flex-[2] sm:flex-none px-5 py-2.5 sm:py-2 text-xs font-semibold text-white disabled:opacity-60 rounded-xl sm:rounded-lg active:scale-[0.99] transition-all ${
                  mode === 'sale'
                    ? 'bg-teal-700 hover:bg-teal-800'
                    : 'bg-slate-900 hover:bg-slate-800'
                }`}
              >
                {saving ? 'Kaydediliyor...' : mode === 'sale' ? 'Satışı Kaydet' : 'Alışı Kaydet'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
