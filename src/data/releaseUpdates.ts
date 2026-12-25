export interface ReleaseUpdateItem {
  id: string;
  title: string;
  description: string;
}

export const APP_UPDATE_VERSION = '2026.12.25-3';
export const APP_UPDATE_DATE_LABEL = '25 Ara 2026';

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
    {
      id: 'auto-turkish-title-case',
      title: 'Otomatik Baş Harf Büyütme',
      description:
        'Uygulama içinde yazılan tüm metinler, kayıtlar ve Excel aktarımları Türkçe kurallarına uygun şekilde her kelimenin ilk harfi büyük olacak biçimde otomatik işlenir.',
    },
    {
      id: 'bought-from-sold-to-tabs',
      title: 'Kimden Alındı & Kime Satıldı Sekmeleri',
      description:
        'Alım kayıtlarında "Kimden Alındı", satış kayıtlarında "Kime Satıldı" girebilir; Alış & Satış ekranındaki ilgili sekmelerden kişi ve firmalara göre takip edebilirsiniz.',
    },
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
