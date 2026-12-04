import { useCallback, useEffect, useState } from 'react';
import { fetchHealthStatus } from '../services/healthService.js';

/**
 * React hook for polling or refreshing backend health status.
 */
export function useHealthStatus() {
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async (signal) => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchHealthStatus({ signal });
      setHealth(data);
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setHealth(null);
        setError(err?.message || 'Unable to reach backend health endpoint');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const refresh = useCallback(() => {
    load();
  }, [load]);

  return { health, loading, error, refresh };
}
