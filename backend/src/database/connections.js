import mongoose from 'mongoose';

const READY_STATE_LABELS = Object.freeze({
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting'
});

/**
 * Maps a Mongoose connection readyState code to a safe status label.
 * @param {number | undefined} readyState
 * @param {boolean} hasError
 * @returns {'connected' | 'connecting' | 'disconnecting' | 'disconnected' | 'error'}
 */
export function mapReadyState(readyState, hasError = false) {
  if (hasError && readyState !== 1) {
    return 'error';
  }
  return READY_STATE_LABELS[readyState] ?? 'disconnected';
}

/**
 * Creates an isolated dual-database manager for operational and analytical MongoDB stores.
 * Never exposes connection strings, credentials, or host details in status outputs.
 * @param {{
 *   operationalUri: string,
 *   analyticalUri: string,
 *   logger: ReturnType<import('../utils/logger.js').createLogger>,
 *   mongooseInstance?: typeof mongoose,
 *   serverSelectionTimeoutMS?: number
 * }} options
 */
export function createDatabaseManager({
  operationalUri,
  analyticalUri,
  logger,
  mongooseInstance = mongoose,
  serverSelectionTimeoutMS = 5000
}) {
  const state = {
    operational: { connection: null, hasError: false },
    analytical: { connection: null, hasError: false }
  };

  /**
   * @param {'operational' | 'analytical'} role
   * @param {string} uri
   * @returns {Promise<void>}
   */
  async function connectSingle(role, uri) {
    const conn = mongooseInstance.createConnection(uri, {
      serverSelectionTimeoutMS,
      maxPoolSize: 10
    });
    state[role].connection = conn;
    state[role].hasError = false;

    conn.on('connected', () => {
      state[role].hasError = false;
      logger.info(`MongoDB ${role} database connected`);
    });

    conn.on('disconnected', () => {
      logger.warn(`MongoDB ${role} database disconnected`);
    });

    conn.on('error', (err) => {
      state[role].hasError = true;
      logger.error(`MongoDB ${role} database error`, { errorName: err?.name || 'MongoError' });
    });

    try {
      await conn.asPromise();
    } catch (err) {
      state[role].hasError = true;
      logger.error(`Initial MongoDB ${role} connection failed`, {
        errorName: err?.name || 'MongoConnectionError'
      });
    }
  }

  /**
   * Connects both operational and analytical MongoDB instances independently.
   * Does not crash the process if MongoDB is temporarily unavailable so health checks report accurately.
   */
  async function connectAll() {
    await Promise.all([
      connectSingle('operational', operationalUri),
      connectSingle('analytical', analyticalUri)
    ]);
  }

  /**
   * Returns sanitized connection statuses without exposing URIs or internal topology.
   */
  function getStatus() {
    return {
      operational: mapReadyState(state.operational.connection?.readyState, state.operational.hasError),
      analytical: mapReadyState(state.analytical.connection?.readyState, state.analytical.hasError)
    };
  }

  /**
   * Gracefully closes both Mongoose connections.
   */
  async function closeAll() {
    const closePromises = [];
    for (const role of ['operational', 'analytical']) {
      const conn = state[role].connection;
      if (conn && typeof conn.close === 'function') {
        closePromises.push(
          conn.close().catch((err) => {
            logger.error(`Error closing MongoDB ${role} connection`, {
              errorName: err?.name || 'MongoCloseError'
            });
          })
        );
      }
    }
    await Promise.all(closePromises);
  }

  /**
   * Checks whether the operational MongoDB deployment supports multi-document transactions
   * (requires a replica set or mongos, not standalone mongod).
   * @returns {Promise<boolean>}
   */
  async function supportsOperationalTransactions() {
    const conn = state.operational.connection;
    if (!conn || conn.readyState !== 1 || !conn.db) {
      return false;
    }
    try {
      const hello = await conn.db.admin().command({ hello: 1 });
      return Boolean(hello?.setName || hello?.msg === 'isdbgrid');
    } catch {
      return false;
    }
  }

  return Object.freeze({
    connectAll,
    getStatus,
    closeAll,
    supportsOperationalTransactions,
    getOperationalConnection: () => state.operational.connection,
    getAnalyticalConnection: () => state.analytical.connection
  });
}
