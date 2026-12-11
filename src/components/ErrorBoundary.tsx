import React from 'react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let message = error.message || 'Beklenmeyen bir hata oluştu.';
    try {
      const parsed = JSON.parse(message);
      if (parsed && parsed.error) {
        if (String(parsed.error).includes('Quota exceeded')) {
          message =
            'Günlük ücretsiz veritabanı kullanım kotasına ulaşıldı. Kota ertesi gün otomatik yenilenir.';
        } else if (String(parsed.error).includes('insufficient permissions')) {
          message = 'Veritabanı yetki kontrolü başarısız oldu. Lütfen oturumunuzu yenileyip tekrar deneyin.';
        } else {
          message = `Veritabanı işlemi başarısız: ${parsed.error}`;
        }
      }
    } catch {
      // Plain error message
    }
    return { hasError: true, errorMessage: message };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Uygulama Hatası:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-lg font-semibold text-slate-900">Bir Sorun Oluştu</h2>
            <p className="text-sm text-slate-600 leading-relaxed">{this.state.errorMessage}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
            >
              Sayfayı Yenile
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
