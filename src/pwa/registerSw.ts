import { useCallback, useEffect, useState } from 'react';

export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

export interface PwaStatus {
  isOnline: boolean;
  isInstalled: boolean;
  canInstall: boolean;
  swReady: boolean;
  promptInstall: () => Promise<InstallOutcome>;
}

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt(): Promise<void>;
}

interface NavigatorWithStandalone extends Navigator {
  standalone?: boolean;
}

let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let capturedInstallPrompt: BeforeInstallPromptEvent | null = null;
const promptSubscribers = new Set<(prompt: BeforeInstallPromptEvent | null) => void>();

function notifyPromptSubscribers(prompt: BeforeInstallPromptEvent | null): void {
  capturedInstallPrompt = prompt;
  promptSubscribers.forEach((listener) => listener(prompt));
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    notifyPromptSubscribers(event as BeforeInstallPromptEvent);
  });

  window.addEventListener('appinstalled', () => {
    notifyPromptSubscribers(null);
  });
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const mediaStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone =
    typeof navigator !== 'undefined' &&
    (navigator as NavigatorWithStandalone).standalone === true;
  return mediaStandalone || iosStandalone;
}

/**
 * Registers the TideLine offline service worker (`/sw.js`) in production builds.
 * Safely skips registration during Vite dev mode so HMR is never disrupted.
 */
export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator)
  ) {
    return Promise.resolve(null);
  }

  if (!import.meta.env.PROD) {
    return Promise.resolve(null);
  }

  if (!registrationPromise) {
    registrationPromise = navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .catch(() => null);
  }

  return registrationPromise;
}

/**
 * Tracks network connectivity, PWA installation state, service worker readiness,
 * and exposes `promptInstall()` when the browser offers an install prompt.
 */
export function usePwaStatus(): PwaStatus {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectStandalone());
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => capturedInstallPrompt,
  );
  const [swReady, setSwReady] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      const promptEvent = event as BeforeInstallPromptEvent;
      capturedInstallPrompt = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      capturedInstallPrompt = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
    };

    const handlePromptSync = (prompt: BeforeInstallPromptEvent | null) => {
      setDeferredPrompt(prompt);
    };
    promptSubscribers.add(handlePromptSync);
    if (capturedInstallPrompt !== deferredPrompt) {
      setDeferredPrompt(capturedInstallPrompt);
    }

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;

    const handleDisplayModeChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setIsInstalled(true);
      } else {
        setIsInstalled(detectStandalone());
      }
    };

    if (mediaQuery) {
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', handleDisplayModeChange);
      } else if (typeof mediaQuery.addListener === 'function') {
        mediaQuery.addListener(handleDisplayModeChange);
      }
    }

    let cancelled = false;
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.ready
        .then(() => {
          if (!cancelled) {
            setSwReady(true);
          }
        })
        .catch(() => {
          // Ignore service worker readiness errors in restricted contexts
        });
    }

    return () => {
      cancelled = true;
      promptSubscribers.delete(handlePromptSync);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);

      if (mediaQuery) {
        if (typeof mediaQuery.removeEventListener === 'function') {
          mediaQuery.removeEventListener('change', handleDisplayModeChange);
        } else if (typeof mediaQuery.removeListener === 'function') {
          mediaQuery.removeListener(handleDisplayModeChange);
        }
      }
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<InstallOutcome> => {
    const activePrompt = deferredPrompt ?? capturedInstallPrompt;
    if (!activePrompt) {
      return 'unavailable';
    }

    try {
      await activePrompt.prompt();
      const choice = await activePrompt.userChoice;
      notifyPromptSubscribers(null);
      if (choice.outcome === 'accepted') {
        setIsInstalled(true);
      }
      return choice.outcome;
    } catch {
      notifyPromptSubscribers(null);
      return 'unavailable';
    }
  }, [deferredPrompt]);

  return {
    isOnline,
    isInstalled,
    canInstall: !isInstalled && deferredPrompt !== null,
    swReady,
    promptInstall,
  };
}
