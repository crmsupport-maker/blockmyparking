import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { getErrorMessage } from '@/lib/utils';
import type { MyQueueStatus, SlaOverview, SlaPolicy } from '@/types';

/** Queue status is live-ish: refresh on demand and every minute while mounted. */
const QUEUE_POLL_MS = 60_000;

export function useQueueStatus(bookingId: string | null | undefined, enabled = true, poll = true) {
  const [queue, setQueue] = useState<MyQueueStatus | null>(null);
  const [loading, setLoading] = useState(Boolean(enabled && bookingId));
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = useCallback(() => setRefreshKey((key) => key + 1), []);

  useEffect(() => {
    if (!enabled || !bookingId) {
      setQueue(null);
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    let timer: number | undefined;
    const load = async (showSpinner: boolean) => {
      if (showSpinner) setLoading(true);
      try {
        const status = await api.getMyQueueStatus({ bookingId });
        if (cancelled) return;
        setQueue(status);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(getErrorMessage(err, 'Could not load your queue position.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load(true);
    if (poll) timer = window.setInterval(() => void load(false), QUEUE_POLL_MS);
    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
    };
  }, [bookingId, enabled, poll, refreshKey]);

  return { queue, loading, error, refresh };
}

export function useSlaPolicy(enabled = true) {
  const [policy, setPolicy] = useState<SlaPolicy | null>(null);
  const [configured, setConfigured] = useState(false);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const reload = useCallback(() => setRefreshKey((key) => key + 1), []);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    api
      .getSlaPolicy()
      .then((result) => {
        if (cancelled) return;
        setPolicy(result.policy);
        setConfigured(result.configured);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, 'Could not load the SLA policy.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, refreshKey]);

  return { policy, configured, loading, error, reload };
}

export function useSlaOverview(enabled = true) {
  const [overview, setOverview] = useState<SlaOverview | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const reload = useCallback(() => setRefreshKey((key) => key + 1), []);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    api
      .getSlaOverview()
      .then((result) => {
        if (cancelled) return;
        setOverview(result);
        setError(null);
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, 'Could not load the SLA overview.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, refreshKey]);

  return { overview, loading, error, reload };
}
