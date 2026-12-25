import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { limit, onSnapshot, query } from 'firebase/firestore';
import {
  auth,
  connectGoogleDriveAccount,
  handleFirestoreError,
  isDriveAuthorizedEmail,
  isEmailAuthorized,
  OperationType,
  signOutHatchery,
  subscribeDriveAccessToken,
  UNAUTHORIZED_ACCESS_MESSAGE,
} from './lib/firebase';
import {
  getColoniesCollection,
  getInventoryCollection,
  getPurchaseShortcutsCollection,
  getTransactionsCollection,
  getUserProfileDoc,
  seedSampleHatcheryData,
} from './services/hatcheryService';
import {
  computeHatcheryDataFingerprint,
  DRIVE_CSV_FILENAME,
  DRIVE_FOLDER_NAME,
  DRIVE_JSON_FILENAME,
  DriveAuthError,
  loadDriveSyncPrefs,
  saveDriveSyncPrefs,
  syncHatcheryToDrive,
  type DriveSyncPrefs,
} from './services/driveService';
import type {
  Colony,
  FinanceTab,
  InventoryItem,
  NavSection,
  PurchaseShortcut,
  Transaction,
  UserProfile,
} from './types';
import { AuthScreen } from './components/AuthScreen';
import { OverviewView } from './components/OverviewView';
import { ColoniesView } from './components/ColoniesView';
import { TradesView } from './components/TradesView';
import { InventoryView } from './components/InventoryView';
import { FinanceView } from './components/FinanceView';
import { TradeModal, type TradeModalMode } from './components/TradeModal';
import { DriveSyncModal } from './components/DriveSyncModal';
import { ExcelImportModal } from './components/ExcelImportModal';
import { ResetDataModal } from './components/ResetDataModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineBanner } from './components/OfflineBanner';
import { UpdateNotificationToast } from './components/UpdateNotificationToast';
import { useLandscapeMode } from './hooks/useLandscapeMode';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Box,
  Database,
  FileSpreadsheet,
  Fish,
  HardDrive,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  RotateCcw,
  RotateCw,
  TrendingUp,
  X,
} from 'lucide-react';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  mobileLabel: string;
  ctaLabel?: string;
  mobileCtaLabel?: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Genel Bakış', mobileLabel: 'Genel', icon: LayoutDashboard },
  {
    id: 'colonies',
    label: 'Canlılar',
    mobileLabel: 'Canlılar',
    ctaLabel: 'Yeni Canlı',
    mobileCtaLabel: 'Canlı Ekle',
    icon: Fish,
  },
  {
    id: 'trades',
    label: 'Alış & Satış',
    mobileLabel: 'Alış/Satış',
    icon: ArrowLeftRight,
  },
  {
    id: 'inventory',
    label: 'Envanter',
    mobileLabel: 'Envanter',
    ctaLabel: 'Sarf / Demirbaş Ekle',
    mobileCtaLabel: 'Ürün Ekle',
    icon: Box,
  },
  { id: 'finance', label: 'Finans & Kâr-Zarar', mobileLabel: 'Finans', icon: TrendingUp },
];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [section, setSection] = useState<NavSection>('overview');
  const [financeTab, setFinanceTab] = useState<FinanceTab>('summary');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const {
    isLandscape,
    isFullscreen,
    rotationHint,
    toggleLandscapeMode,
    dismissRotationHint,
  } = useLandscapeMode();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [colonies, setColonies] = useState<Colony[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [purchaseShortcuts, setPurchaseShortcuts] = useState<PurchaseShortcut[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [seedNotice, setSeedNotice] = useState<string | null>(null);

  const [autoOpenFor, setAutoOpenFor] = useState<NavSection | null>(null);
  const [tradeModalMode, setTradeModalMode] = useState<TradeModalMode | null>(null);
  const clearAutoOpen = useCallback(() => setAutoOpenFor(null), []);

  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [driveModalInitialConfirm, setDriveModalInitialConfirm] = useState(false);
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [driveSyncPrefs, setDriveSyncPrefs] = useState<DriveSyncPrefs>({
    lastSyncedHash: null,
    lastSyncedAt: null,
    autoPromptEnabled: true,
    autoSyncEnabled: true,
    autoSyncConfirmed: false,
  });
  const [dismissedSyncHash, setDismissedSyncHash] = useState<string | null>(null);

  const [driveConnecting, setDriveConnecting] = useState(false);
  const [driveConnectBannerDismissed, setDriveConnectBannerDismissed] = useState(false);
  const [autoSyncDismissedForSession, setAutoSyncDismissedForSession] = useState(false);
  const [autoSyncRunning, setAutoSyncRunning] = useState(false);

  const autoSyncInFlightRef = useRef(false);
  const lastAutoSyncFailedHashRef = useRef<string | null>(null);

  useEffect(() => {
    return subscribeDriveAccessToken(setDriveToken);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      if (firebaseUser && !isEmailAuthorized(firebaseUser.email)) {
        setUser(null);
        setAuthReady(true);
        setAuthError(UNAUTHORIZED_ACCESS_MESSAGE);
        setProfile(null);
        setColonies([]);
        setInventory([]);
        setTransactions([]);
        setPurchaseShortcuts([]);
        setDataLoading(false);
        setDriveModalOpen(false);
        setExcelModalOpen(false);
        setDismissedSyncHash(null);
        setDriveConnectBannerDismissed(false);
        setAutoSyncDismissedForSession(false);
        lastAutoSyncFailedHashRef.current = null;
        void signOutHatchery();
        return;
      }

      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        setAuthError(null);
        if (isDriveAuthorizedEmail(firebaseUser.email)) {
          setDriveSyncPrefs(loadDriveSyncPrefs(firebaseUser.uid));
        } else {
          setDriveModalOpen(false);
          setDriveSyncPrefs({
            lastSyncedHash: null,
            lastSyncedAt: null,
            autoPromptEnabled: false,
            autoSyncEnabled: false,
            autoSyncConfirmed: false,
          });
        }
      } else {
        setProfile(null);
        setColonies([]);
        setInventory([]);
        setTransactions([]);
        setPurchaseShortcuts([]);
        setDataLoading(false);
        setDriveModalOpen(false);
        setExcelModalOpen(false);
        setDismissedSyncHash(null);
        setDriveConnectBannerDismissed(false);
        setAutoSyncDismissedForSession(false);
        lastAutoSyncFailedHashRef.current = null;
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !user || !isEmailAuthorized(user.email)) return;
    setDataLoading(true);
    let loadedFlags = { colonies: false, inv: false, txs: false };
    const markLoaded = (key: keyof typeof loadedFlags) => {
      loadedFlags = { ...loadedFlags, [key]: true };
      if (loadedFlags.colonies && loadedFlags.inv && loadedFlags.txs) {
        setDataLoading(false);
      }
    };

    const unsubProfile = onSnapshot(
      getUserProfileDoc(user.uid),
      (snap) => {
        if (snap.exists()) {
          setProfile({ id: snap.id, ...(snap.data() as Omit<UserProfile, 'id'>) });
        } else {
          setProfile(null);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${user.uid}`)
    );

    const unsubColonies = onSnapshot(
      query(getColoniesCollection(), limit(1000)),
      (snap) => {
        setColonies(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Colony, 'id'>) })));
        markLoaded('colonies');
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'colonies')
    );

    const unsubInv = onSnapshot(
      query(getInventoryCollection(), limit(1000)),
      (snap) => {
        setInventory(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InventoryItem, 'id'>) }))
        );
        markLoaded('inv');
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'inventoryItems')
    );

    const unsubTxs = onSnapshot(
      query(getTransactionsCollection(), limit(3000)),
      (snap) => {
        setTransactions(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Transaction, 'id'>) }))
        );
        markLoaded('txs');
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'transactions')
    );

    const unsubShortcuts = onSnapshot(
      query(getPurchaseShortcutsCollection(), limit(100)),
      (snap) => {
        setPurchaseShortcuts(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PurchaseShortcut, 'id'>) }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'purchaseShortcuts')
    );

    return () => {
      unsubProfile();
      unsubColonies();
      unsubInv();
      unsubTxs();
      unsubShortcuts();
    };
  }, [authReady, user]);

  const canUseGoogleDrive = isDriveAuthorizedEmail(user?.email);
  const hatcheryName = profile?.hatcheryName || 'KaridesHane';

  const currentDataHash = useMemo(
    () => computeHatcheryDataFingerprint(hatcheryName, transactions, colonies, inventory),
    [hatcheryName, transactions, colonies, inventory]
  );

  const hasAnyRecords = transactions.length > 0 || colonies.length > 0 || inventory.length > 0;
  const hasPendingDriveChanges =
    canUseGoogleDrive &&
    !dataLoading &&
    hasAnyRecords &&
    driveSyncPrefs.lastSyncedHash !== currentDataHash;

  // Clear reconnect banner once Drive token becomes active
  useEffect(() => {
    if (driveToken) {
      setDriveConnectBannerDismissed(false);
    }
  }, [driveToken]);

  const handleDriveSyncSuccess = useCallback(
    (syncedAtIso: string, syncedHash = currentDataHash) => {
      if (!user) return;
      setDriveSyncPrefs((prev) => {
        const nextPrefs: DriveSyncPrefs = {
          ...prev,
          lastSyncedHash: syncedHash,
          lastSyncedAt: syncedAtIso,
          autoSyncConfirmed: prev.autoSyncEnabled ? true : prev.autoSyncConfirmed,
        };
        saveDriveSyncPrefs(user.uid, nextPrefs);
        return nextPrefs;
      });
      setDismissedSyncHash(null);
      lastAutoSyncFailedHashRef.current = null;
    },
    [user, currentDataHash]
  );

  // Automatic debounced Drive synchronization after one-time confirmation (no repeated prompts on future logins)
  useEffect(() => {
    if (
      !canUseGoogleDrive ||
      !user ||
      !driveToken ||
      dataLoading ||
      !hasAnyRecords ||
      !driveSyncPrefs.autoSyncEnabled ||
      !driveSyncPrefs.autoSyncConfirmed ||
      !hasPendingDriveChanges ||
      autoSyncInFlightRef.current ||
      lastAutoSyncFailedHashRef.current === currentDataHash
    ) {
      return;
    }

    const targetHash = currentDataHash;
    const delayMs = driveSyncPrefs.lastSyncedAt ? 1400 : 250;
    const timer = window.setTimeout(() => {
      if (autoSyncInFlightRef.current) return;
      autoSyncInFlightRef.current = true;
      setAutoSyncRunning(true);

      void syncHatcheryToDrive({
        accessToken: driveToken,
        hatcheryName,
        transactions,
        colonies,
        inventory,
      })
        .then(() => {
          handleDriveSyncSuccess(new Date().toISOString(), targetHash);
        })
        .catch((err) => {
          if (err instanceof DriveAuthError) {
            setDriveConnectBannerDismissed(false);
          } else {
            lastAutoSyncFailedHashRef.current = targetHash;
          }
        })
        .finally(() => {
          autoSyncInFlightRef.current = false;
          setAutoSyncRunning(false);
        });
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [
    canUseGoogleDrive,
    user,
    driveToken,
    dataLoading,
    hasAnyRecords,
    driveSyncPrefs.autoSyncEnabled,
    driveSyncPrefs.autoSyncConfirmed,
    driveSyncPrefs.lastSyncedAt,
    hasPendingDriveChanges,
    currentDataHash,
    hatcheryName,
    transactions,
    colonies,
    inventory,
    handleDriveSyncSuccess,
  ]);

  // One-time confirmation dialog — never shown again once approved once
  const showAutoSyncConfirmDialog =
    canUseGoogleDrive &&
    Boolean(user) &&
    Boolean(driveToken) &&
    !dataLoading &&
    hasAnyRecords &&
    driveSyncPrefs.autoSyncEnabled &&
    !driveSyncPrefs.autoSyncConfirmed &&
    !autoSyncDismissedForSession &&
    !driveModalOpen;

  const showDriveReconnectBanner =
    canUseGoogleDrive &&
    Boolean(user) &&
    !dataLoading &&
    !driveToken &&
    driveSyncPrefs.autoSyncEnabled &&
    !driveConnectBannerDismissed;

  const showDriveUpdatePrompt =
    canUseGoogleDrive &&
    Boolean(user) &&
    driveSyncPrefs.autoPromptEnabled &&
    !(driveSyncPrefs.autoSyncEnabled && driveSyncPrefs.autoSyncConfirmed) &&
    !showAutoSyncConfirmDialog &&
    !showDriveReconnectBanner &&
    hasPendingDriveChanges &&
    dismissedSyncHash !== currentDataHash &&
    (Boolean(driveToken) || Boolean(driveSyncPrefs.lastSyncedAt));

  const handleConnectDriveDirectly = async () => {
    if (!canUseGoogleDrive || driveConnecting) return;
    setDriveConnecting(true);
    try {
      const res = await connectGoogleDriveAccount();
      if (res.accessToken) {
        setAutoSyncDismissedForSession(false);
      }
    } catch {
      // User dismissed or popup failed; banner remains available for retry
    } finally {
      setDriveConnecting(false);
    }
  };

  const openDriveModal = (initialConfirm = false) => {
    if (!canUseGoogleDrive) return;
    setDriveModalInitialConfirm(initialConfirm);
    setDriveModalOpen(true);
    setMobileMenuOpen(false);
  };

  const openExcelModal = () => {
    setDriveModalOpen(false);
    setMobileMenuOpen(false);
    setExcelModalOpen(true);
  };

  const openResetModal = () => {
    setDriveModalOpen(false);
    setExcelModalOpen(false);
    setMobileMenuOpen(false);
    setResetModalOpen(true);
  };

  const handleToggleDriveAutoPrompt = (enabled: boolean) => {
    if (!user) return;
    const nextPrefs: DriveSyncPrefs = {
      ...driveSyncPrefs,
      autoPromptEnabled: enabled,
    };
    setDriveSyncPrefs(nextPrefs);
    saveDriveSyncPrefs(user.uid, nextPrefs);
  };

  const handleConfirmAutoSyncForever = () => {
    if (!user) return;
    const nextPrefs: DriveSyncPrefs = {
      ...driveSyncPrefs,
      autoSyncEnabled: true,
      autoSyncConfirmed: true,
    };
    setDriveSyncPrefs(nextPrefs);
    saveDriveSyncPrefs(user.uid, nextPrefs);
    setAutoSyncDismissedForSession(false);
    lastAutoSyncFailedHashRef.current = null;
  };

  const handleToggleDriveAutoSync = (enabled: boolean) => {
    if (!user) return;
    const nextPrefs: DriveSyncPrefs = {
      ...driveSyncPrefs,
      autoSyncEnabled: enabled,
    };
    setDriveSyncPrefs(nextPrefs);
    saveDriveSyncPrefs(user.uid, nextPrefs);
    if (enabled) {
      setAutoSyncDismissedForSession(false);
      lastAutoSyncFailedHashRef.current = null;
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">Yükleniyor...</div>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen initialError={authError} />;
  }

  const activeNav = NAV_ITEMS.find((i) => i.id === section) ?? NAV_ITEMS[0];

  const handlePrimaryCta = () => {
    if (section === 'colonies' || section === 'inventory') {
      setAutoOpenFor(section);
    }
  };

  const handleSeedSample = async () => {
    if (seeding) return;
    setSeeding(true);
    setSeedNotice(null);
    setMobileMenuOpen(false);
    try {
      const res = await seedSampleHatcheryData(user.uid, Boolean(profile));
      setSeedNotice(
        `Test verisi eklendi: ${res.coloniesAdded} canlı, ${res.inventoryAdded} envanter, ${res.transactionsAdded} işlem ve ${res.shortcutsAdded} kısayol.`
      );
      setSection('overview');
    } finally {
      setSeeding(false);
    }
  };

  const handleSelectNav = (id: NavSection, nextFinanceTab?: FinanceTab) => {
    setSection(id);
    if (nextFinanceTab) {
      setFinanceTab(nextFinanceTab);
    } else if (id === 'finance' && section !== 'finance') {
      setFinanceTab('summary');
    }
    setMobileMenuOpen(false);
  };

  const lowStockCount = inventory.filter(
    (i) => i.itemType === 'sarf' && i.quantity <= i.minThreshold
  ).length;

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar (240px) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-14 px-5 flex items-center gap-2.5 border-b border-slate-200 shrink-0">
          <img
            src="/pwa-192x192.png"
            alt="KaridesHane"
            className="w-8 h-8 object-contain shrink-0"
          />
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            KaridesHane
          </span>
        </div>

        <div className="flex-1 overflow-y-auto flex flex-col">
        <nav className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectNav(item.id)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-teal-50 text-teal-800'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'inventory' && lowStockCount > 0 && (
                  <span className="font-mono text-xs text-amber-700 font-semibold">
                    {lowStockCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2.5">
          {canUseGoogleDrive && (
            <button
              type="button"
              onClick={() => openDriveModal(false)}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <HardDrive className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span className="truncate">Google Drive</span>
              </span>
              {autoSyncRunning ? (
                <span className="text-[11px] font-semibold text-teal-700 shrink-0">
                  Eşitleniyor...
                </span>
              ) : hasPendingDriveChanges ? (
                <span className="text-[11px] font-semibold text-teal-700 shrink-0">Güncelle</span>
              ) : null}
            </button>
          )}
          <button
            type="button"
            onClick={openExcelModal}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span className="truncate">Excel Şablon &amp; Yükle</span>
          </button>
          <PWAInstallButton variant="sidebar" />
          <button
            type="button"
            onClick={() => void handleSeedSample()}
            disabled={seeding}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-teal-800 bg-teal-50/70 hover:bg-teal-50 border border-teal-200 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
          >
            <Database className="w-3.5 h-3.5 text-teal-700 shrink-0" />
            <span className="truncate">
              {seeding ? 'Test Verisi Ekleniyor...' : 'Yoğun Test Verisi Yükle'}
            </span>
          </button>
          <button
            type="button"
            onClick={openResetModal}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-rose-700 bg-rose-50/70 hover:bg-rose-50 border border-rose-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 text-rose-600 shrink-0" />
            <span className="truncate">Sıfırla</span>
          </button>
          <div className="min-w-0 pt-1">
            <div className="text-xs font-semibold text-slate-900 truncate">
              {profile?.hatcheryName || user.displayName || 'Üretimhanem'}
            </div>
            <div className="text-xs text-slate-500 truncate">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={() => void signOutHatchery()}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Çıkış Yap</span>
          </button>
        </div>
        </div>
      </aside>

      {/* Mobile Account Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[82vw] bg-white h-full flex flex-col border-r border-slate-200 z-10 pb-safe pl-safe">
            <div className="h-14 mobile-landscape-drawer-header px-4 flex items-center justify-between border-b border-slate-200 shrink-0">
              <div className="flex items-center gap-2.5">
                <img
                  src="/pwa-192x192.png"
                  alt="KaridesHane"
                  className="w-8 h-8 object-contain shrink-0"
                />
                <span className="font-display text-lg font-bold text-slate-900">KaridesHane</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Menüyü kapat"
                className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-slate-500 active:bg-slate-100 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto flex flex-col">
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNav(item.id)}
                    className={`w-full min-h-[46px] flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap ${
                      active ? 'bg-teal-50 text-teal-800' : 'text-slate-600 active:bg-slate-100'
                    }`}
                  >
                    <span className="inline-flex items-center gap-3">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'inventory' && lowStockCount > 0 && (
                      <span className="font-mono text-xs text-amber-700 font-semibold">
                        {lowStockCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-3">
              {canUseGoogleDrive && (
                <button
                  type="button"
                  onClick={() => openDriveModal(false)}
                  className="w-full min-h-[44px] flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-medium text-slate-800 bg-slate-50 active:bg-slate-100 border border-slate-200 rounded-xl"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <HardDrive className="w-4 h-4 text-teal-700" />
                    <span>Google Drive</span>
                  </span>
                  {autoSyncRunning ? (
                    <span className="text-[11px] font-semibold text-teal-700">Eşitleniyor...</span>
                  ) : hasPendingDriveChanges ? (
                    <span className="text-[11px] font-semibold text-teal-700">Güncelle</span>
                  ) : null}
                </button>
              )}
              <button
                type="button"
                onClick={openExcelModal}
                className="w-full min-h-[44px] flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-slate-800 bg-slate-50 active:bg-slate-100 border border-slate-200 rounded-xl"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                <span>Excel Şablon &amp; Yükle</span>
              </button>
              <PWAInstallButton variant="drawer" />
              <button
                type="button"
                onClick={() => void handleSeedSample()}
                disabled={seeding}
                className="w-full min-h-[44px] flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-teal-800 bg-teal-50/70 active:bg-teal-100 border border-teal-200 disabled:opacity-60 rounded-xl"
              >
                <Database className="w-4 h-4 text-teal-700 shrink-0" />
                <span>{seeding ? 'Test Verisi Ekleniyor...' : 'Yoğun Test Verisi Yükle'}</span>
              </button>
              <button
                type="button"
                onClick={openResetModal}
                className="w-full min-h-[44px] flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-rose-700 bg-rose-50/70 active:bg-rose-100 border border-rose-200 rounded-xl"
              >
                <RotateCcw className="w-4 h-4 text-rose-600 shrink-0" />
                <span>Sıfırla</span>
              </button>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 truncate">
                  {profile?.hatcheryName || user.displayName || 'Üretimhanem'}
                </div>
                <div className="text-xs text-slate-500 truncate">{user.email}</div>
              </div>
              <button
                type="button"
                onClick={() => void signOutHatchery()}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium text-slate-700 bg-slate-100 active:bg-slate-200 rounded-xl"
              >
                <LogOut className="w-4 h-4" />
                <span>Çıkış Yap</span>
              </button>
            </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        {/* Clean 1-Row Sticky Top Bar */}
        <header className="sticky top-0 z-20 h-14 mobile-landscape-header bg-white/95 backdrop-blur-md border-b border-slate-200 px-safe">
          <div className="h-full px-3 sm:px-5 lg:px-8 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Menüyü aç"
              className="lg:hidden min-w-[42px] min-h-[42px] -ml-1.5 flex items-center justify-center text-slate-600 hover:text-slate-900 active:bg-slate-100 rounded-lg shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 whitespace-nowrap">
                {profile?.hatcheryName || 'KaridesHane'}
              </span>
              <span className="hidden sm:inline text-slate-300">/</span>
              <h1 className="font-display text-base sm:text-sm font-semibold text-slate-900 truncate">
                {activeNav.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void toggleLandscapeMode()}
              aria-label={isLandscape || isFullscreen ? 'Dikey görünüme dön' : 'Yatay geniş görünüme geç'}
              title={isLandscape || isFullscreen ? 'Dikey görünüm' : 'Yatay ekran'}
              className={`lg:hidden min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg border transition-colors shrink-0 ${
                isLandscape || isFullscreen
                  ? 'border-teal-300 bg-teal-50 text-teal-800'
                  : 'border-slate-200 bg-white text-slate-600 active:bg-slate-100'
              }`}
            >
              <RotateCw className="w-4 h-4" />
            </button>

            {canUseGoogleDrive && (
              <button
                type="button"
                onClick={() => openDriveModal(false)}
                aria-label="Google Drive entegrasyonu"
                title="Google Drive"
                className={`lg:hidden min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg border transition-colors shrink-0 ${
                  hasPendingDriveChanges
                    ? 'border-teal-300 bg-teal-50 text-teal-800'
                    : 'border-slate-200 bg-white text-slate-600 active:bg-slate-100'
                }`}
              >
                <HardDrive className="w-4 h-4" />
              </button>
            )}

            {section === 'overview' ? (
              <>
                <button
                  type="button"
                  onClick={() => setTradeModalMode('buy')}
                  className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 active:scale-[0.98] rounded-lg transition-all whitespace-nowrap shrink-0"
                >
                  <ArrowDownLeft className="w-3.5 h-3.5 text-slate-600" />
                  <span>Alış</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTradeModalMode('sale')}
                  className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 active:scale-[0.98] rounded-lg transition-all whitespace-nowrap shrink-0"
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  <span>Satış</span>
                </button>
              </>
            ) : activeNav.ctaLabel ? (
              <button
                type="button"
                onClick={handlePrimaryCta}
                className="min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 active:scale-[0.98] rounded-lg transition-all whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="sm:hidden">{activeNav.mobileCtaLabel ?? activeNav.ctaLabel}</span>
                <span className="hidden sm:inline">{activeNav.ctaLabel}</span>
              </button>
            ) : null}
          </div>
          </div>
        </header>

        {/* Viewport Content (Extra bottom padding on mobile for fixed thumb tab bar) */}
        <main className="flex-1 w-full px-safe">
          <div className="p-3.5 sm:p-5 lg:p-8 pb-24 lg:pb-8 mobile-landscape-main max-w-[1440px] w-full mx-auto">
          <PWAInstallButton variant="banner" />
          {rotationHint && (
            <div className="mb-4 bg-slate-900 text-white rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <RotateCw className="w-4 h-4 text-teal-300 shrink-0" />
                <p className="text-xs leading-relaxed">{rotationHint}</p>
              </div>
              <button
                type="button"
                onClick={dismissRotationHint}
                aria-label="Uyarıyı kapat"
                className="min-w-[32px] min-h-[32px] flex items-center justify-center text-slate-300 hover:text-white rounded-lg shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {seedNotice && (
            <div className="mb-4 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-3 sm:px-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Database className="w-4 h-4 text-emerald-700 shrink-0" />
                <p className="text-xs font-medium text-emerald-900 leading-relaxed">
                  {seedNotice}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSeedNotice(null)}
                aria-label="Bildirimi kapat"
                className="min-w-[32px] min-h-[32px] flex items-center justify-center text-emerald-700 hover:bg-emerald-100 rounded-lg shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {showDriveReconnectBanner && (
            <div className="mb-4 bg-white border border-teal-200 rounded-xl px-3.5 py-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <HardDrive className="w-4 h-4 text-teal-700 mt-0.5 sm:mt-0 shrink-0" />
                <p className="text-xs text-slate-700 leading-relaxed">
                  Otomatik Google Drive senkronizasyonunu bu oturumda etkinleştirmek için tek
                  dokunuşla bağlanın.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                <button
                  type="button"
                  onClick={() => setDriveConnectBannerDismissed(true)}
                  className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                >
                  Şimdi Değil
                </button>
                <button
                  type="button"
                  onClick={() => void handleConnectDriveDirectly()}
                  disabled={driveConnecting}
                  className="min-h-[36px] px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  {driveConnecting ? 'Bağlanıyor...' : "Drive'a Bağlan"}
                </button>
              </div>
            </div>
          )}
          {showDriveUpdatePrompt && (
            <div className="mb-4 bg-white border border-teal-200 rounded-xl px-3.5 py-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <HardDrive className="w-4 h-4 text-teal-700 mt-0.5 sm:mt-0 shrink-0" />
                <p className="text-xs text-slate-700 leading-relaxed">
                  {driveToken
                    ? 'Yeni işlemleriniz kaydedildi — Google Drive dosyalarınızı şimdi güncelleyebilirsiniz.'
                    : 'Yeni işlemleriniz kaydedildi — Google Drive bağlantısını yenileyip dosyalarınızı güncelleyin.'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                <button
                  type="button"
                  onClick={() => setDismissedSyncHash(currentDataHash)}
                  className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                >
                  Şimdi Değil
                </button>
                <button
                  type="button"
                  onClick={() => openDriveModal(Boolean(driveToken))}
                  className="min-h-[36px] px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  {driveToken ? "Drive'ı Güncelle" : "Drive'a Bağlan"}
                </button>
              </div>
            </div>
          )}
          {dataLoading ? (
            <div className="space-y-6 animate-pulse">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-28 bg-white border border-slate-200 rounded-xl" />
                ))}
              </div>
              <div className="h-72 bg-white border border-slate-200 rounded-xl" />
            </div>
          ) : (
            <>
              {section === 'overview' && (
                <OverviewView
                  colonies={colonies}
                  inventory={inventory}
                  transactions={transactions}
                  onNavigate={handleSelectNav}
                  onSeedSample={handleSeedSample}
                  seeding={seeding}
                />
              )}
              {section === 'colonies' && (
                <ColoniesView
                  uid={user.uid}
                  colonies={colonies}
                  transactions={transactions}
                  autoOpenCreate={autoOpenFor === 'colonies'}
                  onConsumeAutoOpen={clearAutoOpen}
                />
              )}
              {section === 'trades' && (
                <TradesView
                  colonies={colonies}
                  inventory={inventory}
                  transactions={transactions}
                  onGoToOverview={() => handleSelectNav('overview')}
                  onOpenExcelImport={openExcelModal}
                />
              )}
              {section === 'inventory' && (
                <InventoryView
                  uid={user.uid}
                  colonies={colonies}
                  inventory={inventory}
                  transactions={transactions}
                  autoOpenCreate={autoOpenFor === 'inventory'}
                  onConsumeAutoOpen={clearAutoOpen}
                  onGoToColonies={() => handleSelectNav('colonies')}
                />
              )}
              {section === 'finance' && (
                <FinanceView
                  uid={user.uid}
                  colonies={colonies}
                  inventory={inventory}
                  transactions={transactions}
                  purchaseShortcuts={purchaseShortcuts}
                  activeTab={financeTab}
                  onTabChange={setFinanceTab}
                />
              )}
            </>
          )}
          </div>
        </main>
      </div>

      {/* Fixed Mobile Bottom Navigation Bar (Compact single-row in landscape for wider & taller view) */}
      <nav
        aria-label="Ana menü"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe px-safe"
      >
        <div className="grid grid-cols-5 h-15 mobile-landscape-bottom-nav">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectNav(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col mobile-landscape-nav-item items-center justify-center gap-0.5 min-h-[44px] transition-colors active:bg-slate-50 ${
                  active ? 'text-teal-700' : 'text-slate-500'
                }`}
              >
                <span className="relative">
                  <Icon className="w-5 h-5 mobile-landscape-nav-icon" strokeWidth={active ? 2.25 : 1.75} />
                  {item.id === 'inventory' && lowStockCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[15px] h-[15px] px-1 rounded-full bg-amber-600 text-white text-[9px] font-mono font-bold flex items-center justify-center">
                      {lowStockCount}
                    </span>
                  )}
                </span>
                <span
                  className={`text-[10px] mobile-landscape-nav-label leading-tight whitespace-nowrap ${
                    active ? 'font-semibold text-teal-800' : 'font-medium text-slate-500'
                  }`}
                >
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {tradeModalMode && (
        <TradeModal
          mode={tradeModalMode}
          uid={user.uid}
          colonies={colonies}
          inventory={inventory}
          transactions={transactions}
          purchaseShortcuts={purchaseShortcuts}
          onClose={() => setTradeModalMode(null)}
        />
      )}

      {canUseGoogleDrive && driveModalOpen && (
        <DriveSyncModal
          uid={user.uid}
          hatcheryName={hatcheryName}
          driveToken={driveToken}
          colonies={colonies}
          inventory={inventory}
          transactions={transactions}
          hasPendingChanges={hasPendingDriveChanges}
          syncPrefs={driveSyncPrefs}
          autoSyncRunning={autoSyncRunning}
          autoSyncApproved={driveSyncPrefs.autoSyncConfirmed}
          initialConfirmSync={driveModalInitialConfirm}
          onSyncSuccess={(syncedAtIso) => handleDriveSyncSuccess(syncedAtIso)}
          onToggleAutoPrompt={handleToggleDriveAutoPrompt}
          onToggleAutoSync={handleToggleDriveAutoSync}
          onOpenExcelImport={openExcelModal}
          onClose={() => setDriveModalOpen(false)}
        />
      )}

      {showAutoSyncConfirmDialog && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-xl border border-slate-200 p-5 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-teal-50 border border-teal-100 flex items-center justify-center shrink-0">
                <HardDrive className="w-4 h-4 text-teal-700" />
              </div>
              <div className="space-y-1 min-w-0">
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Otomatik Google Drive senkronizasyonu etkinleştirilsin mi?
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Bu onayı yalnızca bir kez vermeniz yeterlidir. Onayladığınızda{' '}
                  <span className="font-semibold text-slate-900">{DRIVE_FOLDER_NAME}</span>{' '}
                  klasöründeki aşağıdaki 2 dosya güncellenecek ve sonraki tüm girişlerinizde tekrar
                  onay beklemeden otomatik bağlanıp senkronize edilecektir:
                </p>
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5 text-xs text-slate-700">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-900">{DRIVE_CSV_FILENAME}</span>
                <span className="font-mono text-[11px] text-slate-500">
                  {transactions.length} işlem
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-900">{DRIVE_JSON_FILENAME}</span>
                <span className="font-mono text-[11px] text-slate-500">
                  {transactions.length} işlem · {colonies.length} canlı · {inventory.length}{' '}
                  envanter
                </span>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAutoSyncDismissedForSession(true)}
                className="min-h-[40px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors"
              >
                Şimdi Değil
              </button>
              <button
                type="button"
                onClick={handleConfirmAutoSyncForever}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
              >
                Onayla ve Otomatikleştir
              </button>
            </div>
          </div>
        </div>
      )}

      {excelModalOpen && (
        <ExcelImportModal
          uid={user.uid}
          colonies={colonies}
          inventory={inventory}
          transactions={transactions}
          onClose={() => setExcelModalOpen(false)}
        />
      )}

      {resetModalOpen && (
        <ResetDataModal
          uid={user.uid}
          colonyCount={colonies.length}
          inventoryCount={inventory.length}
          transactionCount={transactions.length}
          shortcutCount={purchaseShortcuts.length}
          onResetComplete={() => handleSelectNav('overview')}
          onClose={() => setResetModalOpen(false)}
        />
      )}

      <UpdateNotificationToast
        active={section === 'overview' && !dataLoading}
        canUseGoogleDrive={canUseGoogleDrive}
      />

      <OfflineBanner />
    </div>
  );
}
