import { ValidationError } from '../utils/errors.js';

/**
 * Validates req.body, req.query, and req.params against Zod schemas.
 * Rejects invalid payloads with a standardized 400 ValidationError.
 * @param {{
 *   body?: import('zod').ZodTypeAny,
 *   query?: import('zod').ZodTypeAny,
 *   params?: import('zod').ZodTypeAny
 * }} schemas
 * @returns {import('express').RequestHandler}
 */
export function validate(schemas) {
  return function validateMiddleware(req, _res, next) {
    const issues = [];

    for (const target of ['params', 'query', 'body']) {
      const schema = schemas[target];
      if (!schema) {
        continue;
      }
      const result = schema.safeParse(req[target]);
      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push({
            location: target,
            path: issue.path.join('.') || target,
            message: issue.message
          });
        }
      } else {
        req[target] = result.data;
      }
    }

    if (issues.length > 0) {
      return next(new ValidationError('Invalid request input', issues));
    }
    return next();
  };
}
