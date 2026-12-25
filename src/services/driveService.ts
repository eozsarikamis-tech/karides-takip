import { clearDriveAccessToken } from '../lib/firebase';
import {
  SHIPPING_METHOD_LABELS,
  TX_TYPE_LABELS,
  type Colony,
  type InventoryItem,
  type ShippingMethod,
  type Transaction,
} from '../types';
import {
  buildMonthlyProfitPeriods,
  calculatePnL,
  getColonyUnitCost,
  getTransactionShippingCollected,
} from '../utils/analytics';

export const DRIVE_FOLDER_NAME = 'KaridesHane';
export const DRIVE_CSV_FILENAME = 'KaridesHane_Islemler.csv';
export const DRIVE_JSON_FILENAME = 'KaridesHane_Yedek.json';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

export interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
}

export interface DriveFolderState {
  folder: DriveFileMeta | null;
  files: DriveFileMeta[];
}

export interface DriveSyncSnapshot {
  version: number;
  exportedAt: string;
  hatcheryName: string;
  counts: {
    transactions: number;
    colonies: number;
    inventory: number;
  };
  summary: {
    totalSalesRevenue: number;
    operatingExpensesTotal: number;
    operatingProfit: number;
    netCashFlow: number;
    shippingRevenue: number;
    shippingExpense: number;
    monthlyPeriods: ReturnType<typeof buildMonthlyProfitPeriods>;
  };
  transactions: Array<Omit<Transaction, 'createdAt' | 'updatedAt'>>;
  colonies: Array<Omit<Colony, 'createdAt' | 'updatedAt'>>;
  inventory: Array<Omit<InventoryItem, 'createdAt' | 'updatedAt'>>;
}

export interface DriveSyncPrefs {
  lastSyncedHash: string | null;
  lastSyncedAt: string | null;
  autoPromptEnabled: boolean;
  autoSyncEnabled: boolean;
  autoSyncConfirmed: boolean;
}

export class DriveAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DriveAuthError';
  }
}

function prefsKey(uid: string): string {
  return `karideshane_drive_prefs_${uid}`;
}

export function loadDriveSyncPrefs(uid: string): DriveSyncPrefs {
  try {
    const raw = window.localStorage.getItem(prefsKey(uid));
    if (!raw) {
      return {
        lastSyncedHash: null,
        lastSyncedAt: null,
        autoPromptEnabled: true,
        autoSyncEnabled: true,
        autoSyncConfirmed: false,
      };
    }
    const parsed = JSON.parse(raw) as Partial<DriveSyncPrefs>;
    return {
      lastSyncedHash: typeof parsed.lastSyncedHash === 'string' ? parsed.lastSyncedHash : null,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
      autoPromptEnabled:
        typeof parsed.autoPromptEnabled === 'boolean' ? parsed.autoPromptEnabled : true,
      autoSyncEnabled:
        typeof parsed.autoSyncEnabled === 'boolean' ? parsed.autoSyncEnabled : true,
      autoSyncConfirmed:
        typeof parsed.autoSyncConfirmed === 'boolean'
          ? parsed.autoSyncConfirmed
          : Boolean(parsed.lastSyncedAt),
    };
  } catch {
    return {
      lastSyncedHash: null,
      lastSyncedAt: null,
      autoPromptEnabled: true,
      autoSyncEnabled: true,
      autoSyncConfirmed: false,
    };
  }
}

export function saveDriveSyncPrefs(uid: string, prefs: DriveSyncPrefs): void {
  try {
    window.localStorage.setItem(prefsKey(uid), JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

function hashString(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export function computeHatcheryDataFingerprint(
  hatcheryName: string,
  transactions: Transaction[],
  colonies: Colony[],
  inventory: InventoryItem[]
): string {
  const txPart = [...transactions]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((t) => [
      t.id,
      t.txType,
      t.date,
      t.colonyId,
      t.itemLabel,
      t.genus,
      t.quantity,
      t.unitPrice,
      t.totalAmount,
      t.counterparty,
      t.purchaseSource ?? '',
      t.shippingMethod ?? '',
      t.shippingCost ?? 0,
      t.packagingCost ?? 0,
      t.shippingFeeCollected ?? 0,
      t.notes,
    ]);
  const colPart = [...colonies]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((c) => [
      c.id,
      c.name,
      c.genus,
      c.initialCount,
      c.currentCount,
      c.avgBuyPrice,
      getColonyUnitCost(c, transactions),
      c.notes,
    ]);
  const invPart = [...inventory]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((i) => [
      i.id,
      i.itemType,
      i.category,
      i.name,
      i.quantity,
      i.unit,
      i.minThreshold,
      i.unitCost,
      i.purchaseDate,
      i.lifespanMonths,
      i.condition,
      i.notes,
    ]);
  return hashString(JSON.stringify({ hatcheryName, txPart, colPart, invPart }));
}

function escapeCsvCell(cell: string | number): string {
  const str = String(cell ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatShippingLabel(method?: ShippingMethod): string {
  if (!method) return '';
  return SHIPPING_METHOD_LABELS[method] ?? '';
}

export function buildTransactionsCsvContent(transactions: Transaction[]): string {
  const headers = [
    'Tarih',
    'İşlem Türü',
    'Yön',
    'Ürün / Açıklama',
    'Grup / Tür',
    'Miktar',
    'Birim Fiyat (TL)',
    'Tutar (TL)',
    'Gönderim Şekli',
    'Alınan Kargo (TL)',
    'Ödenen Kargo (TL)',
    'Strafor / Isıtıcı (TL)',
    'Kimden Alındı',
    'Kime Satıldı',
    'Not',
  ];
  const sorted = [...transactions].sort(
    (a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)
  );
  const rows = sorted.map((t) => [
    t.date,
    TX_TYPE_LABELS[t.txType],
    t.direction === 'income' ? 'Gelir' : 'Gider',
    t.itemLabel,
    t.genus,
    t.quantity,
    t.unitPrice,
    t.totalAmount,
    formatShippingLabel(t.shippingMethod),
    getTransactionShippingCollected(t),
    t.shippingCost ?? 0,
    t.packagingCost ?? 0,
    t.direction === 'expense' ? t.purchaseSource || t.counterparty || '' : '',
    t.direction === 'income' ? t.counterparty : '',
    t.notes,
  ]);
  return (
    '\uFEFF' +
    [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.map(escapeCsvCell).join(','))].join(
      '\n'
    )
  );
}

export function buildHatcherySnapshot(
  hatcheryName: string,
  transactions: Transaction[],
  colonies: Colony[],
  inventory: InventoryItem[]
): DriveSyncSnapshot {
  const pnl = calculatePnL(transactions, colonies, inventory);
  const monthlyPeriods = buildMonthlyProfitPeriods(transactions);
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    hatcheryName,
    counts: {
      transactions: transactions.length,
      colonies: colonies.length,
      inventory: inventory.length,
    },
    summary: {
      totalSalesRevenue: pnl.totalSalesRevenue,
      operatingExpensesTotal: pnl.operatingExpensesTotal,
      operatingProfit: pnl.operatingProfit,
      netCashFlow: pnl.netCashFlow,
      shippingRevenue: pnl.shippingRevenue,
      shippingExpense: pnl.shippingExpense,
      monthlyPeriods,
    },
    transactions: [...transactions]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
    colonies: colonies.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
    inventory: inventory.map(({ createdAt: _c, updatedAt: _u, ...rest }) => rest),
  };
}

async function driveFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(url, { ...init, headers });

  if (res.status === 401) {
    clearDriveAccessToken();
    throw new DriveAuthError(
      'Google Drive oturum süresi doldu. Devam etmek için Google ile yeniden bağlanın.'
    );
  }
  if (res.status === 403) {
    const text = await res.text().catch(() => '');
    if (text.includes('insufficientPermissions') || text.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT')) {
      clearDriveAccessToken();
      throw new DriveAuthError(
        'Google Drive dosya izni eksik. Google ile yeniden bağlanarak izin verin.'
      );
    }
    throw new Error('Google Drive erişimi reddedildi. Lütfen izinleri kontrol edip tekrar deneyin.');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Google Drive isteği başarısız oldu (${res.status}). ${text.slice(0, 140)}`);
  }
  return res;
}

export async function inspectDriveFolder(accessToken: string): Promise<DriveFolderState> {
  const folderQuery = `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const folderUrl = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(
    folderQuery
  )}&fields=${encodeURIComponent('files(id,name,mimeType,modifiedTime,webViewLink)')}&spaces=drive&pageSize=5`;

  const folderRes = await driveFetch(folderUrl, accessToken);
  const folderData = (await folderRes.json()) as { files?: DriveFileMeta[] };
  const folder = folderData.files?.[0] ?? null;

  if (!folder) {
    return { folder: null, files: [] };
  }

  const filesQuery = `'${folder.id}' in parents and trashed = false`;
  const filesUrl = `${DRIVE_API_BASE}/files?q=${encodeURIComponent(
    filesQuery
  )}&fields=${encodeURIComponent('files(id,name,mimeType,modifiedTime,size,webViewLink)')}&orderBy=modifiedTime desc&pageSize=20`;

  const filesRes = await driveFetch(filesUrl, accessToken);
  const filesData = (await filesRes.json()) as { files?: DriveFileMeta[] };
  return {
    folder,
    files: filesData.files ?? [],
  };
}

async function createDriveFolder(accessToken: string): Promise<DriveFileMeta> {
  const url = `${DRIVE_API_BASE}/files?fields=${encodeURIComponent(
    'id,name,mimeType,modifiedTime,webViewLink'
  )}`;
  const res = await driveFetch(url, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  return (await res.json()) as DriveFileMeta;
}

async function upsertTextFileInFolder(
  accessToken: string,
  folderId: string,
  existingFile: DriveFileMeta | undefined,
  filename: string,
  mimeType: string,
  content: string
): Promise<DriveFileMeta> {
  const fields = encodeURIComponent('id,name,mimeType,modifiedTime,size,webViewLink');

  if (existingFile) {
    const updateUrl = `${DRIVE_UPLOAD_BASE}/files/${existingFile.id}?uploadType=media&fields=${fields}`;
    const res = await driveFetch(updateUrl, accessToken, {
      method: 'PATCH',
      headers: { 'Content-Type': `${mimeType}; charset=UTF-8` },
      body: content,
    });
    return (await res.json()) as DriveFileMeta;
  }

  const boundary = `karideshane_${Date.now().toString(36)}`;
  const metadata = JSON.stringify({
    name: filename,
    mimeType,
    parents: [folderId],
  });

  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    metadata,
    `--${boundary}`,
    `Content-Type: ${mimeType}; charset=UTF-8`,
    '',
    content,
    `--${boundary}--`,
  ].join('\r\n');

  const createUrl = `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=${fields}`;
  const res = await driveFetch(createUrl, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  return (await res.json()) as DriveFileMeta;
}

export async function syncHatcheryToDrive(params: {
  accessToken: string;
  hatcheryName: string;
  transactions: Transaction[];
  colonies: Colony[];
  inventory: InventoryItem[];
}): Promise<DriveFolderState> {
  const { accessToken, hatcheryName, transactions, colonies, inventory } = params;
  const current = await inspectDriveFolder(accessToken);
  const folder = current.folder ?? (await createDriveFolder(accessToken));

  const existingCsv = current.files.find((f) => f.name === DRIVE_CSV_FILENAME);
  const existingJson = current.files.find((f) => f.name === DRIVE_JSON_FILENAME);

  const csvContent = buildTransactionsCsvContent(transactions);
  const snapshot = buildHatcherySnapshot(hatcheryName, transactions, colonies, inventory);
  const jsonContent = JSON.stringify(snapshot, null, 2);

  await upsertTextFileInFolder(
    accessToken,
    folder.id,
    existingCsv,
    DRIVE_CSV_FILENAME,
    'text/csv',
    csvContent
  );

  await upsertTextFileInFolder(
    accessToken,
    folder.id,
    existingJson,
    DRIVE_JSON_FILENAME,
    'application/json',
    jsonContent
  );

  return inspectDriveFolder(accessToken);
}

export function buildTimestampedBackupFilename(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  return `KaridesHane_Yedek_${y}-${m}-${d}_${hh}-${mm}.json`;
}

export async function createTimestampedDriveBackup(params: {
  accessToken: string;
  hatcheryName: string;
  transactions: Transaction[];
  colonies: Colony[];
  inventory: InventoryItem[];
  filename?: string;
}): Promise<{ createdFile: DriveFileMeta; folderState: DriveFolderState }> {
  const { accessToken, hatcheryName, transactions, colonies, inventory } = params;
  const current = await inspectDriveFolder(accessToken);
  const folder = current.folder ?? (await createDriveFolder(accessToken));
  const filename = params.filename ?? buildTimestampedBackupFilename();
  const snapshot = buildHatcherySnapshot(hatcheryName, transactions, colonies, inventory);
  const jsonContent = JSON.stringify(snapshot, null, 2);

  const createdFile = await upsertTextFileInFolder(
    accessToken,
    folder.id,
    undefined,
    filename,
    'application/json',
    jsonContent
  );

  const folderState = await inspectDriveFolder(accessToken);
  return { createdFile, folderState };
}

function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8;` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadLocalJsonBackup(params: {
  hatcheryName: string;
  transactions: Transaction[];
  colonies: Colony[];
  inventory: InventoryItem[];
}): string {
  const filename = buildTimestampedBackupFilename();
  const snapshot = buildHatcherySnapshot(
    params.hatcheryName,
    params.transactions,
    params.colonies,
    params.inventory
  );
  triggerFileDownload(filename, JSON.stringify(snapshot, null, 2), 'application/json');
  return filename;
}

export function downloadLocalCsvBackup(transactions: Transaction[]): string {
  const datePart = new Date().toISOString().slice(0, 10);
  const filename = `KaridesHane_Islemler_${datePart}.csv`;
  const csvContent = buildTransactionsCsvContent(transactions);
  triggerFileDownload(filename, csvContent, 'text/csv');
  return filename;
}

export async function readDriveBackupSnapshot(
  accessToken: string,
  fileId: string
): Promise<DriveSyncSnapshot> {
  const url = `${DRIVE_API_BASE}/files/${fileId}?alt=media`;
  const res = await driveFetch(url, accessToken);
  const parsed = (await res.json()) as Partial<DriveSyncSnapshot>;
  if (!parsed || !Array.isArray(parsed.transactions)) {
    throw new Error('Seçilen Drive yedek dosyası geçerli bir KaridesHane yedeği değil.');
  }
  return parsed as DriveSyncSnapshot;
}

export async function deleteDriveFileById(accessToken: string, fileId: string): Promise<void> {
  const url = `${DRIVE_API_BASE}/files/${fileId}`;
  await driveFetch(url, accessToken, { method: 'DELETE' });
}

export function formatDriveBytes(sizeStr?: string): string {
  const bytes = Number(sizeStr ?? 0);
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDriveDateTimeTR(iso?: string | null): string {
  if (!iso) return 'Henüz yok';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}
