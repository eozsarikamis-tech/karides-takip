import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  type Colony,
  type InventoryItem,
  SCHEMA_LIMITS,
  type Transaction,
  type UserProfile,
} from '../types';
import {
  type ColonyCostMetrics,
  computeInitialUnitCost,
  getColonyCostMetrics,
} from '../utils/analytics';

function clampString(val: string, maxLen: number, fallback = ''): string {
  const cleaned = (val ?? '').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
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
    name: clampString(input.name, SCHEMA_LIMITS.NAME_MAX, 'Yeni Canlı'),
    genus: clampString(input.genus, SCHEMA_LIMITS.GENUS_MAX, 'Caridina'),
    initialCount,
    currentCount,
    avgBuyPrice,
    avgUnitCost: currentCount <= 0 ? 0 : clampNumber(Number(rawUnitCost.toFixed(2)), 0, 100000),
    targetSellPrice: clampNumber(input.targetSellPrice, 0, 100000),
    notes: clampString(input.notes, SCHEMA_LIMITS.NOTES_MAX, ''),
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
    category: clampString(input.category, SCHEMA_LIMITS.CATEGORY_MAX, 'Genel'),
    name: clampString(input.name, SCHEMA_LIMITS.NAME_MAX, 'Malzeme'),
    quantity: clampNumber(input.quantity, 0, 1000000),
    unit: clampString(input.unit, SCHEMA_LIMITS.UNIT_MAX, 'adet'),
    minThreshold: clampNumber(input.minThreshold, 0, 1000000),
    unitCost: clampNumber(input.unitCost, 0, 10000000),
    purchaseDate: sanitizeDate(input.purchaseDate),
    lifespanMonths: Math.round(clampNumber(input.lifespanMonths, 0, 600)),
    condition: (['active', 'spare', 'maintenance', 'retired'].includes(input.condition)
      ? input.condition
      : 'active') as InventoryItem['condition'],
    notes: clampString(input.notes, SCHEMA_LIMITS.NOTES_MAX, ''),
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

  return {
    txType,
    direction,
    date: sanitizeDate(input.date),
    colonyId,
    itemLabel: clampString(input.itemLabel, SCHEMA_LIMITS.ITEM_LABEL_MAX, 'Finansal İşlem'),
    genus: clampString(input.genus, SCHEMA_LIMITS.GENUS_MAX, 'Genel'),
    quantity,
    unitPrice,
    totalAmount,
    counterparty: clampString(input.counterparty, SCHEMA_LIMITS.COUNTERPARTY_MAX, ''),
    shippingMethod,
    shippingCost,
    packagingCost,
    shippingFeeCollected,
    notes: clampString(input.notes, SCHEMA_LIMITS.NOTES_MAX, ''),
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

// --- Seed Sample Hatchery Data ---
export async function seedSampleHatcheryData(
  uid: string,
  profileExists = false
): Promise<void> {
  const now = new Date();
  const monthsAgo = (m: number, day: number) => {
    const d = new Date(now.getFullYear(), now.getMonth() - m, day);
    return d.toISOString().slice(0, 10);
  };

  const col1 = generateId('col');
  const col2 = generateId('col');
  const col3 = generateId('col');
  const col4 = generateId('col');

  try {
    const batch1 = writeBatch(db);
    if (profileExists) {
      batch1.update(doc(db, 'users', uid), {
        hatcheryName: 'KaridesHane Üretim Atölyesi',
        monthlyOverhead: 1450,
        targetTankCount: 16,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch1.set(doc(db, 'users', uid), {
        userId: uid,
        hatcheryName: 'KaridesHane Üretim Atölyesi',
        monthlyOverhead: 1450,
        targetTankCount: 16,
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
          initialCount: 18,
          currentCount: 74,
          avgBuyPrice: 185,
          targetSellPrice: 320,
          notes: 'Damızlık PRL hattı.',
        },
      },
      {
        id: col2,
        data: {
          name: 'Blue Bolt Taiwan Bee',
          genus: 'Caridina',
          initialCount: 14,
          currentCount: 48,
          avgBuyPrice: 240,
          targetSellPrice: 420,
          notes: 'Yüksek mavi yoğunluklu hat.',
        },
      },
      {
        id: col3,
        data: {
          name: 'Blue Dream',
          genus: 'Neocaridina',
          initialCount: 25,
          currentCount: 138,
          avgBuyPrice: 45,
          targetSellPrice: 95,
          notes: 'Hızlı üreme ve yüksek talep.',
        },
      },
      {
        id: col4,
        data: {
          name: 'Bloody Mary',
          genus: 'Neocaridina',
          initialCount: 20,
          currentCount: 96,
          avgBuyPrice: 55,
          targetSellPrice: 115,
          notes: 'Stabil damızlık koloni.',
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
    await batch1.commit();

    const batch2 = writeBatch(db);

    const sampleInventory: InventoryItemInput[] = [
      {
        itemType: 'sarf',
        category: 'Mineral / GH+',
        name: 'SaltyShrimp Bee Shrimp Mineral GH+ (230g)',
        quantity: 140,
        unit: 'g',
        minThreshold: 60,
        unitCost: 4.5,
        purchaseDate: monthsAgo(2, 5),
        lifespanMonths: 0,
        condition: 'active',
        notes: 'Caridina RO suyu remineralizasyonu ve bölünmüş satış için.',
      },
      {
        itemType: 'sarf',
        category: 'Yem & Takviye',
        name: 'GlasGarten Bacter AE (70g)',
        quantity: 18,
        unit: 'g',
        minThreshold: 25,
        unitCost: 14.0,
        purchaseDate: monthsAgo(3, 14),
        lifespanMonths: 0,
        condition: 'active',
        notes: 'Kritik stok seviyesinin altında, yeniden sipariş verilmeli.',
      },
      {
        itemType: 'sarf',
        category: 'Aktif Toprak (Soil)',
        name: 'ADA Amazonia Ver.2 (9L)',
        quantity: 6,
        unit: 'L',
        minThreshold: 9,
        unitCost: 195,
        purchaseDate: monthsAgo(2, 20),
        lifespanMonths: 0,
        condition: 'active',
        notes: 'Yeni tank kurulumu için yedek toprak.',
      },
      {
        itemType: 'sarf',
        category: 'Kargo & Paketleme',
        name: 'Nefes Alan Karides Poşeti + Strafor Kutu',
        quantity: 38,
        unit: 'adet',
        minThreshold: 15,
        unitCost: 22,
        purchaseDate: monthsAgo(1, 2),
        lifespanMonths: 0,
        condition: 'active',
        notes: 'Şehir dışı canlı gönderim seti.',
      },
      {
        itemType: 'sarf',
        category: 'Kargo & Paketleme',
        name: 'Isıtıcı Pet (40 Saat Heat Pack)',
        quantity: 25,
        unit: 'adet',
        minThreshold: 10,
        unitCost: 45,
        purchaseDate: monthsAgo(1, 2),
        lifespanMonths: 0,
        condition: 'active',
        notes: 'Soğuk havalarda canlı kargo gönderimi için.',
      },
      {
        itemType: 'demirbas',
        category: 'Akvaryum Tankı',
        name: 'Extra Clear Üretim Tankı (45x35x30)',
        quantity: 4,
        unit: 'adet',
        minThreshold: 0,
        unitCost: 1350,
        purchaseDate: monthsAgo(4, 1),
        lifespanMonths: 60,
        condition: 'active',
        notes: 'T-01 ile T-04 arası aktif üretim seti.',
      },
      {
        itemType: 'demirbas',
        category: 'RO Su Arıtma',
        name: '5 Aşamalı Akvaryum RO Cihazı (75 GPD)',
        quantity: 1,
        unit: 'adet',
        minThreshold: 0,
        unitCost: 4200,
        purchaseDate: monthsAgo(4, 2),
        lifespanMonths: 36,
        condition: 'active',
        notes: 'Çıkış TDS 0-4 ppm.',
      },
      {
        itemType: 'demirbas',
        category: 'Hava Motoru',
        name: 'Hailea V-20 Merkezi Hava Pompası + Pipo Seti',
        quantity: 1,
        unit: 'adet',
        minThreshold: 0,
        unitCost: 2850,
        purchaseDate: monthsAgo(4, 3),
        lifespanMonths: 48,
        condition: 'active',
        notes: 'Merkezi hava hattı.',
      },
      {
        itemType: 'demirbas',
        category: 'TDS / pH Ölçer',
        name: 'HM Digital TDS-3 + Kalibrasyonlu pH Metre',
        quantity: 1,
        unit: 'adet',
        minThreshold: 0,
        unitCost: 1950,
        purchaseDate: monthsAgo(4, 3),
        lifespanMonths: 24,
        condition: 'active',
        notes: 'Haftalık su kontrol cihazları.',
      },
    ];

    for (const inv of sampleInventory) {
      const id = generateId('inv');
      batch2.set(doc(db, 'inventoryItems', id), {
        userId: uid,
        ...inv,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const sampleTxs: TransactionInput[] = [
      {
        txType: 'buy_equipment',
        date: monthsAgo(4, 2),
        colonyId: '',
        itemLabel: '4x Üretim Tankı + RO Cihazı + Hava Sistemi',
        genus: 'Genel',
        quantity: 1,
        unitPrice: 14400,
        totalAmount: 14400,
        counterparty: 'AkvaTeknik Tedarik',
        notes: 'Başlangıç seti demirbaş yatırımı.',
      },
      {
        txType: 'buy_livestock',
        date: monthsAgo(3, 5),
        colonyId: col1,
        itemLabel: 'Crystal Red PRL (Damızlık)',
        genus: 'Caridina',
        quantity: 18,
        unitPrice: 185,
        totalAmount: 3330,
        counterparty: 'Bursa Karides Çiftliği',
        notes: 'Damızlık başlangıç kolonisi.',
      },
      {
        txType: 'buy_livestock',
        date: monthsAgo(3, 6),
        colonyId: col2,
        itemLabel: 'Blue Bolt Taiwan Bee (Damızlık)',
        genus: 'Caridina',
        quantity: 14,
        unitPrice: 240,
        totalAmount: 3360,
        counterparty: 'Bursa Karides Çiftliği',
        notes: 'Blue Bolt damızlık.',
      },
      {
        txType: 'buy_livestock',
        date: monthsAgo(3, 8),
        colonyId: col3,
        itemLabel: 'Blue Dream (Damızlık)',
        genus: 'Neocaridina',
        quantity: 25,
        unitPrice: 45,
        totalAmount: 1125,
        counterparty: 'İzmir Hobici',
        notes: 'Seçme koloni.',
      },
      {
        txType: 'buy_consumable',
        date: monthsAgo(2, 5),
        colonyId: '',
        itemLabel: 'Mineral GH+, Bacter AE ve Aktif Toprak',
        genus: 'Genel',
        quantity: 1,
        unitPrice: 3180,
        totalAmount: 3180,
        counterparty: 'AquaStore TR',
        notes: '3 aylık sarf malzeme stoğu.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(2, 22),
        colonyId: col3,
        itemLabel: 'Blue Dream (Genç Damızlık)',
        genus: 'Neocaridina',
        quantity: 45,
        unitPrice: 95,
        totalAmount: 4275,
        counterparty: 'Ankara Akvaryum',
        shippingMethod: 'kargo_strafor',
        notes: 'Toptan 45 adet gönderim.',
      },
      {
        txType: 'operating_expense',
        date: monthsAgo(1, 1),
        colonyId: '',
        itemLabel: 'Aylık Elektrik + Su + Kargo',
        genus: 'Genel',
        quantity: 1,
        unitPrice: 1380,
        totalAmount: 1380,
        counterparty: 'Sabit İşletme',
        notes: 'Aylık rutin gider.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(1, 15),
        colonyId: col1,
        itemLabel: 'Crystal Red PRL',
        genus: 'Caridina',
        quantity: 22,
        unitPrice: 325,
        totalAmount: 7150,
        counterparty: 'İstanbul Hobici Grubu',
        shippingMethod: 'elden',
        notes: 'Bireysel + kulüp satışı.',
      },
      {
        txType: 'sale_consumable',
        date: monthsAgo(1, 20),
        colonyId: '',
        itemLabel: 'SaltyShrimp GH+ Bölünmüş Paket (50g)',
        genus: 'Genel',
        quantity: 4,
        unitPrice: 380,
        totalAmount: 1520,
        counterparty: 'Bireysel Hobiciler',
        shippingMethod: 'kargo',
        notes: 'Ek sarf malzeme satışı.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(1, 24),
        colonyId: col4,
        itemLabel: 'Bloody Mary',
        genus: 'Neocaridina',
        quantity: 35,
        unitPrice: 115,
        totalAmount: 4025,
        counterparty: 'Kadıköy Petshop',
        shippingMethod: 'elden',
        notes: 'Tek parti teslimat.',
      },
      {
        txType: 'operating_expense',
        date: monthsAgo(0, 2),
        colonyId: '',
        itemLabel: 'Aylık Elektrik + Su + Kargo',
        genus: 'Genel',
        quantity: 1,
        unitPrice: 1450,
        totalAmount: 1450,
        counterparty: 'Sabit İşletme',
        notes: 'Kış ısıtma farkı dahil.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(0, 10),
        colonyId: col2,
        itemLabel: 'Blue Bolt Taiwan Bee',
        genus: 'Caridina',
        quantity: 16,
        unitPrice: 430,
        totalAmount: 6880,
        counterparty: 'Eskişehir Üretici',
        shippingMethod: 'kargo_strafor_isitici',
        notes: 'Seçki satışı.',
      },
      {
        txType: 'sale_consumable',
        date: monthsAgo(0, 12),
        colonyId: '',
        itemLabel: 'GlasGarten Bacter AE Bölünmüş (10g)',
        genus: 'Genel',
        quantity: 3,
        unitPrice: 240,
        totalAmount: 720,
        counterparty: 'İstanbul Hobici',
        shippingMethod: 'kargo',
        notes: 'Yem + takviye satışı.',
      },
      {
        txType: 'sale_livestock',
        date: monthsAgo(0, 14),
        colonyId: col3,
        itemLabel: 'Blue Dream',
        genus: 'Neocaridina',
        quantity: 40,
        unitPrice: 98,
        totalAmount: 3920,
        counterparty: 'Bireysel Satışlar',
        shippingMethod: 'kargo_strafor_isitici',
        notes: '4 farklı hobi müşterisine gönderim.',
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
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'batch_seed');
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
export function getUserProfileDoc(uid: string) {
  return doc(db, 'users', uid);
}

export type { UserProfile };
