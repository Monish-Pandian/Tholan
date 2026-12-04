import { NotFoundError } from '../utils/errors.js';

/**
 * Handles unmatched routes by forwarding a 404 NotFoundError.
 * @type {import('express').RequestHandler}
 */
export function notFoundHandler(req, _res, next) {
  next(new NotFoundError(`Route not found: ${req.method} ${req.originalUrl}`));
}
