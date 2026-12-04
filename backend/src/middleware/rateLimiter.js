import rateLimit from 'express-rate-limit';

/**
 * Creates a standardized API rate limiter middleware.
 * @param {{ windowMs: number, max: number }} options
 */
export function createApiRateLimiter({ windowMs, max }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests, please try again later.'
      }
    }
  });
}
