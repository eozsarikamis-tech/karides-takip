import type { Timestamp } from 'firebase/firestore';

export type SpeciesGroup = string;
export const DEFAULT_SPECIES_GROUPS = ['Caridina', 'Neocaridina'] as const;

export type InventoryType = 'sarf' | 'demirbas';
export type InventoryCondition = 'active' | 'spare' | 'maintenance' | 'retired';
export type TransactionType =
  | 'sale_livestock'
  | 'sale_consumable'
  | 'buy_livestock'
  | 'buy_consumable'
  | 'buy_equipment'
  | 'operating_expense';
export type TransactionDirection = 'income' | 'expense';
export type ShippingMethod =
  | ''
  | 'elden'
  | 'kargo'
  | 'kargo_strafor'
  | 'kargo_strafor_isitici';
export type NavSection = 'overview' | 'colonies' | 'trades' | 'inventory' | 'finance';
export type FinanceTab = 'summary' | 'monthly';

// Validation constants synchronized verbatim with firebase-blueprint.json
export const SCHEMA_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  DATE_PATTERN: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  HATCHERY_NAME_MAX: 80,
  TANK_CODE_MAX: 24,
  NAME_MAX: 80,
  GENUS_MAX: 40,
  CATEGORY_MAX: 40,
  UNIT_MAX: 20,
  ITEM_LABEL_MAX: 100,
  COUNTERPARTY_MAX: 80,
  PURCHASE_SOURCE_MAX: 80,
  NOTES_MAX: 400,
} as const;

export interface UserProfile {
  id: string;
  userId: string;
  hatcheryName: string;
  monthlyOverhead: number;
  targetTankCount: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Colony {
  id: string;
  userId: string;
  name: string;
  genus: SpeciesGroup;
  initialCount: number;
  currentCount: number;
  avgBuyPrice: number;
  avgUnitCost?: number;
  targetSellPrice: number;
  notes: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface InventoryItem {
  id: string;
  userId: string;
  itemType: InventoryType;
  category: string;
  name: string;
  quantity: number;
  unit: string;
  minThreshold: number;
  unitCost: number;
  purchaseDate: string;
  lifespanMonths: number;
  condition: InventoryCondition;
  notes: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Transaction {
  id: string;
  userId: string;
  txType: TransactionType;
  direction: TransactionDirection;
  date: string;
  colonyId: string;
  itemLabel: string;
  genus: SpeciesGroup;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  counterparty: string;
  purchaseSource?: string;
  shippingMethod?: ShippingMethod;
  shippingCost?: number;
  packagingCost?: number;
  shippingFeeCollected?: number;
  notes: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PurchaseShortcut {
  id: string;
  userId: string;
  label: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface WorkspaceResetSecurity {
  id: string;
  userId: string;
  passwordHash: string;
  passwordSalt: string;
  iterations: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export const SHIPPING_METHOD_OPTIONS: ReadonlyArray<{
  value: Exclude<ShippingMethod, ''>;
  label: string;
}> = [
  { value: 'elden', label: 'Elden' },
  { value: 'kargo', label: 'Kargo' },
  { value: 'kargo_strafor', label: 'Kargo + Strafor' },
  { value: 'kargo_strafor_isitici', label: 'Kargo + Strafor + Isıtıcı Pet' },
];

export const SHIPPING_METHOD_LABELS: Record<Exclude<ShippingMethod, ''>, string> = {
  elden: 'Elden',
  kargo: 'Kargo',
  kargo_strafor: 'Kargo + Strafor',
  kargo_strafor_isitici: 'Kargo + Strafor + Isıtıcı Pet',
};

export const CONDITION_LABELS: Record<InventoryCondition, string> = {
  active: 'Kullanımda',
  spare: 'Yedek',
  maintenance: 'Bakımda',
  retired: 'Kullanım Dışı',
};

export const TX_TYPE_LABELS: Record<TransactionType, string> = {
  sale_livestock: 'Canlı Satışı',
  sale_consumable: 'Sarf Satışı',
  buy_livestock: 'Canlı Alımı',
  buy_consumable: 'Sarf Alımı',
  buy_equipment: 'Demirbaş Alımı',
  operating_expense: 'İşletme Gideri',
};

export const SARF_UNIT_OPTIONS = [
  { value: 'Gr', label: 'Gram', short: 'Gr' },
  { value: 'Lt', label: 'Litre', short: 'Lt' },
  { value: 'Ad', label: 'Adet', short: 'Ad' },
  { value: 'Kg', label: 'Kilogram', short: 'Kg' },
  { value: 'Mt', label: 'Metre', short: 'Mt' },
] as const;

export type SarfUnit = (typeof SARF_UNIT_OPTIONS)[number]['value'];

export function formatUnitShort(unit: string): string {
  const trimmed = (unit || '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLocaleLowerCase('tr-TR');
  if (lower === 'g' || lower === 'gr' || lower === 'gram') return 'Gr';
  if (lower === 'l' || lower === 'lt' || lower === 'litre') return 'Lt';
  if (lower === 'ad' || lower === 'adt' || lower === 'adet') return 'Ad';
  if (lower === 'kg' || lower === 'kilogram') return 'Kg';
  if (lower === 'm' || lower === 'mt' || lower === 'metre') return 'Mt';
  if (lower === 'ml') return 'Ml';
  return trimmed.charAt(0).toLocaleUpperCase('tr-TR') + trimmed.slice(1);
}

export function isSmallMassUnit(unit: string): boolean {
  const lower = (unit || '').trim().toLocaleLowerCase('tr-TR');
  return lower === 'g' || lower === 'gr' || lower === 'gram' || lower === 'ml';
}

export const DEMIRBAS_CATEGORIES = [
  'Akvaryum Tankı',
  'RO Su Arıtma',
  'Filtre & Pipo',
  'Hava Motoru',
  'LED Aydınlatma',
  'Isıtıcı & Soğutucu',
  'TDS / pH Ölçer',
  'Raf & Stand',
  'Diğer Demirbaş',
] as const;
