import { AppError } from '../utils/errors.js';

/**
 * Creates centralized Express error-handling middleware.
 * Sanitizes internal errors so secrets or stack traces never leak to clients.
 * @param {{
 *   logger: ReturnType<import('../utils/logger.js').createLogger>,
 *   nodeEnv?: string
 * }} options
 * @returns {import('express').ErrorRequestHandler}
 */
export function createErrorHandler({ logger, nodeEnv = 'development' }) {
  return function errorHandler(err, req, res, _next) {
    // Handle malformed JSON bodies cleanly
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({
        error: {
          code: 'INVALID_JSON',
          message: 'Malformed JSON request body'
        }
      });
    }

    if (err instanceof AppError && err.isOperational) {
      return res.status(err.statusCode).json({
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {})
        }
      });
    }

    logger.error('Unhandled server error', {
      method: req.method,
      path: req.originalUrl,
      errorName: err?.name || 'Error',
      ...(nodeEnv === 'development' && err?.message ? { errorMessage: err.message } : {})
    });

    return res.status(500).json({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'An unexpected error occurred'
      }
    });
  };
}
