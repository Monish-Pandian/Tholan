/**
 * Creates structured HTTP request logging middleware (without logging bodies or secrets).
 * @param {ReturnType<import('../utils/logger.js').createLogger>} logger
 * @returns {import('express').RequestHandler}
 */
export function createRequestLogger(logger) {
  return function requestLoggerMiddleware(req, res, next) {
    const startNs = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      logger.info('HTTP request completed', {
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs: Math.round(durationMs * 100) / 100
      });
    });
    next();
  };
}
