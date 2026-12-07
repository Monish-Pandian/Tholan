import { z } from 'zod';
import { BENEFIT_TYPES, NEED_COMPONENT_CODES } from '../needComponents/needComponent.schema.js';

export const JURISDICTIONS = Object.freeze([
  'STATE_TAMIL_NADU',
  'CENTRAL_INDIA',
  'JOINT'
]);

export const SCHEME_CATEGORIES = Object.freeze([
  'STUDENT_WELFARE',
  'SCHOLARSHIP',
  'FEE_CONCESSION',
  'HOSTEL_SUPPORT',
  'ACADEMIC_EQUIPMENT',
  'EXAM_COACHING'
]);

export const LIFECYCLE_STATUSES = Object.freeze([
  'DRAFT',
  'UNDER_REVIEW',
  'PUBLISHED'
]);

export const SOURCE_TYPES = Object.freeze([
  'GOVERNMENT_ORDER',
  'OFFICIAL_PORTAL',
  'DEPARTMENT_CIRCULAR',
  'GAZETTE_NOTIFICATION'
]);

export const VERIFICATION_STATUSES = Object.freeze([
  'PENDING',
  'VERIFIED',
  'REJECTED'
]);

export const DEFAULT_MAX_ELIGIBILITY_AST_DEPTH = 10;
export const ACADEMIC_YEAR_REGEX = /^\d{4}-\d{4}$/;
export const SHA256_HEX_REGEX = /^[a-fA-F0-9]{64}$/;

/**
 * Validates YYYY-YYYY academic year format and consecutive year span.
 * @param {unknown} val
 * @returns {boolean}
 */
export function isValidAcademicYear(val) {
  if (typeof val !== 'string' || !ACADEMIC_YEAR_REGEX.test(val)) {
    return false;
  }
  const [startStr, endStr] = val.split('-');
  return Number(endStr) === Number(startStr) + 1;
}

/**
 * Validates https:// URL strings.
 * @param {unknown} val
 * @returns {boolean}
 */
export function isValidHttpsUrl(val) {
  if (typeof val !== 'string' || !val.startsWith('https://')) {
    return false;
  }
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Computes maximum nesting depth of an eligibility AST.
 * @param {unknown} node
 * @returns {number}
 */
export function getEligibilityAstDepth(node) {
  if (!node || typeof node !== 'object') {
    return 0;
  }
  if (node.op === 'AND' || node.op === 'OR') {
    if (!Array.isArray(node.args) || node.args.length === 0) {
      return 1;
    }
    return 1 + Math.max(...node.args.map(getEligibilityAstDepth));
  }
  if (node.op === 'NOT') {
    return 1 + getEligibilityAstDepth(node.arg);
  }
  return 1;
}

/**
 * Extracts all attribute keys referenced in an eligibility AST.
 * @param {unknown} node
 * @param {Set<string>} [acc]
 * @returns {Set<string>}
 */
export function extractAstAttributeKeys(node, acc = new Set()) {
  if (!node || typeof node !== 'object') {
    return acc;
  }
  if (typeof node.attr === 'string') {
    acc.add(node.attr);
  }
  if (Array.isArray(node.args)) {
    for (const child of node.args) {
      extractAstAttributeKeys(child, acc);
    }
  }
  if (node.arg) {
    extractAstAttributeKeys(node.arg, acc);
  }
  return acc;
}

/**
 * Validates that requiredAttributeKeys matches the exact set of attributes referenced in eligibilityConditions.
 * @param {unknown} ast
 * @param {string[]} requiredAttributeKeys
 * @returns {{ valid: boolean, missingInDeclared: string[], extraInDeclared: string[] }}
 */
export function checkAttributeKeyConsistency(ast, requiredAttributeKeys) {
  const astKeys = extractAstAttributeKeys(ast);
  const declared = new Set(requiredAttributeKeys || []);
  const missingInDeclared = [...astKeys].filter((k) => !declared.has(k));
  const extraInDeclared = [...declared].filter((k) => !astKeys.has(k));
  return {
    valid: missingInDeclared.length === 0 && extraInDeclared.length === 0,
    missingInDeclared,
    extraInDeclared
  };
}

const objectIdStringSchema = z
  .string()
  .trim()
  .regex(/^[a-fA-F0-9]{24}$/, 'Must be a valid 24-character ObjectId');

const academicYearSchema = z
  .string()
  .trim()
  .regex(ACADEMIC_YEAR_REGEX, 'academicYear must follow YYYY-YYYY format')
  .refine((val) => isValidAcademicYear(val), 'academicYear end year must equal start year + 1');

const bilingualNameSchema = z
  .object({
    en: z.string().trim().min(1).max(300),
    ta: z.string().trim().min(1).max(300)
  })
  .strict();

const attrKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[a-zA-Z][a-zA-Z0-9_]*$/, 'Attribute key must be alphanumeric/underscore starting with a letter');

const primitiveValueSchema = z.union([z.string().min(1).max(200), z.number().finite(), z.boolean()]);

/**
 * Recursive Zod schema for declarative 3-valued eligibility AST nodes.
 * @type {import('zod').ZodTypeAny}
 */
const baseEligibilityAstSchema = z.lazy(() =>
  z.union([
    z
      .object({
        op: z.enum(['AND', 'OR']),
        args: z.array(baseEligibilityAstSchema).min(1)
      })
      .strict(),
    z
      .object({
        op: z.literal('NOT'),
        arg: baseEligibilityAstSchema
      })
      .strict(),
    z
      .object({
        op: z.literal('EXISTS'),
        attr: attrKeySchema
      })
      .strict(),
    z
      .object({
        op: z.enum(['EQ', 'NEQ']),
        attr: attrKeySchema,
        value: primitiveValueSchema
      })
      .strict(),
    z
      .object({
        op: z.enum(['GT', 'GTE', 'LT', 'LTE']),
        attr: attrKeySchema,
        value: z.number().int()
      })
      .strict(),
    z
      .object({
        op: z.literal('IN'),
        attr: attrKeySchema,
        value: z.array(z.union([z.string().min(1).max(200), z.number().int()])).min(1)
      })
      .strict(),
    z
      .object({
        op: z.literal('BETWEEN'),
        attr: attrKeySchema,
        min: z.number().int(),
        max: z.number().int()
      })
      .strict()
      .refine((node) => node.min <= node.max, {
        message: 'BETWEEN min must be <= max'
      })
  ])
);

/**
 * Creates an eligibility AST schema bounded by a configurable maximum nesting depth.
 * @param {number} [maxDepth=DEFAULT_MAX_ELIGIBILITY_AST_DEPTH]
 */
export function createEligibilityAstSchema(maxDepth = DEFAULT_MAX_ELIGIBILITY_AST_DEPTH) {
  return baseEligibilityAstSchema.refine(
    (node) => getEligibilityAstDepth(node) <= maxDepth,
    {
      message: `Eligibility AST nesting depth cannot exceed ${maxDepth}`
    }
  );
}

export const eligibilityAstSchema = createEligibilityAstSchema();

export const benefitEntrySchema = z
  .object({
    componentCode: z.enum(NEED_COMPONENT_CODES),
    benefitKind: z.enum(BENEFIT_TYPES),
    // Explicit domain rule: quantitative monetary benefits require positive integer paise (>= 1).
    // Zero-paise monetary benefits are disallowed; non-monetary support uses CATEGORICAL_STATE.
    maxAnnualAmountPaise: z.number().int().min(1).nullable(),
    categoricalOutcome: z.enum(['COVERED', 'PARTIALLY_COVERED']).nullable(),
    purposeRestriction: z.string().trim().min(1).max(300)
  })
  .strict()
  .superRefine((benefit, ctx) => {
    if (benefit.benefitKind === 'QUANTITATIVE_PAISE') {
      if (benefit.maxAnnualAmountPaise === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['maxAnnualAmountPaise'],
          message: 'QUANTITATIVE_PAISE benefit requires positive integer maxAnnualAmountPaise >= 1'
        });
      }
      if (benefit.categoricalOutcome !== null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['categoricalOutcome'],
          message: 'QUANTITATIVE_PAISE benefit must set categoricalOutcome to null'
        });
      }
    } else if (benefit.benefitKind === 'CATEGORICAL_STATE') {
      if (benefit.categoricalOutcome === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['categoricalOutcome'],
          message: 'CATEGORICAL_STATE benefit requires categoricalOutcome (COVERED or PARTIALLY_COVERED)'
        });
      }
      if (benefit.maxAnnualAmountPaise !== null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['maxAnnualAmountPaise'],
          message: 'CATEGORICAL_STATE benefit must set maxAnnualAmountPaise to null'
        });
      }
    }
  });

export const requiredDocumentSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[a-z0-9_]+$/),
    labelEn: z.string().trim().min(1).max(200),
    labelTa: z.string().trim().min(1).max(200),
    mandatory: z.boolean().default(true)
  })
  .strict();

export const createSchemeSchema = z
  .object({
    schemeCode: z
      .string()
      .trim()
      .min(2)
      .max(80)
      .regex(/^[A-Z0-9_]+$/, 'schemeCode must be uppercase alphanumeric with underscores'),
    name: bilingualNameSchema,
    jurisdiction: z.enum(JURISDICTIONS),
    department: z.string().trim().min(2).max(250),
    category: z.enum(SCHEME_CATEGORIES),
    isActive: z.boolean().default(true)
  })
  .strict();

export const listSchemesQuerySchema = z
  .object({
    jurisdiction: z.enum(JURISDICTIONS).optional(),
    category: z.enum(SCHEME_CATEGORIES).optional(),
    isActive: z
      .enum(['true', 'false'])
      .transform((val) => val === 'true')
      .optional()
  })
  .strict();

export const schemeIdParamSchema = z
  .object({
    schemeId: objectIdStringSchema
  })
  .strict();

export const versionIdParamSchema = z
  .object({
    versionId: objectIdStringSchema
  })
  .strict();

export const schemeAndVersionParamSchema = z
  .object({
    schemeId: objectIdStringSchema,
    versionId: objectIdStringSchema
  })
  .strict();

export const sourceIdParamSchema = z
  .object({
    sourceId: objectIdStringSchema
  })
  .strict();

export const createSchemeVersionSchema = z
  .object({
    version: z.number().int().min(1).optional(),
    academicYear: academicYearSchema,
    effectiveFrom: z.coerce.date(),
    effectiveTo: z.coerce.date().nullable().default(null),
    eligibilityConditions: eligibilityAstSchema,
    requiredAttributeKeys: z.array(attrKeySchema),
    benefits: z.array(benefitEntrySchema).min(1, 'At least one structured benefit is required'),
    requiredDocuments: z.array(requiredDocumentSchema).default([])
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.effectiveTo && data.effectiveTo <= data.effectiveFrom) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['effectiveTo'],
        message: 'effectiveTo must be strictly after effectiveFrom'
      });
    }
    const attrCheck = checkAttributeKeyConsistency(
      data.eligibilityConditions,
      data.requiredAttributeKeys
    );
    if (!attrCheck.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['requiredAttributeKeys'],
        message: `requiredAttributeKeys must match eligibilityConditions attributes (missing: [${attrCheck.missingInDeclared.join(', ')}], extra: [${attrCheck.extraInDeclared.join(', ')}])`
      });
    }
  });

export const updateDraftVersionSchema = z
  .object({
    academicYear: academicYearSchema.optional(),
    effectiveFrom: z.coerce.date().optional(),
    effectiveTo: z.coerce.date().nullable().optional(),
    eligibilityConditions: eligibilityAstSchema.optional(),
    requiredAttributeKeys: z.array(attrKeySchema).optional(),
    benefits: z.array(benefitEntrySchema).min(1).optional(),
    requiredDocuments: z.array(requiredDocumentSchema).optional()
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one draft field must be supplied for update'
  })
  .superRefine((data, ctx) => {
    if (data.effectiveFrom && data.effectiveTo && data.effectiveTo <= data.effectiveFrom) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['effectiveTo'],
        message: 'effectiveTo must be strictly after effectiveFrom'
      });
    }
    if (data.eligibilityConditions && data.requiredAttributeKeys) {
      const attrCheck = checkAttributeKeyConsistency(
        data.eligibilityConditions,
        data.requiredAttributeKeys
      );
      if (!attrCheck.valid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['requiredAttributeKeys'],
          message: `requiredAttributeKeys must match eligibilityConditions attributes (missing: [${attrCheck.missingInDeclared.join(', ')}], extra: [${attrCheck.extraInDeclared.join(', ')}])`
        });
      }
    }
  });

export const lifecycleActionSchema = z
  .object({
    notes: z.string().trim().max(1000).optional()
  })
  .strict();

export const reviewDecisionSchema = z
  .object({
    decision: z.enum(['PUBLISH', 'RETURN_TO_DRAFT']),
    reviewNotes: z.string().trim().min(1).max(1000).optional()
  })
  .strict();

export const attachSchemeSourceSchema = z
  .object({
    sourceType: z.enum(SOURCE_TYPES),
    title: z.string().trim().min(2).max(300),
    issuingAuthority: z.string().trim().min(2).max(250),
    documentUrl: z
      .string()
      .trim()
      .refine((url) => isValidHttpsUrl(url), 'documentUrl must be a valid https:// URL'),
    publicationDate: z.coerce.date().nullable().default(null),
    relevantSection: z.string().trim().min(1).max(300).nullable().default(null),
    documentHash: z
      .string()
      .trim()
      .regex(SHA256_HEX_REGEX, 'documentHash must be a 64-character SHA-256 hex digest')
      .nullable()
      .default(null)
  })
  .strict();

export const verifySchemeSourceSchema = z
  .object({
    verificationStatus: z.enum(['VERIFIED', 'REJECTED']),
    verificationNotes: z.string().trim().min(1).max(1000).optional()
  })
  .strict();

export const supersedeSchemeSourceSchema = z
  .object({
    reason: z.string().trim().min(2).max(500),
    replacement: attachSchemeSourceSchema
  })
  .strict();
