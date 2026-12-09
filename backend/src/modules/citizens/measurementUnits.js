import { ValidationError } from '../../utils/errors.js';

/**
 * Controlled, versioned non-monetary measurement vocabulary for Stage 2 CitizenNeedProfile.
 * Enables deterministic validation and integer-safe decimal scaling without converting
 * non-monetary physical or service needs into fabricated rupee amounts.
 *
 * Compatibility note regarding Stage 1:
 * Stage 1 NeedComponent (backend/src/modules/needComponents/needComponent.schema.js)
 * currently constrains persistent NeedComponent documents to:
 *   - measurementType: ['QUANTITATIVE_MONETARY', 'CATEGORICAL_ITEM']
 *   - canonicalUnit: ['PAISE_PER_YEAR', 'PAISE_PER_MONTH', 'ONE_TIME_PAISE', 'DEVICE_COUNT']
 * Until an approved future Stage 1 amendment extends NeedComponent enums, only
 * DEVICE_COUNT can pair with an existing persisted NeedComponent record in tholan_operational,
 * while KILOGRAM, LITRE, KILOWATT_HOUR, HOUR, ITEM_COUNT, and SERVICE_UNIT are enforced
 * cleanly at the Stage 2 vocabulary, Zod, Mongoose, and arithmetic layers.
 */
export const MEASUREMENT_UNIT_VOCABULARY_VERSION = '1.0.0';

export const MAX_NON_MONETARY_SCALE = 4;

export const NON_MONETARY_UNIT_VOCABULARY = Object.freeze({
  DEVICE_COUNT: Object.freeze({
    unit: 'DEVICE_COUNT',
    dimension: 'DISCRETE_COUNT',
    allowedPeriods: Object.freeze(['NONE', 'ONE_TIME', 'YEARLY']),
    maxScale: 0,
    description: 'Discrete physical device count (e.g., laptops, assistive devices)'
  }),
  ITEM_COUNT: Object.freeze({
    unit: 'ITEM_COUNT',
    dimension: 'DISCRETE_COUNT',
    allowedPeriods: Object.freeze(['NONE', 'ONE_TIME', 'MONTHLY', 'YEARLY']),
    maxScale: 2,
    description: 'Discrete kit or supply unit count (e.g., textbook sets, nutrition kits)'
  }),
  SERVICE_UNIT: Object.freeze({
    unit: 'SERVICE_UNIT',
    dimension: 'SERVICE_QUANTITY',
    allowedPeriods: Object.freeze(['NONE', 'ONE_TIME', 'MONTHLY', 'YEARLY']),
    maxScale: 2,
    description: 'Countable welfare or support service sessions/units'
  }),
  KILOGRAM: Object.freeze({
    unit: 'KILOGRAM',
    dimension: 'MASS',
    allowedPeriods: Object.freeze(['NONE', 'ONE_TIME', 'MONTHLY', 'YEARLY']),
    maxScale: MAX_NON_MONETARY_SCALE,
    description: 'Mass quantity in kilograms (scalable by 10^scale for canonical precision)'
  }),
  LITRE: Object.freeze({
    unit: 'LITRE',
    dimension: 'VOLUME',
    allowedPeriods: Object.freeze(['NONE', 'ONE_TIME', 'MONTHLY', 'YEARLY']),
    maxScale: MAX_NON_MONETARY_SCALE,
    description: 'Volume quantity in litres (scalable by 10^scale for canonical precision)'
  }),
  KILOWATT_HOUR: Object.freeze({
    unit: 'KILOWATT_HOUR',
    dimension: 'ENERGY',
    allowedPeriods: Object.freeze(['NONE', 'ONE_TIME', 'MONTHLY', 'YEARLY']),
    maxScale: MAX_NON_MONETARY_SCALE,
    description: 'Electrical energy consumption/allocation in kWh'
  }),
  HOUR: Object.freeze({
    unit: 'HOUR',
    dimension: 'DURATION',
    allowedPeriods: Object.freeze(['NONE', 'ONE_TIME', 'MONTHLY', 'YEARLY']),
    maxScale: MAX_NON_MONETARY_SCALE,
    description: 'Training, care, or coaching duration in hours'
  })
});

export const NON_MONETARY_QUANTITATIVE_UNITS = Object.freeze(
  Object.keys(NON_MONETARY_UNIT_VOCABULARY)
);

/**
 * Looks up a canonical non-monetary unit specification.
 * @param {string} unit
 */
export function getNonMonetaryUnitSpec(unit) {
  if (typeof unit !== 'string' || !Object.hasOwn(NON_MONETARY_UNIT_VOCABULARY, unit)) {
    return null;
  }
  return NON_MONETARY_UNIT_VOCABULARY[unit];
}

/**
 * Validates unit and period compatibility against the Stage 2 non-monetary vocabulary.
 * @param {{ unit: string, period: string, scale?: number }} input
 * @returns {{ valid: boolean, reason?: string, spec?: Record<string, any> }}
 */
export function validateNonMonetaryUnitSpec(input) {
  const spec = getNonMonetaryUnitSpec(input?.unit);
  if (!spec) {
    return {
      valid: false,
      reason: `Unsupported non-monetary unit: ${input?.unit}`
    };
  }
  if (!spec.allowedPeriods.includes(input.period)) {
    return {
      valid: false,
      reason: `Unit '${spec.unit}' does not allow period '${input.period}'`
    };
  }
  const scale = input.scale ?? 0;
  if (!Number.isInteger(scale) || scale < 0 || scale > spec.maxScale) {
    return {
      valid: false,
      reason: `Unit '${spec.unit}' requires integer scale between 0 and ${spec.maxScale}`
    };
  }
  return { valid: true, spec };
}

/**
 * Computes canonicalValue = value * (10 ** scale) using strict safe-integer checks
 * to prevent IEEE-754 floating-point precision loss or silent overflow.
 * @param {number} value
 * @param {number} scale
 * @returns {number}
 */
export function computeSafeCanonicalQuantity(value, scale = 0) {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isSafeInteger(value) || value < 1) {
    throw new ValidationError('nonMonetaryQuantity.value must be a positive safe integer >= 1');
  }
  if (typeof scale !== 'number' || !Number.isInteger(scale) || scale < 0 || scale > MAX_NON_MONETARY_SCALE) {
    throw new ValidationError(
      `nonMonetaryQuantity.scale must be an integer between 0 and ${MAX_NON_MONETARY_SCALE}`
    );
  }

  const factor = 10 ** scale;
  const maxSafeInput = Math.floor(Number.MAX_SAFE_INTEGER / factor);
  if (value > maxSafeInput) {
    throw new ValidationError(
      `nonMonetaryQuantity (${value} * 10^${scale}) exceeds Number.MAX_SAFE_INTEGER`
    );
  }

  const canonicalValue = value * factor;
  if (!Number.isSafeInteger(canonicalValue) || canonicalValue < 1) {
    throw new ValidationError('Calculated canonicalValue is not a positive safe integer');
  }
  return canonicalValue;
}

/**
 * Computes normalised annual monetary amount in integer paise with safe-integer overflow guards.
 * @param {number} amountPaise
 * @param {number} multiplier
 * @returns {number}
 */
export function computeSafeAnnualPaise(amountPaise, multiplier = 1) {
  if (
    typeof amountPaise !== 'number' ||
    !Number.isFinite(amountPaise) ||
    !Number.isSafeInteger(amountPaise) ||
    amountPaise < 1
  ) {
    throw new ValidationError('monetaryAmount.amountPaise must be a positive safe integer >= 1');
  }
  if (typeof multiplier !== 'number' || !Number.isSafeInteger(multiplier) || multiplier < 1) {
    throw new ValidationError('annualMultiplier must be a positive safe integer >= 1');
  }
  const maxSafeInput = Math.floor(Number.MAX_SAFE_INTEGER / multiplier);
  if (amountPaise > maxSafeInput) {
    throw new ValidationError('Normalised annual paise exceeds Number.MAX_SAFE_INTEGER');
  }
  const normalised = amountPaise * multiplier;
  if (!Number.isSafeInteger(normalised)) {
    throw new ValidationError('Calculated normalisedAnnualPaise is not a safe integer');
  }
  return normalised;
}
