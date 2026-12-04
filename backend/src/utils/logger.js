const LEVEL_WEIGHTS = Object.freeze({
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
});

const URI_CREDENTIALS_REGEX = /(mongodb(?:\+srv)?:\/\/)([^:@\s]+):([^@\s]+)@/gi;

/**
 * Redacts embedded credentials from log metadata strings.
 * @param {unknown} value
 * @returns {unknown}
 */
export function sanitizeLogValue(value) {
  if (typeof value === 'string') {
    return value.replace(URI_CREDENTIALS_REGEX, '$1***:***@');
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeLogValue);
  }
  if (value !== null && typeof value === 'object') {
    const cleaned = {};
    for (const [key, val] of Object.entries(value)) {
      if (/uri|secret|password|token|key/i.test(key)) {
        cleaned[key] = '[REDACTED]';
      } else {
        cleaned[key] = sanitizeLogValue(val);
      }
    }
    return cleaned;
  }
  return value;
}

/**
 * Creates a structured JSON logger.
 * @param {'debug' | 'info' | 'warn' | 'error'} [minLevel='info']
 */
export function createLogger(minLevel = 'info') {
  const threshold = LEVEL_WEIGHTS[minLevel] ?? LEVEL_WEIGHTS.info;

  /**
   * @param {'debug' | 'info' | 'warn' | 'error'} level
   * @param {string} message
   * @param {Record<string, unknown>} [meta]
   */
  function write(level, message, meta = {}) {
    if ((LEVEL_WEIGHTS[level] ?? 0) < threshold) {
      return;
    }
    const entry = {
      timestamp: new Date().toISOString(),
      level,
      service: 'tholan-backend',
      message: sanitizeLogValue(message),
      ...(Object.keys(meta).length > 0 ? { meta: sanitizeLogValue(meta) } : {})
    };
    const serialized = JSON.stringify(entry);
    if (level === 'error') {
      console.error(serialized);
    } else if (level === 'warn') {
      console.warn(serialized);
    } else {
      console.log(serialized);
    }
  }

  return Object.freeze({
    debug: (message, meta) => write('debug', message, meta),
    info: (message, meta) => write('info', message, meta),
    warn: (message, meta) => write('warn', message, meta),
    error: (message, meta) => write('error', message, meta)
  });
}
