import * as XLSX from 'xlsx';
import {
  CONDITION_LABELS,
  SHIPPING_METHOD_LABELS,
  TX_TYPE_LABELS,
  type Colony,
  type InventoryCondition,
  type InventoryItem,
  type InventoryType,
  type ShippingMethod,
  type Transaction,
  type TransactionType,
} from '../types';
import type {
  ColonyInput,
  InventoryItemInput,
  TransactionInput,
} from '../services/hatcheryService';
import { getTransactionShippingCollected, todayISO } from './analytics';
import { toTurkishTitleCase } from './textFormat';

export interface ParsedExcelImport {
  fileName: string;
  colonies: ColonyInput[];
  inventory: InventoryItemInput[];
  transactions: TransactionInput[];
  skippedExamples: number;
  skippedDuplicates: {
    colonies: number;
    inventory: number;
    transactions: number;
  };
  warnings: string[];
}

function normalizeTR(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/\s+/g, ' ');
}

function cleanText(val: unknown): string {
  return String(val ?? '').trim();
}

function isExampleNote(note: string): boolean {
  return note.trim().toLocaleUpperCase('tr-TR').startsWith('[ÖRNEK]') ||
    note.trim().toUpperCase().startsWith('[ORNEK]');
}

export function parseTurkishNumber(val: unknown, fallback = 0): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : fallback;
  }
  const raw = String(val ?? '')
    .replace(/[₺\s]/g, '')
    .replace(/TL$/i, '')
    .trim();
  if (!raw) return fallback;

  let normalized = raw;
  const hasComma = normalized.includes(',');
  const hasDot = normalized.includes('.');

  if (hasComma && hasDot) {
    if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
      // Turkish format: 1.250,50
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      // English format: 1,250.50
      normalized = normalized.replace(/,/g, '');
    }
  } else if (hasComma) {
    normalized = normalized.replace(',', '.');
  } else if (hasDot && /^\d{1,3}(\.\d{3})+$/.test(normalized)) {
    // Turkish thousands separator without decimals: 1.500 or 14.400
    normalized = normalized.replace(/\./g, '');
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function parseExcelDate(val: unknown): { date: string; valid: boolean } {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return { date: `${y}-${m}-${d}`, valid: true };
  }

  if (typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 90000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return {
        date: `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`,
        valid: true,
      };
    }
  }

  const str = cleanText(val);
  if (!str) return { date: todayISO(), valid: false };

  // ISO YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD
  const isoMatch = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return {
      date: `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`,
      valid: true,
    };
  }

  // Turkish DD.MM.YYYY or DD/MM/YYYY or DD-MM-YYYY
  const trMatch = str.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (trMatch) {
    const [, d, m, y] = trMatch;
    return {
      date: `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`,
      valid: true,
    };
  }

  return { date: todayISO(), valid: false };
}

function parseTxType(val: unknown): TransactionType | null {
  const n = normalizeTR(val);
  if (!n) return null;
  if (
    n === 'sale_livestock' ||
    n.includes('canli satis') ||
    n.includes('karides satis') ||
    n === 'satis'
  ) {
    return 'sale_livestock';
  }
  if (n === 'sale_consumable' || n.includes('sarf satis') || n.includes('malzeme satis')) {
    return 'sale_consumable';
  }
  if (
    n === 'buy_livestock' ||
    n.includes('canli alim') ||
    n.includes('canli alis') ||
    n.includes('karides alim') ||
    n === 'alis' ||
    n === 'alim'
  ) {
    return 'buy_livestock';
  }
  if (
    n === 'buy_consumable' ||
    n.includes('sarf alim') ||
    n.includes('sarf alis') ||
    n.includes('malzeme alim') ||
    n.includes('yem alim')
  ) {
    return 'buy_consumable';
  }
  if (
    n === 'buy_equipment' ||
    n.includes('demirbas') ||
    n.includes('ekipman') ||
    n.includes('tank alim')
  ) {
    return 'buy_equipment';
  }
  if (
    n === 'operating_expense' ||
    n.includes('isletme') ||
    n.includes('gider') ||
    n.includes('fatura') ||
    n.includes('elektrik') ||
    n.includes('kira')
  ) {
    return 'operating_expense';
  }
  return null;
}

function parseShippingMethod(val: unknown): ShippingMethod {
  const n = normalizeTR(val);
  if (!n) return '';
  if (n === 'elden' || n.includes('elden')) return 'elden';
  if (
    n === 'kargo_strafor_isitici' ||
    n.includes('isitici') ||
    n.includes('heat') ||
    n.includes('pet')
  ) {
    return 'kargo_strafor_isitici';
  }
  if (n === 'kargo_strafor' || n.includes('strafor') || n.includes('kopuk')) {
    return 'kargo_strafor';
  }
  if (n === 'kargo' || n.includes('kargo')) return 'kargo';
  return '';
}

function parseInventoryType(val: unknown): InventoryType {
  const n = normalizeTR(val);
  if (n.includes('demirbas') || n.includes('ekipman') || n.includes('cihaz')) {
    return 'demirbas';
  }
  return 'sarf';
}

function parseCondition(val: unknown): InventoryCondition {
  const n = normalizeTR(val);
  if (n === 'spare' || n.includes('yedek')) return 'spare';
  if (n === 'maintenance' || n.includes('bakim')) return 'maintenance';
  if (n === 'retired' || n.includes('disi') || n.includes('hurda') || n.includes('pasif')) {
    return 'retired';
  }
  return 'active';
}

function getField(row: Record<string, unknown>, aliases: string[]): unknown {
  const keys = Object.keys(row);
  for (const alias of aliases) {
    const normAlias = normalizeTR(alias);
    const matchKey = keys.find((k) => normalizeTR(k) === normAlias);
    if (matchKey !== undefined && row[matchKey] !== undefined && cleanText(row[matchKey]) !== '') {
      return row[matchKey];
    }
  }
  // Partial prefix match fallback
  for (const alias of aliases) {
    const normAlias = normalizeTR(alias);
    const matchKey = keys.find((k) => normalizeTR(k).includes(normAlias));
    if (matchKey !== undefined && row[matchKey] !== undefined && cleanText(row[matchKey]) !== '') {
      return row[matchKey];
    }
  }
  return undefined;
}

function findSheetByNames(wb: XLSX.WorkBook, candidateNames: string[]): XLSX.WorkSheet | null {
  for (const candidate of candidateNames) {
    const normCand = normalizeTR(candidate);
    const matched = wb.SheetNames.find((s) => normalizeTR(s) === normCand);
    if (matched) return wb.Sheets[matched];
  }
  for (const candidate of candidateNames) {
    const normCand = normalizeTR(candidate);
    const matched = wb.SheetNames.find((s) => normalizeTR(s).includes(normCand));
    if (matched) return wb.Sheets[matched];
  }
  return null;
}

function isRowCompletelyEmpty(row: Record<string, unknown>): boolean {
  return Object.values(row).every((v) => cleanText(v) === '');
}

function txDupKey(t: {
  date: string;
  txType: string;
  itemLabel: string;
  quantity: number;
  totalAmount: number;
}): string {
  return `${t.date}|${t.txType}|${normalizeTR(t.itemLabel)}|${Number(t.quantity.toFixed(2))}|${Number(
    t.totalAmount.toFixed(2)
  )}`;
}

function colonyDupKey(c: { name: string; genus: string }): string {
  return `${normalizeTR(c.name)}|${normalizeTR(c.genus)}`;
}

function invDupKey(i: { name: string; itemType: string }): string {
  return `${normalizeTR(i.name)}|${i.itemType}`;
}

export function downloadExcelTemplate(params: {
  mode: 'template' | 'with_data';
  colonies?: Colony[];
  inventory?: InventoryItem[];
  transactions?: Transaction[];
}): string {
  const wb = XLSX.utils.book_new();
  const today = todayISO();
  const [y, m, d] = today.split('-');
  const todayTR = `${d}.${m}.${y}`;

  // 1) İşlemler sheet
  const txHeaders = [
    'Tarih',
    'İşlem Türü',
    'Ürün / Açıklama',
    'Grup / Tür',
    'Miktar',
    'Toplam Fiyat (TL)',
    'Gönderim Şekli',
    'Alınan Kargo (TL)',
    'Ödenen Kargo (TL)',
    'Strafor / Isıtıcı (TL)',
    'Kimden Alındı',
    'Kime Satıldı',
    'Not',
  ];

  let txRows: Array<Array<string | number>>;
  if (params.mode === 'with_data' && params.transactions && params.transactions.length > 0) {
    txRows = [...params.transactions]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((t) => {
        const [ty, tm, td] = t.date.split('-');
        return [
          td && tm && ty ? `${td}.${tm}.${ty}` : t.date,
          TX_TYPE_LABELS[t.txType],
          t.itemLabel,
          t.genus,
          t.quantity,
          t.totalAmount,
          t.shippingMethod ? SHIPPING_METHOD_LABELS[t.shippingMethod] ?? '' : '',
          getTransactionShippingCollected(t),
          t.shippingCost ?? 0,
          t.packagingCost ?? 0,
          t.direction === 'expense' ? t.purchaseSource || t.counterparty || '' : '',
          t.direction === 'income' ? t.counterparty : '',
          t.notes,
        ];
      });
  } else {
    txRows = [
      [
        todayTR,
        'Canlı Alımı',
        'Blue Dream',
        'Neocaridina',
        25,
        1250,
        '',
        0,
        0,
        0,
        'Örnek Üretici',
        '',
        '[ÖRNEK] Kendi verilerinizi alta ekleyebilirsiniz, [ÖRNEK] satırlar otomatik atlanır.',
      ],
      [
        todayTR,
        'Canlı Satışı',
        'Blue Dream',
        'Neocaridina',
        15,
        1500,
        'Kargo + Strafor',
        150,
        120,
        25,
        '',
        'Örnek Alıcı',
        '[ÖRNEK] Birim fiyat toplam fiyattan otomatik hesaplanır.',
      ],
      [
        todayTR,
        'Sarf Alımı',
        'Strafor Kutu',
        'Genel',
        20,
        440,
        '',
        0,
        0,
        0,
        'Ambalaj Tedarik',
        '',
        '[ÖRNEK] Sarf malzeme alım örneği.',
      ],
      [
        todayTR,
        'İşletme Gideri',
        'Aylık Elektrik ve Su',
        'Genel',
        1,
        1200,
        '',
        0,
        0,
        0,
        'Sabit Gider',
        '',
        '[ÖRNEK] Sabit işletme gideri örneği.',
      ],
    ];
  }

  const wsTx = XLSX.utils.aoa_to_sheet([txHeaders, ...txRows]);
  wsTx['!cols'] = [
    { wch: 13 },
    { wch: 16 },
    { wch: 28 },
    { wch: 15 },
    { wch: 10 },
    { wch: 17 },
    { wch: 24 },
    { wch: 17 },
    { wch: 17 },
    { wch: 20 },
    { wch: 20 },
    { wch: 20 },
    { wch: 42 },
  ];
  XLSX.utils.book_append_sheet(wb, wsTx, 'İşlemler');

  // 2) Canlılar sheet
  const colHeaders = [
    'Canlı Adı',
    'Canlı Grubu',
    'Başlangıç Adedi',
    'Mevcut Adet',
    'Toplam Alış Maliyeti (TL)',
    'Not',
  ];

  let colRows: Array<Array<string | number>>;
  if (params.mode === 'with_data' && params.colonies && params.colonies.length > 0) {
    colRows = params.colonies.map((c) => [
      c.name,
      c.genus,
      c.initialCount,
      c.currentCount,
      Number(((c.initialCount || c.currentCount) * c.avgBuyPrice).toFixed(2)),
      c.notes,
    ]);
  } else {
    colRows = [
      [
        'Crystal Red PRL',
        'Caridina',
        20,
        65,
        3700,
        '[ÖRNEK] Birim alış maliyeti toplam maliyetten otomatik hesaplanır.',
      ],
      [
        'Blue Dream',
        'Neocaridina',
        25,
        110,
        1250,
        '[ÖRNEK] İsterseniz özel grup adı (örn. Salyangoz) yazabilirsiniz.',
      ],
    ];
  }

  const wsCol = XLSX.utils.aoa_to_sheet([colHeaders, ...colRows]);
  wsCol['!cols'] = [
    { wch: 24 },
    { wch: 16 },
    { wch: 16 },
    { wch: 14 },
    { wch: 24 },
    { wch: 44 },
  ];
  XLSX.utils.book_append_sheet(wb, wsCol, 'Canlılar');

  // 3) Envanter sheet
  const invHeaders = [
    'Tür',
    'Kategori',
    'Ürün Adı',
    'Miktar',
    'Birim',
    'Toplam Fiyat (TL)',
    'Alış Tarihi',
    'Kritik Stok',
    'Kullanım Ömrü (Ay)',
    'Durum',
    'Not',
  ];

  let invRows: Array<Array<string | number>>;
  if (params.mode === 'with_data' && params.inventory && params.inventory.length > 0) {
    invRows = params.inventory.map((i) => {
      const [iy, im, id] = i.purchaseDate.split('-');
      return [
        i.itemType === 'demirbas' ? 'Demirbaş' : 'Sarf',
        i.category,
        i.name,
        i.quantity,
        i.unit,
        Number((i.quantity * i.unitCost).toFixed(2)),
        id && im && iy ? `${id}.${im}.${iy}` : i.purchaseDate,
        i.minThreshold,
        i.lifespanMonths,
        CONDITION_LABELS[i.condition],
        i.notes,
      ];
    });
  } else {
    invRows = [
      [
        'Sarf',
        'Kargo & Paketleme',
        'Strafor Kutu',
        30,
        'adet',
        660,
        todayTR,
        10,
        0,
        'Kullanımda',
        '[ÖRNEK] Birim fiyat otomatik hesaplanır.',
      ],
      [
        'Demirbaş',
        'Akvaryum Tankı',
        'Üretim Tankı 45x35x30',
        4,
        'adet',
        5400,
        todayTR,
        0,
        60,
        'Kullanımda',
        '[ÖRNEK] Demirbaş örneği.',
      ],
    ];
  }

  const wsInv = XLSX.utils.aoa_to_sheet([invHeaders, ...invRows]);
  wsInv['!cols'] = [
    { wch: 12 },
    { wch: 20 },
    { wch: 28 },
    { wch: 10 },
    { wch: 10 },
    { wch: 17 },
    { wch: 13 },
    { wch: 12 },
    { wch: 18 },
    { wch: 14 },
    { wch: 36 },
  ];
  XLSX.utils.book_append_sheet(wb, wsInv, 'Envanter');

  // 4) Kılavuz sheet
  const guideRows = [
    ['KaridesHane Excel Veri Şablonu — Kullanım Kılavuzu', ''],
    ['', ''],
    ['Bölüm / Alan', 'Açıklama ve Kabul Edilen Değerler'],
    [
      'Genel Kural',
      'İstediğiniz sekmeleri (İşlemler, Canlılar, Envanter) doldurup dosyayı uygulamaya yükleyebilirsiniz. Boş bıraktığınız sekmeler atlanır.',
    ],
    [
      'Örnek Satırlar',
      'Not sütunu [ÖRNEK] ile başlayan satırlar yükleme sırasında otomatik atlanır. Silmenize gerek yoktur.',
    ],
    [
      'Otomatik Birim Fiyat',
      'Birim fiyat yazmanıza gerek yoktur. Miktar ve Toplam Fiyat (TL) yazdığınızda birim fiyat otomatik hesaplanır.',
    ],
    [
      'Tekrar Koruma',
      'Uygulamada zaten kayıtlı olan aynı tarih/tutar/ürün kayıtları tekrar eklenmez, sadece yeni satırlar aktarılır.',
    ],
    [
      'Tarih Formatı',
      '11.12.2026 veya 2026-12-11 yazabilirsiniz. Excel tarih biçimi de otomatik okunur.',
    ],
    [
      'İşlem Türü (İşlemler)',
      'Canlı Satışı · Sarf Satışı · Canlı Alımı · Sarf Alımı · Demirbaş Alımı · İşletme Gideri',
    ],
    [
      'Gönderim Şekli (Satışlar)',
      'Elden · Kargo · Kargo + Strafor · Kargo + Strafor + Isıtıcı Pet (Alış/Gider için boş bırakın)',
    ],
    [
      'Kimden Alındı (Alışlar)',
      'Ürünün alındığı kişi, üretici, petshop veya tedarikçi adı (Satışlar için boş bırakın)',
    ],
    [
      'Kime Satıldı (Satışlar)',
      'Ürünün satıldığı alıcı, müşteri veya petshop adı (Alışlar için boş bırakın)',
    ],
    ['Tür (Envanter)', 'Sarf veya Demirbaş'],
    ['Durum (Envanter)', 'Kullanımda · Yedek · Bakımda · Kullanım Dışı (boş bırakılırsa Kullanımda)'],
  ];

  const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
  wsGuide['!cols'] = [{ wch: 28 }, { wch: 86 }];
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Kılavuz');

  const filename =
    params.mode === 'with_data'
      ? `KaridesHane_Verilerim_${today}.xlsx`
      : 'KaridesHane_Veri_Sablonu.xlsx';
  XLSX.writeFile(wb, filename);
  return filename;
}

export async function parseExcelFileForImport(params: {
  file: File;
  existingColonies: Colony[];
  existingInventory: InventoryItem[];
  existingTransactions: Transaction[];
  skipExamples?: boolean;
}): Promise<ParsedExcelImport> {
  const {
    file,
    existingColonies,
    existingInventory,
    existingTransactions,
    skipExamples = true,
  } = params;

  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true });

  const warnings: string[] = [];
  let skippedExamples = 0;
  const skippedDuplicates = { colonies: 0, inventory: 0, transactions: 0 };

  const existingColKeys = new Set(existingColonies.map((c) => colonyDupKey(c)));
  const existingInvKeys = new Set(existingInventory.map((i) => invDupKey(i)));
  const existingTxKeys = new Set(existingTransactions.map((t) => txDupKey(t)));

  const colonies: ColonyInput[] = [];
  const inventory: InventoryItemInput[] = [];
  const transactions: TransactionInput[] = [];

  // 1) Parse Canlılar sheet
  const colSheet = findSheetByNames(wb, ['Canlılar', 'Canlilar', 'Koloniler', 'Colonies']);
  if (colSheet) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(colSheet, { defval: '' });
    rows.forEach((row, idx) => {
      if (isRowCompletelyEmpty(row)) return;
      const rowNum = idx + 2;
      const notes = cleanText(getField(row, ['Not', 'Notlar', 'Aciklama', 'Notes']));
      if (skipExamples && isExampleNote(notes)) {
        skippedExamples += 1;
        return;
      }

      const name = cleanText(getField(row, ['Canlı Adı', 'Canli Adi', 'Ad', 'Tür Adı', 'Name']));
      if (!name) {
        warnings.push(`Canlılar Satır ${rowNum}: Canlı adı boş olduğu için atlandı.`);
        return;
      }

      const genus = cleanText(getField(row, ['Canlı Grubu', 'Canli Grubu', 'Grup', 'Tür', 'Genus'])) || 'Caridina';
      const currentCount = Math.max(
        0,
        Math.round(parseTurkishNumber(getField(row, ['Mevcut Adet', 'Mevcut Stok', 'Stok', 'Adet']), 0))
      );
      const rawInit = getField(row, ['Başlangıç Adedi', 'Baslangic Adedi', 'Başlangıç']);
      const initialCount =
        rawInit !== undefined
          ? Math.max(0, Math.round(parseTurkishNumber(rawInit, currentCount)))
          : currentCount;

      const totalBuyRaw = getField(row, ['Toplam Alış Maliyeti (TL)', 'Toplam Alış (TL)', 'Toplam Fiyat (TL)', 'Toplam Alış']);
      const unitBuyRaw = getField(row, ['Birim Alış (TL)', 'Birim Fiyat (TL)', 'Ort. Alış']);

      let avgBuyPrice = 0;
      if (totalBuyRaw !== undefined) {
        const totalCost = Math.max(0, parseTurkishNumber(totalBuyRaw, 0));
        const divisor = initialCount > 0 ? initialCount : currentCount;
        avgBuyPrice = divisor > 0 ? Number((totalCost / divisor).toFixed(2)) : totalCost;
      } else if (unitBuyRaw !== undefined) {
        avgBuyPrice = Math.max(0, parseTurkishNumber(unitBuyRaw, 0));
      }

      const candidate: ColonyInput = {
        name: toTurkishTitleCase(name),
        genus: toTurkishTitleCase(genus),
        initialCount,
        currentCount,
        avgBuyPrice,
        targetSellPrice: 0,
        notes: toTurkishTitleCase(notes),
      };

      const dupKey = colonyDupKey(candidate);
      if (existingColKeys.has(dupKey)) {
        skippedDuplicates.colonies += 1;
        return;
      }
      existingColKeys.add(dupKey);
      colonies.push(candidate);
    });
  }

  // 2) Parse Envanter sheet
  const invSheet = findSheetByNames(wb, ['Envanter', 'Sarf', 'Inventory', 'Malzemeler']);
  if (invSheet) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(invSheet, { defval: '' });
    rows.forEach((row, idx) => {
      if (isRowCompletelyEmpty(row)) return;
      const rowNum = idx + 2;
      const notes = cleanText(getField(row, ['Not', 'Notlar', 'Notes']));
      if (skipExamples && isExampleNote(notes)) {
        skippedExamples += 1;
        return;
      }

      const name = cleanText(getField(row, ['Ürün Adı', 'Urun Adi', 'Ad', 'Malzeme', 'Name']));
      if (!name) {
        warnings.push(`Envanter Satır ${rowNum}: Ürün adı boş olduğu için atlandı.`);
        return;
      }

      const itemType = parseInventoryType(getField(row, ['Tür', 'Tur', 'Tip', 'ItemType']));
      const category =
        cleanText(getField(row, ['Kategori', 'Category'])) ||
        (itemType === 'demirbas' ? 'Diğer Demirbaş' : 'Diğer Sarf');
      const quantity = Math.max(
        0,
        parseTurkishNumber(getField(row, ['Miktar', 'Adet', 'Stok', 'Quantity']), 1)
      );
      const unit = cleanText(getField(row, ['Birim', 'Unit'])) || 'adet';

      const totalPriceRaw = getField(row, ['Toplam Fiyat (TL)', 'Toplam Tutar (TL)', 'Toplam Fiyat']);
      const unitCostRaw = getField(row, ['Birim Fiyat (TL)', 'Birim Maliyet (TL)', 'UnitCost']);

      let unitCost = 0;
      if (totalPriceRaw !== undefined) {
        const total = Math.max(0, parseTurkishNumber(totalPriceRaw, 0));
        unitCost = quantity > 0 ? Number((total / quantity).toFixed(2)) : total;
      } else if (unitCostRaw !== undefined) {
        unitCost = Math.max(0, parseTurkishNumber(unitCostRaw, 0));
      }

      const dateParsed = parseExcelDate(getField(row, ['Alış Tarihi', 'Alis Tarihi', 'Tarih']));
      const minThreshold = Math.max(
        0,
        parseTurkishNumber(getField(row, ['Kritik Stok', 'Min Stok']), 0)
      );
      const lifespanMonths = Math.max(
        0,
        Math.round(parseTurkishNumber(getField(row, ['Kullanım Ömrü (Ay)', 'Omur']), 0))
      );
      const condition = parseCondition(getField(row, ['Durum', 'Condition']));

      const candidate: InventoryItemInput = {
        itemType,
        category: toTurkishTitleCase(category),
        name: toTurkishTitleCase(name),
        quantity,
        unit,
        minThreshold,
        unitCost,
        purchaseDate: dateParsed.date,
        lifespanMonths,
        condition,
        notes: toTurkishTitleCase(notes),
      };

      const dupKey = invDupKey(candidate);
      if (existingInvKeys.has(dupKey)) {
        skippedDuplicates.inventory += 1;
        return;
      }
      existingInvKeys.add(dupKey);
      inventory.push(candidate);
    });
  }

  // 3) Parse İşlemler sheet (or fallback to first sheet for single-sheet CSV/Excel uploads)
  const txSheet =
    findSheetByNames(wb, ['İşlemler', 'Islemler', 'Alış Satış', 'Alis Satis', 'Transactions']) ??
    (!colSheet && !invSheet && wb.SheetNames.length > 0 ? wb.Sheets[wb.SheetNames[0]] : null);

  if (txSheet) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(txSheet, { defval: '' });
    rows.forEach((row, idx) => {
      if (isRowCompletelyEmpty(row)) return;
      const rowNum = idx + 2;
      const notes = cleanText(getField(row, ['Not', 'Notlar', 'Notes']));
      if (skipExamples && isExampleNote(notes)) {
        skippedExamples += 1;
        return;
      }

      const rawTxType = getField(row, ['İşlem Türü', 'Islem Turu', 'Tür', 'Tur', 'Type']);
      const txType = parseTxType(rawTxType);
      if (!txType) {
        warnings.push(
          `İşlemler Satır ${rowNum}: Geçerli işlem türü bulunamadı ("${cleanText(rawTxType) || 'boş'}").`
        );
        return;
      }

      const itemLabel = cleanText(
        getField(row, ['Ürün / Açıklama', 'Urun / Aciklama', 'Ürün', 'Açıklama', 'ItemLabel'])
      );
      if (!itemLabel) {
        warnings.push(`İşlemler Satır ${rowNum}: Ürün / Açıklama boş olduğu için atlandı.`);
        return;
      }

      const rawDate = getField(row, ['Tarih', 'Date']);
      const dateParsed = parseExcelDate(rawDate);
      if (!dateParsed.valid && cleanText(rawDate) !== '') {
        warnings.push(
          `İşlemler Satır ${rowNum}: Tarih ("${cleanText(rawDate)}") okunamadı, bugünün tarihi kullanıldı.`
        );
      }

      const genus =
        cleanText(getField(row, ['Grup / Tür', 'Grup / Tur', 'Grup', 'Genus'])) ||
        (txType === 'sale_livestock' || txType === 'buy_livestock' ? 'Caridina' : 'Genel');

      const rawQty = getField(row, ['Miktar', 'Adet', 'Quantity']);
      const quantity = Math.max(0, parseTurkishNumber(rawQty, 1));

      const totalRaw = getField(row, [
        'Toplam Fiyat (TL)',
        'Tutar (TL)',
        'Toplam Tutar (TL)',
        'Toplam Fiyat',
        'Tutar',
        'TotalAmount',
      ]);
      const unitRaw = getField(row, ['Birim Fiyat (TL)', 'Birim Fiyat', 'UnitPrice']);

      let totalAmount = 0;
      let unitPrice = 0;
      if (totalRaw !== undefined) {
        totalAmount = Math.max(0, parseTurkishNumber(totalRaw, 0));
        unitPrice = quantity > 0 ? Number((totalAmount / quantity).toFixed(2)) : totalAmount;
      } else if (unitRaw !== undefined) {
        unitPrice = Math.max(0, parseTurkishNumber(unitRaw, 0));
        totalAmount = Number((quantity * unitPrice).toFixed(2));
      }

      const isIncome = txType === 'sale_livestock' || txType === 'sale_consumable';
      const shippingMethod: ShippingMethod = isIncome
        ? parseShippingMethod(getField(row, ['Gönderim Şekli', 'Gonderim Sekli', 'Gönderim']))
        : '';
      const isKargo =
        isIncome &&
        (shippingMethod === 'kargo' ||
          shippingMethod === 'kargo_strafor' ||
          shippingMethod === 'kargo_strafor_isitici');

      const shippingFeeCollected = isKargo
        ? Math.max(
            0,
            parseTurkishNumber(
              getField(row, ['Alınan Kargo (TL)', 'Alinan Kargo (TL)', 'Alınan Kargo']),
              0
            )
          )
        : 0;
      const shippingCost = isKargo
        ? Math.max(
            0,
            parseTurkishNumber(
              getField(row, ['Ödenen Kargo (TL)', 'Odenen Kargo (TL)', 'Kargo Ücreti (TL)', 'Kargo Maliyeti']),
              0
            )
          )
        : 0;
      const packagingCost =
        isIncome &&
        (shippingMethod === 'kargo_strafor' || shippingMethod === 'kargo_strafor_isitici')
          ? Math.max(
              0,
              parseTurkishNumber(
                getField(row, [
                  'Strafor / Isıtıcı (TL)',
                  'Strafor / Isitici (TL)',
                  'Paket / Isıtıcı (TL)',
                  'Paketleme (TL)',
                ]),
                0
              )
            )
          : 0;

      const counterparty = isIncome
        ? cleanText(
            getField(row, [
              'Kime Satıldı',
              'Kime Satildi',
              'Alıcı',
              'Alici',
              'Müşteri',
              'Musteri',
              'Karşı Taraf',
              'Karsi Taraf',
              'Counterparty',
            ])
          )
        : '';
      const purchaseSource = !isIncome
        ? cleanText(
            getField(row, [
              'Kimden Alındı',
              'Kimden Alindi',
              'Nereden Alındı',
              'Nereden Alindi',
              'Alım Yeri',
              'Alim Yeri',
              'Tedarikçi',
              'Tedarikci',
              'Karşı Taraf',
              'Karsi Taraf',
              'Kaynak',
              'PurchaseSource',
            ])
          )
        : '';

      const candidate: TransactionInput = {
        txType,
        date: dateParsed.date,
        colonyId: '',
        itemLabel: toTurkishTitleCase(itemLabel),
        genus: toTurkishTitleCase(genus),
        quantity,
        unitPrice,
        totalAmount,
        counterparty: toTurkishTitleCase(counterparty),
        purchaseSource: toTurkishTitleCase(purchaseSource),
        shippingMethod,
        shippingCost,
        packagingCost,
        shippingFeeCollected,
        notes: toTurkishTitleCase(notes),
      };

      const dupKey = txDupKey(candidate);
      if (existingTxKeys.has(dupKey)) {
        skippedDuplicates.transactions += 1;
        return;
      }
      existingTxKeys.add(dupKey);
      transactions.push(candidate);
    });
  }

  if (!colSheet && !invSheet && !txSheet) {
    warnings.push('Dosyada okunabilecek geçerli bir çalışma sayfası bulunamadı.');
  }

  return {
    fileName: file.name,
    colonies,
    inventory,
    transactions,
    skippedExamples,
    skippedDuplicates,
    warnings,
  };
}
