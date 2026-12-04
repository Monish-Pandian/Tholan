/**
 * Builds the sanitized platform health report from database connection statuses.
 * Never exposes secrets, URIs, hostnames, or infrastructure fingerprints.
 * @param {{ getDatabaseStatus: () => { operational: string, analytical: string } }} deps
 */
export function createHealthService({ getDatabaseStatus }) {
  /**
   * @returns {{
   *   httpStatus: number,
   *   payload: {
   *     application: { name: string, status: 'ok' | 'degraded', timestamp: string },
   *     server: { status: 'up', uptimeSeconds: number },
   *     databases: { operational: string, analytical: string }
   *   }
   * }}
   */
  function getHealthReport() {
    const databases = getDatabaseStatus();
    const allConnected =
      databases.operational === 'connected' && databases.analytical === 'connected';

    return {
      httpStatus: allConnected ? 200 : 503,
      payload: {
        application: {
          name: 'THOLAN',
          status: allConnected ? 'ok' : 'degraded',
          timestamp: new Date().toISOString()
        },
        server: {
          status: 'up',
          uptimeSeconds: Math.floor(process.uptime())
        },
        databases: {
          operational: databases.operational,
          analytical: databases.analytical
        }
      }
    };
  }

  return Object.freeze({ getHealthReport });
}
