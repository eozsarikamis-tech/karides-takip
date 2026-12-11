export interface ReleaseUpdateItem {
  id: string;
  title: string;
  description: string;
}

export const APP_UPDATE_VERSION = '2026.12.11-3';
export const APP_UPDATE_DATE_LABEL = '11 Ara 2026';

export function getReleaseUpdates(canUseGoogleDrive: boolean): ReleaseUpdateItem[] {
  const driveUpdate: ReleaseUpdateItem[] = canUseGoogleDrive
    ? [
        {
          id: 'auto-drive-sync',
          title: 'Otomatik Google Drive Bağlantısı & Senkronizasyon',
          description:
            'Uygulama açılışında Drive otomatik bağlanır; oturum onayıyla her işleminiz otomatik senkronize edilir.',
        },
      ]
    : [];

  return [
    ...driveUpdate,
    {
      id: 'hongsloi-icon',
      title: 'Gerçekçi ve Şeffaf Apistogramma hongsloi Simgesi',
      description: 'Uygulama, sekme ve ana ekran simgesi şeffaf arka planlı gerçekçi tasarımla yenilendi.',
    },
    {
      id: 'net-unit-cost-all',
      title: 'Tüm Ürünlerde Ort. Birim Maliyet',
      description:
        'Alınıp satılan tüm ürünlerde (Alış − Satış) / Stok hesabı; kâr fazlası yeşil +, kalan maliyet kırmızı gösterilir.',
    },
    {
      id: 'birth-zero-cost',
      title: 'Otomatik Doğum Algılama (0 ₺)',
      description:
        'Canlı stoğu alış dışında manuel artırıldığında doğum algılanır ve 0 ₺ maliyetle işlenir.',
    },
    {
      id: 'shared-db-whitelist',
      title: 'Ortak Veritabanı & Yetkili Giriş',
      description:
        'Yetkili hesaplar aynı ortak üretimhane verilerini paylaşır; yetkisiz girişler engellenir.',
    },
    {
      id: 'excel-pwa-drive',
      title: canUseGoogleDrive
        ? 'Google Drive, Excel & Mobil Uygulama'
        : 'Excel İçe Aktarım & Mobil Uygulama',
      description: canUseGoogleDrive
        ? 'Drive yedekleme, Excel şablonuyla toplu aktarım ve ana ekrana kurulum (PWA) aktif.'
        : 'Excel şablonuyla toplu veri aktarımı ve ana ekrana kurulum (PWA) aktif.',
    },
  ];
}
