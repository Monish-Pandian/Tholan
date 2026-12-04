import { apiGet } from './apiClient.js';

/**
 * Fetches backend application, server, and dual-MongoDB health status.
 * @param {{ signal?: AbortSignal }} [options]
 */
export async function fetchHealthStatus(options = {}) {
  const result = await apiGet('/api/v1/health', options);

  if (!result.data || typeof result.data !== 'object') {
    throw new Error(`Unexpected response from health endpoint (HTTP ${result.status})`);
  }

  return {
    httpStatus: result.status,
    ...result.data
  };
}
