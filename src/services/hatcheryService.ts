import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  type Colony,
  type InventoryItem,
  type PurchaseShortcut,
  SCHEMA_LIMITS,
  type Transaction,
  type UserProfile,
  type WorkspaceResetSecurity,
} from '../types';
import {
  type ColonyCostMetrics,
  computeInitialUnitCost,
  getColonyCostMetrics,
  matchSarfItem,
} from '../utils/analytics';
import { toTurkishTitleCase } from '../utils/textFormat';

function clampString(val: string, maxLen: number, fallback = ''): string {
  const cleaned = (val ?? '').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

function clampTitleCase(val: string, maxLen: number, fallback = ''): string {
  const cleaned = (val ?? '').trim();
  if (!cleaned) return fallback;
  return toTurkishTitleCase(cleaned).slice(0, maxLen);
}

function clampNumber(val: number, min: number, max: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return min;
  return Math.min(max, Math.max(min, num));
}

function sanitizeDate(val: string): string {
  if (SCHEMA_LIMITS.DATE_PATTERN.test(val)) return val;
  return new Date().toISOString().slice(0, 10);
}

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

// --- Colonies ---
export type ColonyInput = Omit<Colony, 'id' | 'userId' | 'createdAt' | 'updatedAt'>;

function sanitizeColonyInput(input: ColonyInput) {
  const initialCount = Math.round(clampNumber(input.initialCount, 0, 100000));
  const currentCount = Math.round(clampNumber(input.currentCount, 0, 100000));
  const avgBuyPrice = clampNumber(input.avgBuyPrice, 0, 100000);
  const rawUnitCost =
    typeof input.avgUnitCost === 'number' && Number.isFinite(input.avgUnitCost)
      ? input.avgUnitCost
      : computeInitialUnitCost(initialCount, currentCount, initialCount * avgBuyPrice);

  return {
    name: clampTitleCase(input.name, SCHEMA_LIMITS.NAME_MAX, 'Yeni Canlı'),
    genus: clampTitleCase(input.genus, SCHEMA_LIMITS.GENUS_MAX, 'Caridina'),
    initialCount,
    currentCount,
    avgBuyPrice,
    avgUnitCost: currentCount <= 0 ? 0 : clampNumber(Number(rawUnitCost.toFixed(2)), 0, 100000),
    targetSellPrice: clampNumber(input.targetSellPrice, 0, 100000),
    notes: clampTitleCase(input.notes, SCHEMA_LIMITS.NOTES_MAX, ''),
  };
}

export async function createColony(uid: string, input: ColonyInput): Promise<string> {
  const id = generateId('col');
  const path = `colonies/${id}`;
  try {
    await setDoc(doc(db, 'colonies', id), {
      userId: uid,
      ...sanitizeColonyInput(input),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateColony(colonyId: string, input: ColonyInput): Promise<void> {
  const path = `colonies/${colonyId}`;
  try {
    await updateDoc(doc(db, 'colonies', colonyId), {
      ...sanitizeColonyInput(input),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function quickUpdateColonyCount(
  colonyId: string,
  currentCount: number,
  avgUnitCost?: number
): Promise<void> {
  const path = `colonies/${colonyId}`;
  try {
    const safeCount = Math.round(clampNumber(currentCount, 0, 100000));
    const payload: Record<string, unknown> = {
      currentCount: safeCount,
      updatedAt: serverTimestamp(),
    };
    if (typeof avgUnitCost === 'number' && Number.isFinite(avgUnitCost)) {
      payload.avgUnitCost =
        safeCount <= 0 ? 0 : clampNumber(Number(avgUnitCost.toFixed(2)), 0, 100000);
    }
    await updateDoc(doc(db, 'colonies', colonyId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adjustColonyStockWithBirthDetection(
  col: Colony,
  deltaStock: number,
  transactions: Transaction[] = []
): Promise<{ nextCount: number; nextMetrics: ColonyCostMetrics; birthCount: number }> {
  const nextCount = Math.max(0, Math.round(col.currentCount + deltaStock));
  const birthCount = nextCount > col.currentCount ? nextCount - col.currentCount : 0;
  const nextMetrics = getColonyCostMetrics(
    { ...col, currentCount: nextCount },
    transactions
  );
  await quickUpdateColonyCount(col.id, nextCount, nextMetrics.effectiveUnitCost);
  return { nextCount, nextMetrics, birthCount };
}

export async function deleteColony(colonyId: string): Promise<void> {
  const path = `colonies/${colonyId}`;
  try {
    await deleteDoc(doc(db, 'colonies', colonyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Inventory Items ---
export type InventoryItemInput = Omit<InventoryItem, 'id' | 'userId' | 'createdAt' | 'updatedAt'>;

function sanitizeInventoryFields(input: Omit<InventoryItemInput, 'itemType'>) {
  return {
    category: clampTitleCase(input.category, SCHEMA_LIMITS.CATEGORY_MAX, 'Genel'),
    name: clampTitleCase(input.name, SCHEMA_LIMITS.NAME_MAX, 'Malzeme'),
    quantity: clampNumber(input.quantity, 0, 1000000),
    unit: clampString(input.unit, SCHEMA_LIMITS.UNIT_MAX, 'adet'),
    minThreshold: clampNumber(input.minThreshold, 0, 1000000),
    unitCost: clampNumber(input.unitCost, 0, 10000000),
    purchaseDate: sanitizeDate(input.purchaseDate),
    lifespanMonths: Math.round(clampNumber(input.lifespanMonths, 0, 600)),
    condition: (['active', 'spare', 'maintenance', 'retired'].includes(input.condition)
      ? input.condition
      : 'active') as InventoryItem['condition'],
    notes: clampTitleCase(input.notes, SCHEMA_LIMITS.NOTES_MAX, ''),
  };
}

export async function createInventoryItem(uid: string, input: InventoryItemInput): Promise<string> {
  const id = generateId('inv');
  const path = `inventoryItems/${id}`;
  try {
    const itemType = input.itemType === 'demirbas' ? 'demirbas' : 'sarf';
    await setDoc(doc(db, 'inventoryItems', id), {
      userId: uid,
      itemType,
      ...sanitizeInventoryFields(input),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateInventoryItem(
  itemId: string,
  input: Omit<InventoryItemInput, 'itemType'>
): Promise<void> {
  const path = `inventoryItems/${itemId}`;
  try {
    await updateDoc(doc(db, 'inventoryItems', itemId), {
      ...sanitizeInventoryFields(input),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adjustInventoryQuantity(itemId: string, newQuantity: number): Promise<void> {
  const path = `inventoryItems/${itemId}`;
  try {
    await updateDoc(doc(db, 'inventoryItems', itemId), {
      quantity: clampNumber(newQuantity, 0, 1000000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteInventoryItem(itemId: string): Promise<void> {
  const path = `inventoryItems/${itemId}`;
  try {
    await deleteDoc(doc(db, 'inventoryItems', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Transactions ---
export type TransactionInput = Omit<Transaction, 'id' | 'userId' | 'direction' | 'createdAt' | 'updatedAt'>;

function sanitizeTransactionFields(input: TransactionInput) {
  const txType = (
    [
      'sale_livestock',
      'sale_consumable',
      'buy_livestock',
      'buy_consumable',
      'buy_equipment',
      'operating_expense',
    ].includes(input.txType)
      ? input.txType
      : 'operating_expense'
  ) as Transaction['txType'];

  const direction: Transaction['direction'] =
    txType === 'sale_livestock' || txType === 'sale_consumable' ? 'income' : 'expense';
  const quantity = clampNumber(input.quantity, 0, 1000000);
  const unitPrice = clampNumber(input.unitPrice, 0, 10000000);
  const totalAmount = clampNumber(input.totalAmount, 0, 100000000);
  const colonyId =
    input.colonyId && SCHEMA_LIMITS.ID_PATTERN.test(input.colonyId)
      ? input.colonyId.slice(0, 128)
      : '';

  const validShippingMethods: Array<NonNullable<Transaction['shippingMethod']>> = [
    '',
    'elden',
    'kargo',
    'kargo_strafor',
    'kargo_strafor_isitici',
  ];
  const rawShipping = input.shippingMethod ?? '';
  const shippingMethod: NonNullable<Transaction['shippingMethod']> =
    direction === 'income' &&
    validShippingMethods.includes(rawShipping as NonNullable<Transaction['shippingMethod']>)
      ? (rawShipping as NonNullable<Transaction['shippingMethod']>)
      : '';

  const isKargoSale =
    direction === 'income' &&
    (shippingMethod === 'kargo' ||
      shippingMethod === 'kargo_strafor' ||
      shippingMethod === 'kargo_strafor_isitici');

  const shippingCost = isKargoSale ? clampNumber(input.shippingCost ?? 0, 0, 1000000) : 0;
  const packagingCost =
    direction === 'income' &&
    (shippingMethod === 'kargo_strafor' || shippingMethod === 'kargo_strafor_isitici')
      ? clampNumber(input.packagingCost ?? 0, 0, 1000000)
      : 0;
  const shippingFeeCollected = isKargoSale
    ? clampNumber(input.shippingFeeCollected ?? 0, 0, 1000000)
    : 0;

  const purchaseSource =
    direction === 'expense'
      ? clampTitleCase(input.purchaseSource ?? '', SCHEMA_LIMITS.PURCHASE_SOURCE_MAX, '')
      : '';

  return {
    txType,
    direction,
    date: sanitizeDate(input.date),
    colonyId,
    itemLabel: clampTitleCase(input.itemLabel, SCHEMA_LIMITS.ITEM_LABEL_MAX, 'Finansal İşlem'),
    genus: clampTitleCase(input.genus, SCHEMA_LIMITS.GENUS_MAX, 'Genel'),
    quantity,
    unitPrice,
    totalAmount,
    counterparty: clampTitleCase(input.counterparty, SCHEMA_LIMITS.COUNTERPARTY_MAX, ''),
    purchaseSource,
    shippingMethod,
    shippingCost,
    packagingCost,
    shippingFeeCollected,
    notes: clampTitleCase(input.notes, SCHEMA_LIMITS.NOTES_MAX, ''),
  };
}

export async function createTransaction(uid: string, input: TransactionInput): Promise<string> {
  const id = generateId('tx');
  const path = `transactions/${id}`;
  try {
    await setDoc(doc(db, 'transactions', id), {
      userId: uid,
      ...sanitizeTransactionFields(input),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTransaction(txId: string, input: TransactionInput): Promise<void> {
  const path = `transactions/${txId}`;
  try {
    await updateDoc(doc(db, 'transactions', txId), {
      ...sanitizeTransactionFields(input),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTransaction(txId: string): Promise<void> {
  const path = `transactions/${txId}`;
  try {
    await deleteDoc(doc(db, 'transactions', txId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteTransactionWithRollback(
  tx: Transaction,
  colonies: Colony[],
  inventory: InventoryItem[],
  allTransactions: Transaction[]
): Promise<void> {
  // 1) Delete the financial transaction document first
  await deleteTransaction(tx.id);

  const remainingTxs = allTransactions.filter((t) => t.id !== tx.id);
  const qty = Math.max(0, Number(tx.quantity) || 0);
  const amount = Math.max(0, Number(tx.totalAmount) || 0);

  if (qty <= 0) return;

  // 2) Reverse linked livestock stock & weighted-average purchase/unit costs
  if (tx.txType === 'buy_livestock' || tx.txType === 'sale_livestock') {
    const normLabel = normalizeColonyLookup(tx.itemLabel);
    const col =
      (tx.colonyId ? colonies.find((c) => c.id === tx.colonyId) : null) ??
      colonies.find((c) => normalizeColonyLookup(c.name) === normLabel) ??
      null;

    if (!col) return;

    if (tx.txType === 'buy_livestock') {
      const nextInitial = Math.max(0, Math.round(col.initialCount - qty));
      const nextCurrent = Math.max(0, Math.round(col.currentCount - qty));

      const remainingBuys = remainingTxs.filter(
        (t) =>
          t.txType === 'buy_livestock' &&
          ((t.colonyId && t.colonyId === col.id) ||
            (!t.colonyId && normalizeColonyLookup(t.itemLabel) === normalizeColonyLookup(col.name)))
      );
      const remBuyQty = remainingBuys.reduce((s, t) => s + Math.max(0, t.quantity || 0), 0);
      const remBuyTotal = remainingBuys.reduce((s, t) => s + Math.max(0, t.totalAmount || 0), 0);

      let nextAvgBuy = 0;
      if (nextInitial > 0) {
        if (remBuyQty > 0 && Math.abs(remBuyQty - nextInitial) < 0.01) {
          nextAvgBuy = Number((remBuyTotal / remBuyQty).toFixed(2));
        } else {
          const prevBuyBaseline = Math.max(0, col.initialCount * col.avgBuyPrice);
          const nextBuyBaseline = Math.max(0, prevBuyBaseline - amount);
          nextAvgBuy = Number((nextBuyBaseline / nextInitial).toFixed(2));
        }
      }

      const nextMetrics = getColonyCostMetrics(
        {
          ...col,
          initialCount: nextInitial,
          currentCount: nextCurrent,
          avgBuyPrice: nextAvgBuy,
        },
        remainingTxs
      );

      await updateColony(col.id, {
        name: col.name,
        genus: col.genus,
        initialCount: nextInitial,
        currentCount: nextCurrent,
        avgBuyPrice: nextAvgBuy,
        avgUnitCost: nextMetrics.effectiveUnitCost,
        targetSellPrice: col.targetSellPrice,
        notes: col.notes,
      });
    } else {
      const nextCurrent = Math.max(0, Math.round(col.currentCount + qty));
      const nextMetrics = getColonyCostMetrics(
        { ...col, currentCount: nextCurrent },
        remainingTxs
      );
      await quickUpdateColonyCount(col.id, nextCurrent, nextMetrics.effectiveUnitCost);
    }
    return;
  }

  // 3) Reverse linked consumable (sarf) stock & weighted-average unit cost
  if (tx.txType === 'buy_consumable' || tx.txType === 'sale_consumable') {
    const sarfItems = inventory.filter((i) => i.itemType === 'sarf');
    const matched = matchSarfItem(tx.itemLabel, sarfItems);
    if (!matched) return;

    if (tx.txType === 'buy_consumable') {
      const nextQty = Math.max(0, Number((matched.quantity - qty).toFixed(2)));
      const prevTotal = Math.max(0, matched.quantity * matched.unitCost);
      const nextTotal = Math.max(0, prevTotal - amount);
      const nextUnitCost = nextQty > 0 ? Number((nextTotal / nextQty).toFixed(2)) : 0;

      await updateInventoryItem(matched.id, {
        category: matched.category,
        name: matched.name,
        quantity: nextQty,
        unit: matched.unit,
        minThreshold: matched.minThreshold,
        unitCost: nextUnitCost,
        purchaseDate: matched.purchaseDate,
        lifespanMonths: matched.lifespanMonths,
        condition: matched.condition,
        notes: matched.notes,
      });
    } else {
      const nextQty = Number((matched.quantity + qty).toFixed(2));
      await adjustInventoryQuantity(matched.id, nextQty);
    }
  }
}

// --- Bulk Import (Excel / Backup) ---
function normalizeColonyLookup(name: string): string {
  return name.trim().toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ');
}

export async function importHatcheryBulkData(params: {
  uid: string;
  colonies: ColonyInput[];
  inventory: InventoryItemInput[];
  transactions: TransactionInput[];
  existingColonies: Colony[];
}): Promise<{ coloniesAdded: number; inventoryAdded: number; transactionsAdded: number }> {
  const { uid, colonies, inventory, transactions, existingColonies } = params;
  const CHUNK_SIZE = 200;

  const colonyNameToId = new Map<string, string>();
  for (const col of existingColonies) {
    colonyNameToId.set(normalizeColonyLookup(col.name), col.id);
  }

  // 1) Commit new colonies FIRST so ownsColony(colonyId) passes on subsequent transaction writes
  for (let i = 0; i < colonies.length; i += CHUNK_SIZE) {
    const chunk = colonies.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const colInput of chunk) {
      const id = generateId('col');
      const sanitized = sanitizeColonyInput(colInput);
      batch.set(doc(db, 'colonies', id), {
        userId: uid,
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      colonyNameToId.set(normalizeColonyLookup(sanitized.name), id);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'batch_import_colonies');
    }
  }

  // 2) Commit inventory items
  for (let i = 0; i < inventory.length; i += CHUNK_SIZE) {
    const chunk = inventory.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const invInput of chunk) {
      const id = generateId('inv');
      const itemType = invInput.itemType === 'demirbas' ? 'demirbas' : 'sarf';
      batch.set(doc(db, 'inventoryItems', id), {
        userId: uid,
        itemType,
        ...sanitizeInventoryFields(invInput),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'batch_import_inventory');
    }
  }

  // 3) Commit transactions, auto-linking livestock records to matching colonyId when found
  for (let i = 0; i < transactions.length; i += CHUNK_SIZE) {
    const chunk = transactions.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const txInput of chunk) {
      const id = generateId('tx');
      let resolvedColonyId = txInput.colonyId;
      if (
        !resolvedColonyId &&
        (txInput.txType === 'sale_livestock' || txInput.txType === 'buy_livestock')
      ) {
        const matched = colonyNameToId.get(normalizeColonyLookup(txInput.itemLabel));
        if (matched) {
          resolvedColonyId = matched;
        }
      }
      batch.set(doc(db, 'transactions', id), {
        userId: uid,
        ...sanitizeTransactionFields({ ...txInput, colonyId: resolvedColonyId }),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'batch_import_transactions');
    }
  }

  return {
    coloniesAdded: colonies.length,
    inventoryAdded: inventory.length,
    transactionsAdded: transactions.length,
  };
}

// --- Seed Comprehensive Test Hatchery Data ---
export async function seedSampleHatcheryData(
  uid: string,
  profileExists = false
): Promise<{
  coloniesAdded: number;
  inventoryAdded: number;
  transactionsAdded: number;
  shortcutsAdded: number;
}> {
  const now = new Date();
  const monthsAgo = (m: number, day: number) => {
    const safeDay = Math.min(28, Math.max(1, day));
    const d = new Date(now.getFullYear(), now.getMonth() - m, safeDay);
    if (d.getTime() > now.getTime()) {
      return now.toISOString().slice(0, 10);
    }
    return d.toISOString().slice(0, 10);
  };

  const col1 = generateId('col');
  const col2 = generateId('col');
  const col3 = generateId('col');
  const col4 = generateId('col');
  const col5 = generateId('col');
  const col6 = generateId('col');
  const col7 = generateId('col');
  const col8 = generateId('col');

  try {
    // Batch 1: Profile + Colonies + Custom "Kimden Alındı" Shortcuts
    // Committed FIRST so colonyExists(colonyId) passes for subsequent livestock transactions
    const batch1 = writeBatch(db);
    if (profileExists) {
      batch1.update(doc(db, 'users', uid), {
        hatcheryName: 'KaridesHane Üretim Atölyesi',
        monthlyOverhead: 1850,
        targetTankCount: 20,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch1.set(doc(db, 'users', uid), {
        userId: uid,
        hatcheryName: 'KaridesHane Üretim Atölyesi',
        monthlyOverhead: 1850,
        targetTankCount: 20,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const sampleColonies: Array<{ id: string; data: ColonyInput }> = [
      {
        id: col1,
        data: {
          name: 'Crystal Red PRL',
          genus: 'Caridina',
          initialCount: 20,
          currentCount: 92,
          avgBuyPrice: 185,
          targetSellPrice: 320,
          notes: 'Yüksek beyaz pigmentli damızlık PRL hattı.',
        },
      },
      {
        id: col2,
        data: {
          name: 'Blue Bolt Taiwan Bee',
          genus: 'Caridina',
          initialCount: 16,
          currentCount: 58,
          avgBuyPrice: 245,
          targetSellPrice: 430,
          notes: 'Koyu mavi yoğunluklu Taiwan Bee kolonisi.',
        },
      },
      {
        id: col3,
        data: {
          name: 'Galaxy Fishbone Pinto',
          genus: 'Caridina',
          initialCount: 12,
          currentCount: 34,
          avgBuyPrice: 390,
          targetSellPrice: 680,
          notes: 'Yüksek desenli seçme Boa / Pinto çalışma tankı.',
        },
      },
      {
        id: col4,
        data: {
          name: 'Red Fancy Tiger',
          genus: 'Caridina',
          initialCount: 15,
          currentCount: 44,
          avgBuyPrice: 260,
          targetSellPrice: 450,
          notes: 'Net çizgili kırmızı kaplan hattı.',
        },
      },
      {
        id: col5,
        data: {
          name: 'Blue Dream',
          genus: 'Neocaridina',
          initialCount: 30,
          currentCount: 165,
          avgBuyPrice: 45,
          targetSellPrice: 95,
          notes: 'Hızlı üreme ve yüksek talep gören ana koloni.',
        },
      },
      {
        id: col6,
        data: {
          name: 'Bloody Mary',
          genus: 'Neocaridina',
          initialCount: 25,
          currentCount: 118,
          avgBuyPrice: 55,
          targetSellPrice: 115,
          notes: 'Derin kırmızı, seçilmiş damızlık koloni.',
        },
      },
      {
        id: col7,
        data: {
          name: 'Yellow Neon Stripe',
          genus: 'Neocaridina',
          initialCount: 22,
          currentCount: 84,
          avgBuyPrice: 50,
          targetSellPrice: 105,
          notes: 'Sırt çizgisi belirgin sarı neon hat.',
        },
      },
      {
        id: col8,
        data: {
          name: 'Cardinal Sulawesi',
          genus: 'Sulawesi',
          initialCount: 14,
          currentCount: 31,
          avgBuyPrice: 310,
          targetSellPrice: 540,
          notes: '8.5 mineral katkılı özel Sulawesi üretim tankı.',
        },
      },
    ];

    for (const c of sampleColonies) {
      batch1.set(doc(db, 'colonies', c.id), {
        userId: uid,
        ...sanitizeColonyInput(c.data),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const sampleShortcuts = [
      'Bursa Karides Çiftliği',
      'AkvaTeknik Tedarik',
      'AquaStore TR',
      'İzmir Hobici',
      'Ankara Toptancı',
    ];

    for (const shortcutLabel of sampleShortcuts) {
      const id = generateId('ps');
      batch1.set(doc(db, 'purchaseShortcuts', id), {
        userId: uid,
        label: clampTitleCase(shortcutLabel, SCHEMA_LIMITS.PURCHASE_SOURCE_MAX, 'Tedarikçi'),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch1.commit();

    // Batch 2: Inventory Items (Sarf + Demirbas across all conditions & low-stock triggers)
    const batch2 = writeBatch(db);

    const sampleInventory: InventoryItemInput[] = [
      {
        itemType: 'sarf',
        category: 'Mineral / GH+',
        name: 'SaltyShrimp Bee Shrimp Mineral GH+ (230g)',
        quantity: 145,
        unit: 'g',
        minThreshold: 60,
        unitCost: 4.6,
        purchaseDate: monthsAgo(3, 6),
        lifespanMonths: 0,
        condition: 'active',
        notes: 'Caridina RO suyu remineralizasyonu ve bölünmüş satış stoğu.',
      },
      {
        itemType: 'sarf',
        category: 'Mineral / GH+',
        name: 'SaltyShrimp Sulawesi Mineral 8.5 (100g)',
        quantity: 22,
        unit: 'g',
        minThreshold: 30,
        unitCost: 8.5,
        purchaseDate: monthsAgo(2, 11),
        lifespanMonths: 0,
        condition: 'active',
        notes: 'Kritik stok altında, Sulawesi tankı için yenilenmeli.',
      },
      {
        itemType: 'sarf',
        category: 'Yem & Takviye',
        name: 'GlasGarten Bacter AE (70g)',
        quantity: 16,
        unit: 'g',
        minThreshold: 25,
        unitCost: 14.5,
        purchaseDate: monthsAgo(3, 14),
        lifespanMonths: 0,
        condition: 'active',
        notes: 'Yavru gelişimi için günlük doz, sipariş verilmeli.',
      },
      {
        itemType: 'sarf',
        category: 'Yem & Takviye',
        name: 'Shirakura Ebi Dama Special (80g)',
        quantity: 65,
        unit: 'g',
        minThreshold: 20,
        unitCost: 9.2,
        purchaseDate: monthsAgo(1, 18),
        lifespanMonths: 0,
        condition: 'active',
        notes: 'Ana bitkisel damızlık yemi.',
      },
      {
        itemType: 'sarf',
        category: 'Aktif Toprak (Soil)',
        name: 'ADA Amazonia Ver.2 (9L)',
        quantity: 6,
        unit: 'L',
        minThreshold: 9,
        unitCost: 205,
        purchaseDate: monthsAgo(2, 20),
        lifespanMonths: 0,
        condition: 'active',
        notes: 'Yeni tank kurulumu için yedek aktif toprak.',
      },
      {
        itemType: 'sarf',
        category: 'Kargo & Paketleme',
        name: 'Nefes Alan Karides Poşeti + Strafor Kutu',
        quantity: 42,
        unit: 'adet',
        minThreshold: 15,
        unitCost: 24,
        purchaseDate: monthsAgo(1, 4),
        lifespanMonths: 0,
        condition: 'active',
        notes: 'Şehir dışı canlı kargo gönderim seti.',
      },
      {
        itemType: 'sarf',
        category: 'Kargo & Paketleme',
        name: 'Isıtıcı Pet (40 Saat Heat Pack)',
        quantity: 8,
        unit: 'adet',
        minThreshold: 12,
        unitCost: 48,
        purchaseDate: monthsAgo(1, 4),
        lifespanMonths: 0,
        condition: 'active',
        notes: 'Soğuk hava gönderimleri için kritik seviyede.',
      },
      {
        itemType: 'demirbas',
        category: 'Akvaryum Tankı',
        name: 'Extra Clear Üretim Tankı (45x35x30)',
        quantity: 8,
        unit: 'adet',
        minThreshold: 0,
        unitCost: 1400,
        purchaseDate: monthsAgo(5, 3),
        lifespanMonths: 60,
        condition: 'active',
        notes: 'T-01 ile T-08 arası aktif üretim seti.',
      },
      {
        itemType: 'demirbas',
        category: 'RO Su Arıtma',
        name: '5 Aşamalı Akvaryum RO Cihazı (75 GPD)',
        quantity: 1,
        unit: 'adet',
        minThreshold: 0,
        unitCost: 4400,
        purchaseDate: monthsAgo(5, 4),
        lifespanMonths: 36,
        condition: 'active',
        notes: 'Çıkış TDS 0-3 ppm aralığında.',
      },
      {
        itemType: 'demirbas',
        category: 'Hava Motoru',
        name: 'Hailea V-20 Merkezi Hava Pompası',
        quantity: 1,
        unit: 'adet',
        minThreshold: 0,
        unitCost: 2950,
        purchaseDate: monthsAgo(5, 5),
        lifespanMonths: 48,
        condition: 'active',
        notes: 'Tüm tanklara merkezi hava dağıtımı.',
      },
      {
        itemType: 'demirbas',
        category: 'Isıtıcı & Soğutucu',
        name: 'Eheim Jager 100W Yedek Isıtıcı',
        quantity: 2,
        unit: 'adet',
        minThreshold: 0,
        unitCost: 1150,
        purchaseDate: monthsAgo(4, 12),
        lifespanMonths: 36,
        condition: 'spare',
        notes: 'Sulawesi ve acil durumlar için yedek stokta.',
      },
      {
        itemType: 'demirbas',
        category: 'TDS / pH Ölçer',
        name: 'Kalibrasyonlu Dijital pH Metre',
        quantity: 1,
        unit: 'adet',
        minThreshold: 0,
        unitCost: 1950,
        purchaseDate: monthsAgo(5, 6),
        lifespanMonths: 24,
        condition: 'maintenance',
        notes: 'Prob kalibrasyon sıvısı yenilenecek.',
      },
    ];

    for (const inv of sampleInventory) {
      const id = generateId('inv');
      const itemType = inv.itemType === 'demirbas' ? 'demirbas' : 'sarf';
      batch2.set(doc(db, 'inventoryItems', id), {
        userId: uid,
        itemType,
        ...sanitizeInventoryFields(inv),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Comprehensive 6-month transactions covering ALL 6 txTypes, ALL 4 shipping methods,
    // shippingCost, packagingCost, shippingFeeCollected, purchaseSource ("Kimden Alındı"),
    // and counterparty ("Kime Satıldı")
    const sampleTxs: TransactionInput[] = [
      // --- 5 Ay Önce (Kurulum + İlk Alımlar) ---
      {
        txType: 'buy_equipment',
        date: monthsAgo(5, 3),
        colonyId: '',
        itemLabel: '8x Üretim Tankı + RO Cihazı + Merkezi Hava Seti',
        genus: 'Genel',
        quantity: 1,
        unitPrice: 18550,
        totalAmount: 18550,
        counterparty: 'AkvaTeknik Tedarik',
        purchaseSource: 'AkvaTeknik Tedarik',
        notes: 'Ana üretimhane demirbaş kurulumu.',
      },
      {
        txType: 'buy_livestock',
        date: monthsAgo(5, 8),
        colonyId: col1,
        itemLabel: 'Crystal Red PRL',
        genus: 'Caridina',
        quantity: 20,
        unitPrice: 185,
        totalAmount: 3700,
        counterparty: 'Bursa Karides Çiftliği',
        purchaseSource: 'Bursa Karides Çiftliği',
        notes: 'Başlangıç damızlık PRL grubu.',
      },
      {
        txType: 'buy_livestock',
        date: monthsAgo(5, 9),
        colonyId: col2,
        itemLabel: 'Blue Bolt Taiwan Bee',
        genus: 'Caridina',
        quantity: 16,
        unitPrice: 245,
        totalAmount: 3920,
        counterparty: 'Bursa Karides Çiftliği',
        purchaseSource: 'Bursa Karides Çiftliği',
        notes: 'Damızlık Blue Bolt kolonisi.',
      },
      {
        txType: 'buy_livestock',
        date: monthsAgo(5, 11),
        colonyId: col5,
        itemLabel: 'Blue Dream',
        genus: 'Neocaridina',
        quantity: 30,
        unitPrice: 45,
        totalAmount: 1350,
        counterparty: 'İzmir Hobici',
        purchaseSource: 'İzmir Hobici',
        notes: 'Seçme mavi damızlıklar.',
      },
      {
        txType: 'buy_consumable',
        date: monthsAgo(5, 12),
        colonyId: '',
        itemLabel: 'ADA Soil + Mineral GH+ ve Başlangıç Yemleri',
        genus: 'Genel',
        quantity: 1,
        unitPrice: 4250,
        totalAmount: 4250,
        counterparty: 'AquaStore TR',
        purchaseSource: 'AquaStore TR',
        notes: 'İlk kurulum sarf malzeme paketi.',
      },
      {
        txType: 'operating_expense',
        date: monthsAgo(5, 25),
        colonyId: '',
        itemLabel: 'Aylık Elektrik + Su Faturası',
        genus: 'Genel',
        quantity: 1,
        unitPrice: 1420,
        totalAmount: 1420,
        counterparty: 'Sabit İşletme',
        purchaseSource: 'Sabit İşletme',
        notes: 'İlk ay sabit gider.',
      },

      // --- 4 Ay Önce (Yeni Türler + İlk Satışlar) ---
      {
        txType: 'buy_livestock',
        date: monthsAgo(4, 4),
        colonyId: col6,
        itemLabel: 'Bloody Mary',
        genus: 'Neocaridina',
        quantity: 25,
        unitPrice: 55,
        totalAmount: 1375,
        counterparty: 'İzmir Hobici',
        purchaseSource: 'İzmir Hobici',
        notes: 'Koyu kırmızı damızlık hat.',
      },
      {
        txType: 'buy_livestock',
        date: monthsAgo(4, 6),
        colonyId: col3,
        itemLabel: 'Galaxy Fishbone Pinto',
        genus: 'Caridina',
        quantity: 12,
        unitPrice: 390,
        totalAmount: 4680,
        counterparty: 'Ankara Toptancı',
        purchaseSource: 'Ankara Toptancı',
        notes: 'Üst segment Pinto seçkisi.',
      },
      {
        txType: 'buy_equipment',
        date: monthsAgo(4, 12),
        colonyId: '',
        itemLabel: '2x Eheim Jager 100W Isıtıcı',
        genus: 'Genel',
        quantity: 2,
        unitPrice: 1150,
        totalAmount: 2300,
        counterparty: 'AkvaTeknik Tedarik',
        purchaseSource: 'AkvaTeknik Tedarik',
        notes: 'Yedek ısıtıcı yatırımı.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(4, 19),
        colonyId: col5,
        itemLabel: 'Blue Dream',
        genus: 'Neocaridina',
        quantity: 40,
        unitPrice: 95,
        totalAmount: 3800,
        counterparty: 'Ankara Akvaryum',
        shippingMethod: 'kargo_strafor',
        shippingCost: 165,
        packagingCost: 55,
        shippingFeeCollected: 180,
        notes: 'İlk şehir dışı toptan gönderim.',
      },
      {
        txType: 'sale_consumable',
        date: monthsAgo(4, 22),
        colonyId: '',
        itemLabel: 'SaltyShrimp GH+ Bölünmüş (50g)',
        genus: 'Genel',
        quantity: 3,
        unitPrice: 360,
        totalAmount: 1080,
        counterparty: 'Mert Kaya',
        shippingMethod: 'kargo',
        shippingCost: 95,
        packagingCost: 0,
        shippingFeeCollected: 100,
        notes: 'Bölünmüş mineral paketi satışı.',
      },
      {
        txType: 'operating_expense',
        date: monthsAgo(4, 26),
        colonyId: '',
        itemLabel: 'Aylık Elektrik + Su + RO Filtre Bakımı',
        genus: 'Genel',
        quantity: 1,
        unitPrice: 1640,
        totalAmount: 1640,
        counterparty: 'Sabit İşletme',
        purchaseSource: 'Sabit İşletme',
        notes: 'Ön filtre kartuş değişimi dahil.',
      },

      // --- 3 Ay Önce ---
      {
        txType: 'buy_livestock',
        date: monthsAgo(3, 5),
        colonyId: col4,
        itemLabel: 'Red Fancy Tiger',
        genus: 'Caridina',
        quantity: 15,
        unitPrice: 260,
        totalAmount: 3900,
        counterparty: 'Bursa Karides Çiftliği',
        purchaseSource: 'Bursa Karides Çiftliği',
        notes: 'Yeni kaplan koloni kurulumu.',
      },
      {
        txType: 'buy_livestock',
        date: monthsAgo(3, 7),
        colonyId: col7,
        itemLabel: 'Yellow Neon Stripe',
        genus: 'Neocaridina',
        quantity: 22,
        unitPrice: 50,
        totalAmount: 1100,
        counterparty: 'İzmir Hobici',
        purchaseSource: 'İzmir Hobici',
        notes: 'Sarı neon hat başlangıcı.',
      },
      {
        txType: 'buy_consumable',
        date: monthsAgo(3, 10),
        colonyId: '',
        itemLabel: 'Bacter AE + Mineral GH+ + Test Kiti',
        genus: 'Genel',
        quantity: 1,
        unitPrice: 2890,
        totalAmount: 2890,
        counterparty: 'AquaStore TR',
        purchaseSource: 'AquaStore TR',
        notes: '3 aylık sarf malzeme takviyesi.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(3, 16),
        colonyId: col1,
        itemLabel: 'Crystal Red PRL',
        genus: 'Caridina',
        quantity: 20,
        unitPrice: 320,
        totalAmount: 6400,
        counterparty: 'İstanbul Hobici Grubu',
        shippingMethod: 'elden',
        shippingCost: 0,
        packagingCost: 0,
        shippingFeeCollected: 0,
        notes: 'Atölyeden elden teslimat.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(3, 21),
        colonyId: col6,
        itemLabel: 'Bloody Mary',
        genus: 'Neocaridina',
        quantity: 35,
        unitPrice: 115,
        totalAmount: 4025,
        counterparty: 'Kadıköy Petshop',
        shippingMethod: 'elden',
        shippingCost: 0,
        packagingCost: 0,
        shippingFeeCollected: 0,
        notes: 'Petshop düzenli alımı.',
      },
      {
        txType: 'operating_expense',
        date: monthsAgo(3, 27),
        colonyId: '',
        itemLabel: 'Aylık Elektrik + Su Gideri',
        genus: 'Genel',
        quantity: 1,
        unitPrice: 1580,
        totalAmount: 1580,
        counterparty: 'Sabit İşletme',
        purchaseSource: 'Sabit İşletme',
        notes: 'Rutin aylık fatura.',
      },

      // --- 2 Ay Önce ---
      {
        txType: 'buy_livestock',
        date: monthsAgo(2, 5),
        colonyId: col8,
        itemLabel: 'Cardinal Sulawesi',
        genus: 'Sulawesi',
        quantity: 14,
        unitPrice: 310,
        totalAmount: 4340,
        counterparty: 'Ankara Toptancı',
        purchaseSource: 'Ankara Toptancı',
        notes: 'Sulawesi özel tank kurulumu.',
      },
      {
        txType: 'buy_consumable',
        date: monthsAgo(2, 11),
        colonyId: '',
        itemLabel: 'Sulawesi Mineral 8.5 + Aktif Toprak',
        genus: 'Genel',
        quantity: 1,
        unitPrice: 2150,
        totalAmount: 2150,
        counterparty: 'AquaStore TR',
        purchaseSource: 'AquaStore TR',
        notes: 'Sulawesi ve yedek toprak stoğu.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(2, 14),
        colonyId: col2,
        itemLabel: 'Blue Bolt Taiwan Bee',
        genus: 'Caridina',
        quantity: 18,
        unitPrice: 430,
        totalAmount: 7740,
        counterparty: 'Eskişehir Üretici',
        shippingMethod: 'kargo_strafor_isitici',
        shippingCost: 190,
        packagingCost: 110,
        shippingFeeCollected: 250,
        notes: 'Soğuk hava ısıtıcı petli özel paket.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(2, 19),
        colonyId: col5,
        itemLabel: 'Blue Dream',
        genus: 'Neocaridina',
        quantity: 55,
        unitPrice: 92,
        totalAmount: 5060,
        counterparty: 'Bursa Petshop',
        shippingMethod: 'kargo_strafor',
        shippingCost: 175,
        packagingCost: 60,
        shippingFeeCollected: 200,
        notes: 'Toptan 55 adet gönderim.',
      },
      {
        txType: 'sale_consumable',
        date: monthsAgo(2, 23),
        colonyId: '',
        itemLabel: 'GlasGarten Bacter AE Bölünmüş (10g)',
        genus: 'Genel',
        quantity: 5,
        unitPrice: 245,
        totalAmount: 1225,
        counterparty: 'Selin Demir',
        shippingMethod: 'kargo',
        shippingCost: 90,
        packagingCost: 0,
        shippingFeeCollected: 0,
        notes: 'Ücretsiz kargo kampanyalı yem satışı.',
      },
      {
        txType: 'operating_expense',
        date: monthsAgo(2, 26),
        colonyId: '',
        itemLabel: 'Aylık Elektrik + Su + Isıtma Farkı',
        genus: 'Genel',
        quantity: 1,
        unitPrice: 1790,
        totalAmount: 1790,
        counterparty: 'Sabit İşletme',
        purchaseSource: 'Sabit İşletme',
        notes: 'Sulawesi yüksek ısı tüketimi dahil.',
      },

      // --- 1 Ay Önce ---
      {
        txType: 'buy_consumable',
        date: monthsAgo(1, 4),
        colonyId: '',
        itemLabel: 'Strafor Kutu + Nefes Alan Poşet + Isıtıcı Pet',
        genus: 'Genel',
        quantity: 1,
        unitPrice: 2680,
        totalAmount: 2680,
        counterparty: 'AkvaTeknik Tedarik',
        purchaseSource: 'AkvaTeknik Tedarik',
        notes: 'Kış sezonu canlı kargo paketleme stoğu.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(1, 8),
        colonyId: col3,
        itemLabel: 'Galaxy Fishbone Pinto',
        genus: 'Caridina',
        quantity: 10,
        unitPrice: 680,
        totalAmount: 6800,
        counterparty: 'Caner Yılmaz',
        shippingMethod: 'kargo_strafor_isitici',
        shippingCost: 195,
        packagingCost: 115,
        shippingFeeCollected: 300,
        notes: 'Seçme yüksek desenli 10 adet gönderim.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(1, 13),
        colonyId: col4,
        itemLabel: 'Red Fancy Tiger',
        genus: 'Caridina',
        quantity: 14,
        unitPrice: 450,
        totalAmount: 6300,
        counterparty: 'Antalya Akvaryum',
        shippingMethod: 'kargo_strafor',
        shippingCost: 185,
        packagingCost: 65,
        shippingFeeCollected: 250,
        notes: 'Kargo ücreti alıcıdan tahsil edildi.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(1, 18),
        colonyId: col7,
        itemLabel: 'Yellow Neon Stripe',
        genus: 'Neocaridina',
        quantity: 35,
        unitPrice: 105,
        totalAmount: 3675,
        counterparty: 'İzmir Hobi Kulübü',
        shippingMethod: 'kargo_strafor_isitici',
        shippingCost: 190,
        packagingCost: 105,
        shippingFeeCollected: 220,
        notes: 'Grup alımı canlı gönderimi.',
      },
      {
        txType: 'sale_consumable',
        date: monthsAgo(1, 21),
        colonyId: '',
        itemLabel: 'SaltyShrimp GH+ + Shirakura Yem Seti',
        genus: 'Genel',
        quantity: 4,
        unitPrice: 490,
        totalAmount: 1960,
        counterparty: 'Emre Aydın',
        shippingMethod: 'kargo',
        shippingCost: 105,
        packagingCost: 0,
        shippingFeeCollected: 110,
        notes: 'Başlangıç bakım seti satışı.',
      },
      {
        txType: 'operating_expense',
        date: monthsAgo(1, 26),
        colonyId: '',
        itemLabel: 'Aylık Elektrik + Su + Raf Bakımı',
        genus: 'Genel',
        quantity: 1,
        unitPrice: 1850,
        totalAmount: 1850,
        counterparty: 'Sabit İşletme',
        purchaseSource: 'Sabit İşletme',
        notes: 'Aylık rutin işletme gideri.',
      },

      // --- Bu Ay (Güncel Dönem) ---
      {
        txType: 'operating_expense',
        date: monthsAgo(0, 2),
        colonyId: '',
        itemLabel: 'Aylık Elektrik + Su Faturası',
        genus: 'Genel',
        quantity: 1,
        unitPrice: 1890,
        totalAmount: 1890,
        counterparty: 'Sabit İşletme',
        purchaseSource: 'Sabit İşletme',
        notes: 'Kış ısıtma dahil aylık işletme gideri.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(0, 5),
        colonyId: col1,
        itemLabel: 'Crystal Red PRL',
        genus: 'Caridina',
        quantity: 24,
        unitPrice: 325,
        totalAmount: 7800,
        counterparty: 'İstanbul Hobici Grubu',
        shippingMethod: 'elden',
        shippingCost: 0,
        packagingCost: 0,
        shippingFeeCollected: 0,
        notes: 'Elden teslimat, nakit tahsilat.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(0, 9),
        colonyId: col8,
        itemLabel: 'Cardinal Sulawesi',
        genus: 'Sulawesi',
        quantity: 8,
        unitPrice: 540,
        totalAmount: 4320,
        counterparty: 'Hakan Özkan',
        shippingMethod: 'kargo_strafor_isitici',
        shippingCost: 210,
        packagingCost: 120,
        shippingFeeCollected: 320,
        notes: 'Çift ısıtıcı petli özel Sulawesi gönderimi.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(0, 14),
        colonyId: col6,
        itemLabel: 'Bloody Mary',
        genus: 'Neocaridina',
        quantity: 45,
        unitPrice: 115,
        totalAmount: 5175,
        counterparty: 'Kadıköy Petshop',
        shippingMethod: 'elden',
        shippingCost: 0,
        packagingCost: 0,
        shippingFeeCollected: 0,
        notes: 'Aylık düzenli petshop siparişi.',
      },
      {
        txType: 'sale_consumable',
        date: monthsAgo(0, 17),
        colonyId: '',
        itemLabel: 'SaltyShrimp Mineral GH+ (50g) + Bacter AE (10g)',
        genus: 'Genel',
        quantity: 3,
        unitPrice: 590,
        totalAmount: 1770,
        counterparty: 'Deniz Arslan',
        shippingMethod: 'kargo',
        shippingCost: 100,
        packagingCost: 0,
        shippingFeeCollected: 100,
        notes: 'Karma bakım paketi gönderimi.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(0, 21),
        colonyId: col2,
        itemLabel: 'Blue Bolt Taiwan Bee',
        genus: 'Caridina',
        quantity: 16,
        unitPrice: 435,
        totalAmount: 6960,
        counterparty: 'Ankara Akvaryum',
        shippingMethod: 'kargo_strafor_isitici',
        shippingCost: 205,
        packagingCost: 115,
        shippingFeeCollected: 280,
        notes: 'Yüksek mavi seçki gönderimi.',
      },
    ];

    for (const tx of sampleTxs) {
      const id = generateId('tx');
      batch2.set(doc(db, 'transactions', id), {
        userId: uid,
        ...sanitizeTransactionFields(tx),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch2.commit();

    return {
      coloniesAdded: sampleColonies.length,
      inventoryAdded: sampleInventory.length,
      transactionsAdded: sampleTxs.length,
      shortcutsAdded: sampleShortcuts.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'batch_seed');
  }
}

// --- Custom "Kimden Alındı" Shortcuts ---
export async function createPurchaseShortcut(uid: string, label: string): Promise<string> {
  const cleaned = clampTitleCase(label, SCHEMA_LIMITS.PURCHASE_SOURCE_MAX, '');
  if (!cleaned) return '';
  const id = generateId('ps');
  const path = `purchaseShortcuts/${id}`;
  try {
    await setDoc(doc(db, 'purchaseShortcuts', id), {
      userId: uid,
      label: cleaned,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deletePurchaseShortcut(shortcutId: string): Promise<void> {
  const path = `purchaseShortcuts/${shortcutId}`;
  try {
    await deleteDoc(doc(db, 'purchaseShortcuts', shortcutId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function getColoniesCollection() {
  return collection(db, 'colonies');
}
export function getInventoryCollection() {
  return collection(db, 'inventoryItems');
}
export function getTransactionsCollection() {
  return collection(db, 'transactions');
}
export function getPurchaseShortcutsCollection() {
  return collection(db, 'purchaseShortcuts');
}
export function getUserProfileDoc(uid: string) {
  return doc(db, 'users', uid);
}

// --- Workspace Reset Password Guard & Full Data Reset ---
const RESET_GUARD_DOC_ID = 'resetGuard';

export async function getResetSecuritySettings(): Promise<WorkspaceResetSecurity | null> {
  const path = `workspaceSettings/${RESET_GUARD_DOC_ID}`;
  try {
    const snap = await getDoc(doc(db, 'workspaceSettings', RESET_GUARD_DOC_ID));
    if (!snap.exists()) return null;
    const data = snap.data() as Omit<WorkspaceResetSecurity, 'id'>;
    return {
      id: snap.id,
      userId: data.userId,
      passwordHash: data.passwordHash,
      passwordSalt: data.passwordSalt,
      iterations: data.iterations,
      createdAt: data.createdAt ?? null,
      updatedAt: data.updatedAt ?? null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveResetSecuritySettings(
  uid: string,
  payload: { passwordHash: string; passwordSalt: string; iterations: number },
  exists: boolean
): Promise<void> {
  const path = `workspaceSettings/${RESET_GUARD_DOC_ID}`;
  const ref = doc(db, 'workspaceSettings', RESET_GUARD_DOC_ID);
  try {
    if (exists) {
      await updateDoc(ref, {
        passwordHash: payload.passwordHash,
        passwordSalt: payload.passwordSalt,
        iterations: payload.iterations,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        userId: uid,
        passwordHash: payload.passwordHash,
        passwordSalt: payload.passwordSalt,
        iterations: payload.iterations,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

async function deleteAllInCollection(collectionName: string): Promise<number> {
  const CHUNK_SIZE = 200;
  let totalDeleted = 0;

  while (true) {
    const snap = await getDocs(query(collection(db, collectionName), limit(CHUNK_SIZE)));
    if (snap.empty) break;

    const batch = writeBatch(db);
    snap.docs.forEach((docSnap) => {
      batch.delete(docSnap.ref);
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `batch_reset_${collectionName}`);
    }
    totalDeleted += snap.size;
    if (snap.size < CHUNK_SIZE) break;
  }

  return totalDeleted;
}

export interface ResetHatcheryResult {
  coloniesDeleted: number;
  inventoryDeleted: number;
  transactionsDeleted: number;
  shortcutsDeleted: number;
  breedingLogsDeleted: number;
}

export async function resetAllHatcheryData(): Promise<ResetHatcheryResult> {
  const transactionsDeleted = await deleteAllInCollection('transactions');
  const breedingLogsDeleted = await deleteAllInCollection('breedingLogs');
  const inventoryDeleted = await deleteAllInCollection('inventoryItems');
  const shortcutsDeleted = await deleteAllInCollection('purchaseShortcuts');
  const coloniesDeleted = await deleteAllInCollection('colonies');

  return {
    coloniesDeleted,
    inventoryDeleted,
    transactionsDeleted,
    shortcutsDeleted,
    breedingLogsDeleted,
  };
}

export type { PurchaseShortcut, UserProfile, WorkspaceResetSecurity };
