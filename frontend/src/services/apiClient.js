const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

/**
 * Performs a JSON GET request against the backend REST API.
 * Parses JSON even on non-2xx responses (such as 503 degraded health checks).
 * @param {string} path
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{ ok: boolean, status: number, data: unknown }>}
 */
export async function apiGet(path, options = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: options.signal
  });

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await response.json();
  }

  return {
    ok: response.ok,
    status: response.status,
    data
  };
}
