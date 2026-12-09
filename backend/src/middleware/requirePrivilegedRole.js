import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export const CURATOR_OR_ADMIN_ROLES = Object.freeze(['KB_CURATOR', 'ADMIN']);
export const REVIEWER_OR_ADMIN_ROLES = Object.freeze(['KB_REVIEWER', 'ADMIN']);
export const CITIZEN_OR_ADMIN_ROLES = Object.freeze(['CITIZEN', 'ADMIN']);
export const PRIVILEGED_KB_ROLES = Object.freeze([
  'KB_CURATOR',
  'KB_REVIEWER',
  'ADMIN'
]);

/**
 * Middleware guarding privileged knowledge-base write, verification, and publication routes.
 * Authentication/JWT RBAC is deferred to a later phase, so anonymous requests are strictly
 * rejected with 401 rather than allowing unauthenticated access or fake dev bypasses.
 * @param {readonly string[]} [allowedRoles=PRIVILEGED_KB_ROLES]
 * @returns {import('express').RequestHandler}
 */
export function requirePrivilegedRole(allowedRoles = PRIVILEGED_KB_ROLES) {
  return function privilegedRoleMiddleware(req, _res, next) {
    if (!req.user || typeof req.user.actorId !== 'string' || !req.user.actorId.trim()) {
      return next(
        new UnauthorizedError(
          'Privileged knowledge-base operations require authenticated credentials'
        )
      );
    }

    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new ForbiddenError(
          'Your role does not permit this privileged knowledge-base operation'
        )
      );
    }

    return next();
  };
}
