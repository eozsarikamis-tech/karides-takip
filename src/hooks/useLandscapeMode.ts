import { useCallback, useEffect, useState } from 'react';

type OrientationLockValue = 'any' | 'natural' | 'landscape' | 'portrait';

interface ScreenOrientationLike {
  lock?: (orientation: OrientationLockValue) => Promise<void>;
  unlock?: () => void;
}

interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

function readIsLandscape(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia) {
    return window.matchMedia('(orientation: landscape)').matches;
  }
  return window.innerWidth > window.innerHeight;
}

function readIsFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export function useLandscapeMode() {
  const [isLandscape, setIsLandscape] = useState<boolean>(readIsLandscape);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(readIsFullscreen);
  const [rotationHint, setRotationHint] = useState<string | null>(null);

  useEffect(() => {
    const updateOrientation = () => {
      const nextLandscape = readIsLandscape();
      setIsLandscape(nextLandscape);
      if (nextLandscape) {
        setRotationHint(null);
      }
    };

    const updateFullscreen = () => {
      setIsFullscreen(readIsFullscreen());
      updateOrientation();
    };

    const mql =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(orientation: landscape)')
        : null;

    mql?.addEventListener?.('change', updateOrientation);
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    document.addEventListener('fullscreenchange', updateFullscreen);
    document.addEventListener('webkitfullscreenchange', updateFullscreen);

    return () => {
      mql?.removeEventListener?.('change', updateOrientation);
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
      document.removeEventListener('fullscreenchange', updateFullscreen);
      document.removeEventListener('webkitfullscreenchange', updateFullscreen);
    };
  }, []);

  const exitLandscapeLock = useCallback(async () => {
    const orientation = window.screen?.orientation as ScreenOrientationLike | undefined;
    try {
      orientation?.unlock?.();
    } catch {
      // Ignore unsupported unlock
    }
    const doc = document as FullscreenDocument;
    try {
      if (doc.fullscreenElement && doc.exitFullscreen) {
        await doc.exitFullscreen();
      } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen();
      }
    } catch {
      // Ignore fullscreen exit errors
    }
  }, []);

  const toggleLandscapeMode = useCallback(async () => {
    setRotationHint(null);
    const orientation = window.screen?.orientation as ScreenOrientationLike | undefined;

    if (isFullscreen || isLandscape) {
      await exitLandscapeLock();
      if (!isFullscreen && isLandscape) {
        setRotationHint(
          'Dikey görünüme dönmek için telefonunuzu dik tutabilirsiniz.'
        );
      }
      return;
    }

    const rootEl = document.documentElement as FullscreenElement;
    let enteredFullscreen = false;

    try {
      if (!readIsFullscreen()) {
        if (rootEl.requestFullscreen) {
          await rootEl.requestFullscreen();
          enteredFullscreen = true;
        } else if (rootEl.webkitRequestFullscreen) {
          await rootEl.webkitRequestFullscreen();
          enteredFullscreen = true;
        }
      }
    } catch {
      // Fullscreen may be unavailable (e.g. iOS Safari or restricted webview); still try orientation.lock
    }

    if (orientation && typeof orientation.lock === 'function') {
      try {
        await orientation.lock('landscape');
        setIsLandscape(true);
        return;
      } catch {
        // Orientation lock rejected by browser/OS
      }
    }

    // If fullscreen opened without rotating, exit fullscreen cleanly so user isn't stuck
    if (enteredFullscreen) {
      await exitLandscapeLock();
    }

    const isIOS = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    if (isIOS) {
      setRotationHint(
        'iPhone’da yan ekran için Denetim Merkezi’nden Dikey Yön Kilidi’ni kapatıp telefonu yan çevirin.'
      );
    } else if (isStandalone) {
      setRotationHint(
        'Telefonunuzda Otomatik Döndürme’yi açın. Eski ana ekran kısayolu dikey kilitli kaldıysa kısayolu kaldırıp yeniden ekleyin.'
      );
    } else {
      setRotationHint(
        'Bu tarayıcı tek dokunuşla döndürmeye izin vermiyor. Telefonun Otomatik Döndürme ayarını açıp cihazı yan çevirin.'
      );
    }
  }, [exitLandscapeLock, isFullscreen, isLandscape]);

  const dismissRotationHint = useCallback(() => setRotationHint(null), []);

  return {
    isLandscape,
    isFullscreen,
    rotationHint,
    toggleLandscapeMode,
    dismissRotationHint,
  };
}
