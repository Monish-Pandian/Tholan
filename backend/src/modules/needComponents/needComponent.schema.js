import { z } from 'zod';

export const NEED_COMPONENT_CODES = Object.freeze([
  'tuition_fee',
  'hostel_living',
  'stipend_allowance',
  'academic_hardware',
  'commute_transport',
  'exam_coaching_fee'
]);

export const MEASUREMENT_TYPES = Object.freeze([
  'QUANTITATIVE_MONETARY',
  'CATEGORICAL_ITEM'
]);

export const CANONICAL_UNITS = Object.freeze([
  'PAISE_PER_YEAR',
  'PAISE_PER_MONTH',
  'ONE_TIME_PAISE',
  'DEVICE_COUNT'
]);

export const COMPONENT_PERIODS = Object.freeze([
  'YEARLY',
  'MONTHLY',
  'ONE_TIME',
  'NONE'
]);

export const BENEFIT_TYPES = Object.freeze([
  'QUANTITATIVE_PAISE',
  'CATEGORICAL_STATE'
]);

export const VALID_UNIT_COMBINATIONS = Object.freeze({
  QUANTITATIVE_MONETARY: {
    benefitType: 'QUANTITATIVE_PAISE',
    units: {
      PAISE_PER_YEAR: { period: 'YEARLY', annualMultiplier: 1 },
      PAISE_PER_MONTH: { period: 'MONTHLY', annualMultiplier: 12 },
      ONE_TIME_PAISE: { period: 'ONE_TIME', annualMultiplier: 1 }
    }
  },
  CATEGORICAL_ITEM: {
    benefitType: 'CATEGORICAL_STATE',
    units: {
      DEVICE_COUNT: { period: 'NONE', annualMultiplier: 1 }
    }
  }
});

/**
 * Validates that measurementType, benefitType, canonicalUnit, period, and annualMultiplier
 * form a consistent combination.
 * @param {{
 *   measurementType: string,
 *   benefitType: string,
 *   canonicalUnit: string,
 *   period: string,
 *   annualMultiplier: number
 * }} data
 * @returns {{ valid: boolean, reason?: string }}
 */
export function validateNeedComponentCombination(data) {
  const spec = VALID_UNIT_COMBINATIONS[data.measurementType];
  if (!spec) {
    return { valid: false, reason: `Unsupported measurementType: ${data.measurementType}` };
  }
  if (data.benefitType !== spec.benefitType) {
    return {
      valid: false,
      reason: `measurementType ${data.measurementType} requires benefitType ${spec.benefitType}`
    };
  }
  const unitSpec = spec.units[data.canonicalUnit];
  if (!unitSpec) {
    return {
      valid: false,
      reason: `canonicalUnit ${data.canonicalUnit} is invalid for measurementType ${data.measurementType}`
    };
  }
  if (data.period !== unitSpec.period) {
    return {
      valid: false,
      reason: `canonicalUnit ${data.canonicalUnit} requires period ${unitSpec.period}`
    };
  }
  if (data.annualMultiplier !== unitSpec.annualMultiplier) {
    return {
      valid: false,
      reason: `canonicalUnit ${data.canonicalUnit} requires annualMultiplier ${unitSpec.annualMultiplier}`
    };
  }
  return { valid: true };
}

const bilingualLabelSchema = z
  .object({
    en: z.string().trim().min(1).max(200),
    ta: z.string().trim().min(1).max(200)
  })
  .strict();

export const createNeedComponentSchema = z
  .object({
    code: z.enum(NEED_COMPONENT_CODES),
    label: bilingualLabelSchema,
    measurementType: z.enum(MEASUREMENT_TYPES),
    benefitType: z.enum(BENEFIT_TYPES),
    canonicalUnit: z.enum(CANONICAL_UNITS),
    period: z.enum(COMPONENT_PERIODS),
    annualMultiplier: z.number().int().min(1).max(365),
    isActive: z.boolean().default(true)
  })
  .strict()
  .superRefine((data, ctx) => {
    const check = validateNeedComponentCombination(data);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: check.reason
      });
    }
  });

export const updateNeedComponentSchema = z
  .object({
    label: bilingualLabelSchema.optional(),
    isActive: z.boolean().optional()
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field (label or isActive) must be provided'
  });

export const needComponentCodeParamSchema = z
  .object({
    code: z.enum(NEED_COMPONENT_CODES)
  })
  .strict();

export const listNeedComponentsQuerySchema = z
  .object({
    isActive: z
      .enum(['true', 'false'])
      .transform((val) => val === 'true')
      .optional()
  })
  .strict();
