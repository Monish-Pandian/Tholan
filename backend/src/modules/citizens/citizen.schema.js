import { z } from 'zod';
import {
  ATTRIBUTE_VOCABULARY_VERSION,
  FACT_VALUE_TYPES,
  FORBIDDEN_PII_KEY_PATTERN,
  validateFactAgainstVocabulary
} from './attributeVocabulary.js';
import {
  MAX_NON_MONETARY_SCALE,
  NON_MONETARY_QUANTITATIVE_UNITS,
  computeSafeCanonicalQuantity,
  validateNonMonetaryUnitSpec
} from './measurementUnits.js';

export const SESSION_MODES = Object.freeze([
  'ANONYMOUS_EPHEMERAL',
  'REGISTERED_LINKED'
]);

export const PREFERRED_LANGUAGES = Object.freeze(['ta', 'en']);

export const PROVENANCE_TYPES = Object.freeze([
  'CITIZEN_REPORTED',
  'DOCUMENT_VERIFIED',
  'SYSTEM_INFERRED',
  'UNKNOWN'
]);

export const VERIFICATION_STATUSES = Object.freeze([
  'UNVERIFIED',
  'VERIFIED',
  'DISPUTED',
  'UNKNOWN'
]);

export const DOCUMENT_POSSESSION_STATUSES = Object.freeze([
  'POSSESSED',
  'MISSING',
  'PENDING',
  'UNKNOWN'
]);

export const FACT_PERIOD_TYPES = Object.freeze([
  'OPEN_ENDED',
  'ANNUAL_FY',
  'ACADEMIC_YEAR',
  'SEASONAL',
  'DATE_BOUNDED'
]);

export const NEED_ASSESSMENT_PERIOD_TYPES = Object.freeze([
  'ANNUAL_FY',
  'ACADEMIC_YEAR',
  'SEASONAL',
  'ONE_TIME',
  'ONGOING'
]);

export const NEED_PROFILE_LIFECYCLE_STATUSES = Object.freeze([
  'DRAFT',
  'ACTIVE',
  'SUPERSEDED',
  'ARCHIVED'
]);

export const NEED_CATEGORIES = Object.freeze([
  'QUANTITATIVE_MONETARY',
  'QUANTITATIVE_NON_MONETARY',
  'CATEGORICAL_ITEM'
]);

export { MAX_NON_MONETARY_SCALE, NON_MONETARY_QUANTITATIVE_UNITS };

export const MONETARY_INPUT_UNITS = Object.freeze([
  'PAISE_PER_YEAR',
  'PAISE_PER_MONTH',
  'ONE_TIME_PAISE'
]);

export const NEED_INPUT_UNITS = Object.freeze([
  ...MONETARY_INPUT_UNITS,
  ...NON_MONETARY_QUANTITATIVE_UNITS
]);

export const NEED_PERIODS = Object.freeze([
  'YEARLY',
  'MONTHLY',
  'ONE_TIME',
  'NONE'
]);

export const NEED_URGENCY_LEVELS = Object.freeze([
  'UNSPECIFIED',
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL'
]);

export const MAX_ELIGIBILITY_FACTS = 100;
export const MAX_ASSERTION_HISTORY = 10;
export const MAX_NEED_ITEMS = 25;

const objectIdStringSchema = z
  .string()
  .trim()
  .regex(/^[a-fA-F0-9]{24}$/, 'Must be a valid 24-character ObjectId');

// Extensible domain code: supports the 10 documented domains plus future uppercase domain codes
const domainCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Z][A-Z0-9_]{2,49}$/, 'domain must be an uppercase alphanumeric/underscore code');

const attributeKeySchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z][a-zA-Z0-9_]{1,99}$/, 'attributeKey must be alphanumeric/underscore starting with a letter')
  .refine(
    (key) => !FORBIDDEN_PII_KEY_PATTERN.test(key),
    'attributeKey matches forbidden PII pattern'
  );

const factValueUnionSchema = z.union([
  z.number().int().refine(Number.isSafeInteger, 'Numeric fact value must be a safe integer'),
  z.boolean(),
  z.string().trim().min(1).max(120),
  z.array(z.string().trim().min(1).max(60)).min(1).max(20),
  z.null()
]);

const CONTROL_CHAR_PATTERN = /[\u0000-\u001F\u007F]/;
const OBVIOUS_EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const OBVIOUS_PAN_PATTERN = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/;
const OBVIOUS_AADHAAR_OR_LONG_DIGITS_PATTERN = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/;
const OBVIOUS_INDIAN_MOBILE_PATTERN = /(?:\+91[\s-]?)?\b[6-9]\d{9}\b/;

/**
 * Lightweight local heuristic check for high-risk contact/ID PII patterns in free-text fields.
 * Intentionally does NOT claim complete PII detection (e.g. names/addresses cannot be guaranteed
 * without external NLP/PII classifiers, which are out of scope for Stage 2).
 * @param {string} text
 * @returns {{ valid: boolean, reason?: string }}
 */
export function validateSafeFreeText(text, fieldName = 'text') {
  if (typeof text !== 'string') {
    return { valid: false, reason: `${fieldName} must be a string` };
  }
  if (CONTROL_CHAR_PATTERN.test(text)) {
    return { valid: false, reason: `${fieldName} contains disallowed control characters` };
  }
  if (OBVIOUS_EMAIL_PATTERN.test(text)) {
    return { valid: false, reason: `${fieldName} must not contain email addresses` };
  }
  if (OBVIOUS_PAN_PATTERN.test(text)) {
    return { valid: false, reason: `${fieldName} must not contain PAN identifiers` };
  }
  if (OBVIOUS_AADHAAR_OR_LONG_DIGITS_PATTERN.test(text)) {
    return { valid: false, reason: `${fieldName} must not contain 12-digit ID numbers` };
  }
  if (OBVIOUS_INDIAN_MOBILE_PATTERN.test(text)) {
    return { valid: false, reason: `${fieldName} must not contain phone numbers` };
  }
  return { valid: true };
}

/**
 * Validates periodType, periodCode, and date boundaries across all supported CitizenNeedProfile period types.
 * @param {{ periodType: string, periodCode: string, startDate?: Date | null, endDate?: Date | null }} ap
 * @returns {{ valid: boolean, reason?: string, path?: string[] }}
 */
export function validateAssessmentPeriod(ap) {
  if (!ap || typeof ap !== 'object') {
    return { valid: false, reason: 'assessmentPeriod is required', path: [] };
  }
  const { periodType, periodCode, startDate = null, endDate = null } = ap;

  if (!startDate && endDate) {
    return {
      valid: false,
      reason: 'assessmentPeriod.endDate requires startDate to be specified',
      path: ['endDate']
    };
  }
  if (startDate && endDate && endDate <= startDate) {
    return {
      valid: false,
      reason: 'assessmentPeriod.endDate must be strictly after startDate',
      path: ['endDate']
    };
  }

  if (periodType === 'ACADEMIC_YEAR') {
    if (!/^\d{4}-\d{4}$/.test(periodCode)) {
      return {
        valid: false,
        reason: 'ACADEMIC_YEAR periodCode must follow YYYY-YYYY format',
        path: ['periodCode']
      };
    }
    const [startStr, endStr] = periodCode.split('-');
    const startYear = Number(startStr);
    const endYear = Number(endStr);
    if (endYear !== startYear + 1) {
      return {
        valid: false,
        reason: 'ACADEMIC_YEAR end year must equal start year + 1',
        path: ['periodCode']
      };
    }
    if (startDate && (startDate.getUTCFullYear() < startYear - 1 || startDate.getUTCFullYear() > endYear)) {
      return {
        valid: false,
        reason: 'ACADEMIC_YEAR startDate falls outside the declared academic years',
        path: ['startDate']
      };
    }
    if (endDate && (endDate.getUTCFullYear() < startYear || endDate.getUTCFullYear() > endYear + 1)) {
      return {
        valid: false,
        reason: 'ACADEMIC_YEAR endDate falls outside the declared academic years',
        path: ['endDate']
      };
    }
    return { valid: true };
  }

  if (periodType === 'ANNUAL_FY') {
    const match = /^(?:FY_(\d{4})_(\d{4})|(\d{4})-(\d{4}))$/.exec(periodCode);
    if (!match) {
      return {
        valid: false,
        reason: 'ANNUAL_FY periodCode must follow FY_YYYY_YYYY or YYYY-YYYY format',
        path: ['periodCode']
      };
    }
    const startYear = Number(match[1] || match[3]);
    const endYear = Number(match[2] || match[4]);
    if (endYear !== startYear + 1) {
      return {
        valid: false,
        reason: 'ANNUAL_FY end year must equal start year + 1',
        path: ['periodCode']
      };
    }
    if (startDate && endDate) {
      const spanDays = (endDate.getTime() - startDate.getTime()) / (24 * 60 * 60 * 1000);
      if (spanDays > 367) {
        return {
          valid: false,
          reason: 'ANNUAL_FY date range cannot exceed one financial year (367 days)',
          path: ['endDate']
        };
      }
    }
    if (startDate && (startDate.getUTCFullYear() < startYear || startDate.getUTCFullYear() > endYear)) {
      return {
        valid: false,
        reason: 'ANNUAL_FY startDate falls outside the declared financial year',
        path: ['startDate']
      };
    }
    if (endDate && (endDate.getUTCFullYear() < startYear || endDate.getUTCFullYear() > endYear)) {
      return {
        valid: false,
        reason: 'ANNUAL_FY endDate falls outside the declared financial year',
        path: ['endDate']
      };
    }
    return { valid: true };
  }

  if (periodType === 'SEASONAL') {
    const match = /^(?:KHARIF|RABI|ZAID|SUMMER|WINTER|MONSOON|SPRING|AUTUMN)_(\d{4})$/.exec(
      periodCode
    );
    if (!match) {
      return {
        valid: false,
        reason:
          'SEASONAL periodCode must follow <SEASON>_YYYY format (e.g. KHARIF_2026, RABI_2026)',
        path: ['periodCode']
      };
    }
    const seasonYear = Number(match[1]);
    if (startDate && Math.abs(startDate.getUTCFullYear() - seasonYear) > 1) {
      return {
        valid: false,
        reason: 'SEASONAL startDate is inconsistent with seasonal year',
        path: ['startDate']
      };
    }
    if (endDate && Math.abs(endDate.getUTCFullYear() - seasonYear) > 1) {
      return {
        valid: false,
        reason: 'SEASONAL endDate is inconsistent with seasonal year',
        path: ['endDate']
      };
    }
    return { valid: true };
  }

  if (periodType === 'ONE_TIME') {
    if (!/^ONE_TIME_[A-Z0-9_-]{3,40}$/.test(periodCode)) {
      return {
        valid: false,
        reason: 'ONE_TIME periodCode must start with ONE_TIME_ (e.g. ONE_TIME_2026_12)',
        path: ['periodCode']
      };
    }
    return { valid: true };
  }

  if (periodType === 'ONGOING') {
    if (periodCode !== 'ONGOING' && !/^ONGOING_[A-Z0-9_]{1,30}$/.test(periodCode)) {
      return {
        valid: false,
        reason: 'ONGOING periodCode must be ONGOING or ONGOING_<SUFFIX>',
        path: ['periodCode']
      };
    }
    if (endDate !== null) {
      return {
        valid: false,
        reason: 'ONGOING assessmentPeriod must not specify a fixed endDate',
        path: ['endDate']
      };
    }
    return { valid: true };
  }

  return {
    valid: false,
    reason: `Unsupported assessmentPeriod.periodType: ${periodType}`,
    path: ['periodType']
  };
}

/**
 * Validates CitizenProfile.eligibilityFacts[].validityPeriod consistency.
 * @param {{ periodType: string, periodCode: string, effectiveFrom?: Date | null, effectiveTo?: Date | null }} vp
 * @returns {{ valid: boolean, reason?: string, path?: string[] }}
 */
export function validateFactValidityPeriod(vp) {
  if (!vp || typeof vp !== 'object') {
    return { valid: false, reason: 'validityPeriod is required', path: [] };
  }
  const { periodType, periodCode, effectiveFrom = null, effectiveTo = null } = vp;

  if (!effectiveFrom && effectiveTo) {
    return {
      valid: false,
      reason: 'validityPeriod.effectiveTo requires effectiveFrom',
      path: ['effectiveTo']
    };
  }
  if (effectiveFrom && effectiveTo && effectiveTo <= effectiveFrom) {
    return {
      valid: false,
      reason: 'validityPeriod.effectiveTo must be strictly after effectiveFrom',
      path: ['effectiveTo']
    };
  }

  if (periodType === 'OPEN_ENDED') {
    if (periodCode !== 'CURRENT' && !/^OPEN_[A-Z0-9_]{1,40}$/.test(periodCode)) {
      return {
        valid: false,
        reason: 'OPEN_ENDED validityPeriod must use periodCode CURRENT or OPEN_<SUFFIX>',
        path: ['periodCode']
      };
    }
    if (effectiveTo !== null) {
      return {
        valid: false,
        reason: 'OPEN_ENDED validityPeriod must have effectiveTo null',
        path: ['effectiveTo']
      };
    }
    return { valid: true };
  }

  if (periodType === 'DATE_BOUNDED') {
    if (!effectiveFrom || !effectiveTo) {
      return {
        valid: false,
        reason: 'DATE_BOUNDED validityPeriod requires both effectiveFrom and effectiveTo',
        path: ['effectiveTo']
      };
    }
    if (!/^[A-Z0-9_-]{3,60}$/.test(periodCode)) {
      return {
        valid: false,
        reason: 'DATE_BOUNDED periodCode must be uppercase alphanumeric/underscore/hyphen',
        path: ['periodCode']
      };
    }
    return { valid: true };
  }

  return validateAssessmentPeriod({
    periodType,
    periodCode,
    startDate: effectiveFrom,
    endDate: effectiveTo
  });
}

/**
 * Validates consistency between provenance, verificationStatus, and confidence.
 * Ensures SYSTEM_INFERRED and CITIZEN_REPORTED cannot masquerade as VERIFIED.
 * @param {{ provenance: string, verificationStatus: string, confidence: number | null }} entry
 * @returns {{ valid: boolean, reason?: string }}
 */
export function validateProvenanceAndVerification(entry) {
  if (entry.provenance === 'UNKNOWN') {
    if (entry.verificationStatus !== 'UNKNOWN') {
      return {
        valid: false,
        reason: 'UNKNOWN provenance requires verificationStatus UNKNOWN'
      };
    }
    if (entry.confidence !== null && entry.confidence !== undefined) {
      return {
        valid: false,
        reason: 'UNKNOWN provenance must have confidence null'
      };
    }
    return { valid: true };
  }

  if (entry.verificationStatus === 'UNKNOWN') {
    return {
      valid: false,
      reason: `provenance '${entry.provenance}' cannot pair with verificationStatus UNKNOWN`
    };
  }

  if (entry.provenance === 'SYSTEM_INFERRED') {
    if (entry.verificationStatus === 'VERIFIED') {
      return {
        valid: false,
        reason: 'SYSTEM_INFERRED information can never have verificationStatus VERIFIED'
      };
    }
    if (
      typeof entry.confidence !== 'number' ||
      !Number.isFinite(entry.confidence) ||
      entry.confidence < 0 ||
      entry.confidence > 1
    ) {
      return {
        valid: false,
        reason: 'SYSTEM_INFERRED requires numeric confidence between 0 and 1'
      };
    }
    return { valid: true };
  }

  if (entry.provenance === 'CITIZEN_REPORTED' && entry.verificationStatus === 'VERIFIED') {
    return {
      valid: false,
      reason: 'CITIZEN_REPORTED facts cannot be marked VERIFIED without DOCUMENT_VERIFIED provenance'
    };
  }

  if (entry.confidence !== null && entry.confidence !== undefined) {
    return {
      valid: false,
      reason: `confidence must be null for provenance '${entry.provenance}'`
    };
  }

  return { valid: true };
}

export const coarseLocationFieldSchema = z
  .object({
    value: z
      .string()
      .trim()
      .min(2)
      .max(80)
      .regex(/^[A-Za-z][A-Za-z .'-]{1,79}$/, 'Location name must contain alphabetic characters only')
      .nullable(),
    provenance: z.enum(PROVENANCE_TYPES),
    verificationStatus: z.enum(VERIFICATION_STATUSES),
    confidence: z.number().min(0).max(1).nullable().default(null),
    sourceRef: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[A-Za-z0-9_.:/-]{1,120}$/, 'sourceRef must be an opaque reference identifier')
      .nullable()
      .default(null)
  })
  .strict()
  .superRefine((item, ctx) => {
    const pv = validateProvenanceAndVerification(item);
    if (!pv.valid) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: pv.reason });
    }
    if (item.provenance === 'UNKNOWN' && item.value !== null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'UNKNOWN location field must have value null' });
    }
    if (item.provenance !== 'UNKNOWN' && item.value === null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Non-UNKNOWN location field requires non-null value' });
    }
  });

export const coarseLocationSchema = z
  .object({
    state: coarseLocationFieldSchema.nullable().default(null),
    district: coarseLocationFieldSchema.nullable().default(null)
  })
  .strict();

export const documentPossessionItemSchema = z
  .object({
    docCode: z
      .string()
      .trim()
      .min(2)
      .max(100)
      .regex(/^[a-z0-9_]+$/),
    status: z.enum(DOCUMENT_POSSESSION_STATUSES),
    provenance: z.enum(PROVENANCE_TYPES)
  })
  .strict()
  .superRefine((item, ctx) => {
    if (item.status === 'UNKNOWN' && item.provenance !== 'UNKNOWN') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'UNKNOWN document status must have provenance UNKNOWN'
      });
    }
  });

export const validityPeriodSchema = z
  .object({
    periodType: z.enum(FACT_PERIOD_TYPES).default('OPEN_ENDED'),
    periodCode: z.string().trim().min(1).max(60).default('CURRENT'),
    effectiveFrom: z.coerce.date().nullable().default(null),
    effectiveTo: z.coerce.date().nullable().default(null)
  })
  .strict()
  .superRefine((vp, ctx) => {
    const check = validateFactValidityPeriod(vp);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: check.path || [],
        message: check.reason
      });
    }
  });

export const eligibilityFactInputSchema = z
  .object({
    attributeKey: attributeKeySchema,
    domain: domainCodeSchema,
    valueType: z.enum(FACT_VALUE_TYPES),
    value: factValueUnionSchema,
    unit: z.string().trim().min(1).max(60).nullable().default(null),
    provenance: z.enum(PROVENANCE_TYPES),
    verificationStatus: z.enum(VERIFICATION_STATUSES),
    confidence: z.number().min(0).max(1).nullable().default(null),
    validityPeriod: validityPeriodSchema.default({}),
    sourceRef: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[A-Za-z0-9_.:/-]{1,120}$/, 'sourceRef must be an opaque reference identifier')
      .nullable()
      .default(null),
    vocabularyVersion: z.string().trim().default(ATTRIBUTE_VOCABULARY_VERSION)
  })
  .strict()
  .superRefine((fact, ctx) => {
    const pv = validateProvenanceAndVerification(fact);
    if (!pv.valid) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: pv.reason });
    }
    const vocabCheck = validateFactAgainstVocabulary(fact);
    if (!vocabCheck.valid) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: vocabCheck.reason });
    }
    if (typeof fact.value === 'string') {
      const piiCheck = validateSafeFreeText(fact.value, 'fact.value');
      if (!piiCheck.valid) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: piiCheck.reason });
      }
    } else if (Array.isArray(fact.value)) {
      for (const entry of fact.value) {
        const piiCheck = validateSafeFreeText(entry, 'fact.value[]');
        if (!piiCheck.valid) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: piiCheck.reason });
        }
      }
    }
  });

export const createCitizenProfileSchema = z
  .object({
    preferredLanguage: z.enum(PREFERRED_LANGUAGES).default('en'),
    sessionMode: z.enum(SESSION_MODES).default('ANONYMOUS_EPHEMERAL'),
    location: coarseLocationSchema.nullable().default(null),
    eligibilityFacts: z.array(eligibilityFactInputSchema).max(MAX_ELIGIBILITY_FACTS).default([]),
    documentPossession: z.array(documentPossessionItemSchema).max(50).default([])
  })
  .strict()
  .superRefine((profile, ctx) => {
    const seen = new Set();
    for (const fact of profile.eligibilityFacts) {
      const key = `${fact.attributeKey}::${fact.validityPeriod.periodType}::${fact.validityPeriod.periodCode}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate eligibilityFact for (${fact.attributeKey}, ${fact.validityPeriod.periodType}:${fact.validityPeriod.periodCode})`
        });
      }
      seen.add(key);
    }
  });

export const updateCitizenPreferencesSchema = z
  .object({
    preferredLanguage: z.enum(PREFERRED_LANGUAGES).optional(),
    location: coarseLocationSchema.nullable().optional(),
    documentPossession: z.array(documentPossessionItemSchema).max(50).optional()
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one preference field must be provided'
  });

export const profileIdParamSchema = z
  .object({
    profileId: objectIdStringSchema
  })
  .strict();

export const needProfileIdParamSchema = z
  .object({
    needProfileId: objectIdStringSchema
  })
  .strict();

export const assessmentPeriodSchema = z
  .object({
    periodType: z.enum(NEED_ASSESSMENT_PERIOD_TYPES),
    periodCode: z.string().trim().min(2).max(60),
    startDate: z.coerce.date().nullable().default(null),
    endDate: z.coerce.date().nullable().default(null)
  })
  .strict()
  .superRefine((ap, ctx) => {
    const check = validateAssessmentPeriod(ap);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: check.path || [],
        message: check.reason
      });
    }
  });

const monetaryNeedAmountSchema = z
  .object({
    amountPaise: z
      .number()
      .int()
      .min(1)
      .refine(Number.isSafeInteger, 'amountPaise must be a safe integer'),
    inputUnit: z.enum(MONETARY_INPUT_UNITS),
    period: z.enum(['YEARLY', 'MONTHLY', 'ONE_TIME'])
  })
  .strict()
  .superRefine((m, ctx) => {
    const expectedPeriod =
      m.inputUnit === 'PAISE_PER_YEAR'
        ? 'YEARLY'
        : m.inputUnit === 'PAISE_PER_MONTH'
          ? 'MONTHLY'
          : 'ONE_TIME';
    if (m.period !== expectedPeriod) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['period'],
        message: `Monetary inputUnit '${m.inputUnit}' requires period '${expectedPeriod}'`
      });
    }
  });

const nonMonetaryQuantitySchema = z
  .object({
    value: z
      .number()
      .int()
      .min(1)
      .refine(Number.isSafeInteger, 'nonMonetaryQuantity.value must be a safe integer'),
    scale: z.number().int().min(0).max(MAX_NON_MONETARY_SCALE).default(0),
    unit: z.enum(NON_MONETARY_QUANTITATIVE_UNITS),
    period: z.enum(NEED_PERIODS)
  })
  .strict()
  .superRefine((q, ctx) => {
    const unitCheck = validateNonMonetaryUnitSpec(q);
    if (!unitCheck.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: unitCheck.reason
      });
      return;
    }
    try {
      computeSafeCanonicalQuantity(q.value, q.scale);
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['value'],
        message: err.message
      });
    }
  });

const categoricalRequestSchema = z
  .object({
    itemCategory: z
      .string()
      .trim()
      .min(2)
      .max(60)
      .regex(/^[a-zA-Z0-9][a-zA-Z0-9 _/-]{1,59}$/, 'itemCategory contains invalid characters'),
    itemLabel: z.string().trim().min(2).max(120),
    notes: z.string().trim().max(200).nullable().default(null)
  })
  .strict()
  .superRefine((cat, ctx) => {
    for (const [k, v] of [
      ['itemCategory', cat.itemCategory],
      ['itemLabel', cat.itemLabel],
      ['notes', cat.notes]
    ]) {
      if (v !== null) {
        const pii = validateSafeFreeText(v, `categoricalRequest.${k}`);
        if (!pii.valid) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: [k], message: pii.reason });
        }
      }
    }
  });

export const needItemInputSchema = z
  .object({
    needComponentId: objectIdStringSchema,
    componentCode: z
      .string()
      .trim()
      .min(2)
      .max(100)
      .regex(/^[a-z0-9_]+$/),
    domain: domainCodeSchema,
    needCategory: z.enum(NEED_CATEGORIES),
    monetaryAmount: monetaryNeedAmountSchema.nullable().default(null),
    nonMonetaryQuantity: nonMonetaryQuantitySchema.nullable().default(null),
    categoricalRequest: categoricalRequestSchema.nullable().default(null),
    urgency: z.enum(NEED_URGENCY_LEVELS).default('UNSPECIFIED'),
    conditions: z
      .array(
        z
          .string()
          .trim()
          .min(2)
          .max(60)
          .regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{1,59}$/, 'condition must be a structured code tag')
      )
      .max(20)
      .default([]),
    provenance: z.enum(PROVENANCE_TYPES),
    verificationStatus: z.enum(VERIFICATION_STATUSES),
    confidence: z.number().min(0).max(1).nullable().default(null),
    sourceRef: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[A-Za-z0-9_.:/-]{1,120}$/, 'sourceRef must be an opaque reference identifier')
      .nullable()
      .default(null)
  })
  .strict()
  .superRefine((item, ctx) => {
    const pv = validateProvenanceAndVerification(item);
    if (!pv.valid) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: pv.reason });
    }

    if (item.needCategory === 'QUANTITATIVE_MONETARY') {
      if (!item.monetaryAmount) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['monetaryAmount'],
          message: 'QUANTITATIVE_MONETARY need requires monetaryAmount'
        });
      }
      if (item.nonMonetaryQuantity !== null || item.categoricalRequest !== null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'QUANTITATIVE_MONETARY need must not include nonMonetaryQuantity or categoricalRequest'
        });
      }
    } else if (item.needCategory === 'QUANTITATIVE_NON_MONETARY') {
      if (!item.nonMonetaryQuantity) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['nonMonetaryQuantity'],
          message: 'QUANTITATIVE_NON_MONETARY need requires nonMonetaryQuantity'
        });
      }
      if (item.monetaryAmount !== null || item.categoricalRequest !== null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'QUANTITATIVE_NON_MONETARY need must not include monetaryAmount or categoricalRequest'
        });
      }
    } else if (item.needCategory === 'CATEGORICAL_ITEM') {
      if (!item.categoricalRequest) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['categoricalRequest'],
          message: 'CATEGORICAL_ITEM need requires categoricalRequest'
        });
      }
      if (item.monetaryAmount !== null || item.nonMonetaryQuantity !== null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'CATEGORICAL_ITEM need must not fabricate monetaryAmount or set nonMonetaryQuantity'
        });
      }
    }
  });

function validateUniqueComponentCodes(items, ctx) {
  const seen = new Set();
  for (const item of items) {
    if (seen.has(item.componentCode)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['needItems'],
        message: `Duplicate componentCode in CitizenNeedProfile: ${item.componentCode}`
      });
    }
    seen.add(item.componentCode);
  }
}

export const createCitizenNeedProfileSchema = z
  .object({
    assessmentPeriod: assessmentPeriodSchema,
    needItems: z.array(needItemInputSchema).min(1).max(MAX_NEED_ITEMS)
  })
  .strict()
  .superRefine((data, ctx) => validateUniqueComponentCodes(data.needItems, ctx));

export const updateDraftNeedProfileSchema = z
  .object({
    assessmentPeriod: assessmentPeriodSchema.optional(),
    needItems: z.array(needItemInputSchema).min(1).max(MAX_NEED_ITEMS).optional()
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one updatable field (assessmentPeriod or needItems) must be provided'
  })
  .superRefine((data, ctx) => {
    if (data.needItems) {
      validateUniqueComponentCodes(data.needItems, ctx);
    }
  });

export const supersedeNeedProfileSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(2)
      .max(200)
      .superRefine((val, ctx) => {
        const pii = validateSafeFreeText(val, 'reason');
        if (!pii.valid) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: pii.reason });
        }
      }),
    assessmentPeriod: assessmentPeriodSchema.optional(),
    needItems: z.array(needItemInputSchema).min(1).max(MAX_NEED_ITEMS)
  })
  .strict()
  .superRefine((data, ctx) => validateUniqueComponentCodes(data.needItems, ctx));

export const listNeedProfilesQuerySchema = z
  .object({
    periodType: z.enum(NEED_ASSESSMENT_PERIOD_TYPES).optional(),
    periodCode: z.string().trim().min(1).max(60).optional(),
    lifecycleStatus: z.enum(NEED_PROFILE_LIFECYCLE_STATUSES).optional(),
    isCurrentForPeriod: z
      .enum(['true', 'false'])
      .transform((val) => val === 'true')
      .optional()
  })
  .strict();

export const reconcilePeriodSchema = z
  .object({
    periodType: z.enum(NEED_ASSESSMENT_PERIOD_TYPES),
    periodCode: z.string().trim().min(2).max(60)
  })
  .strict()
  .superRefine((ap, ctx) => {
    const check = validateAssessmentPeriod({
      periodType: ap.periodType,
      periodCode: ap.periodCode,
      startDate: null,
      endDate: null
    });
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: check.path || [],
        message: check.reason
      });
    }
  });
