import { useCallback, useEffect, useRef, useState } from 'react';

export interface WakeLockState {
  supported: boolean;
  active: boolean;
  error: string | null;
}

export function useWakeLock(shouldKeepAwake: boolean): WakeLockState {
  const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sentinelRef = useRef<WakeLockSentinel | null>(null);

  const release = useCallback(async () => {
    if (sentinelRef.current) {
      try {
        await sentinelRef.current.release();
      } catch {
        // Already released by browser
      }
      sentinelRef.current = null;
    }
    setActive(false);
  }, []);

  const acquire = useCallback(async () => {
    if (!supported || document.visibilityState !== 'visible') return;
    if (sentinelRef.current && !sentinelRef.current.released) {
      setActive(true);
      return;
    }

    try {
      const sentinel = await navigator.wakeLock.request('screen');
      sentinelRef.current = sentinel;
      setActive(true);
      setError(null);

      sentinel.addEventListener('release', () => {
        setActive(false);
      });
    } catch (err) {
      setActive(false);
      setError(err instanceof Error ? err.message : 'Wake Lock request declined.');
    }
  }, [supported]);

  useEffect(() => {
    if (shouldKeepAwake) {
      void acquire();
    } else {
      void release();
    }
  }, [shouldKeepAwake, acquire, release]);

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && shouldKeepAwake) {
        void acquire();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [shouldKeepAwake, acquire]);

  useEffect(() => {
    return () => {
      void release();
    };
  }, [release]);

  return { supported, active, error };
}
