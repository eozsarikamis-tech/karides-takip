import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// Release any stale soft portrait orientation lock if browser supports Screen Orientation API
try {
  if (typeof window !== 'undefined' && typeof window.screen?.orientation?.unlock === 'function') {
    window.screen.orientation.unlock();
  }
} catch {
  // Ignore browsers that restrict orientation.unlock() outside fullscreen
}

// Keep installed PWA & mobile browser updated with latest manifest and bundle
let reloadedForSwUpdate = false;
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloadedForSwUpdate) return;
    reloadedForSwUpdate = true;
    window.location.reload();
  });
}

registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    const checkForUpdate = () => {
      void registration.update().catch(() => {
        // Offline or transient check failure
      });
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        checkForUpdate();
      }
    });
  },
});

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
