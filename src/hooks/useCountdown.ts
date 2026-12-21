import { useEffect, useRef, useState } from 'react';
import { formatCountdown } from '@/lib/utils';

interface CountdownState {
  remainingMs: number;
  totalSeconds: number;
  expired: boolean;
  label: string;
}

/**
 * Ticks once per second toward `targetMs`. When the target passes, `onExpire`
 * is invoked exactly once for that target (used to refresh slot availability).
 */
export function useCountdown(targetMs: number | null | undefined, onExpire?: () => void): CountdownState {
  const [now, setNow] = useState<number>(() => Date.now());
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;
  const firedFor = useRef<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    if (!targetMs) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [targetMs]);

  const remainingMs = targetMs ? Math.max(0, targetMs - now) : 0;
  const expired = Boolean(targetMs && remainingMs <= 0);

  useEffect(() => {
    if (!expired || !targetMs) return;
    if (firedFor.current === targetMs) return;
    firedFor.current = targetMs;
    onExpireRef.current?.();
  }, [expired, targetMs]);

  return {
    remainingMs,
    totalSeconds: Math.ceil(remainingMs / 1000),
    expired,
    label: formatCountdown(remainingMs),
  };
}
