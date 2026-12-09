/**
 * Controlled, versioned canonical attribute dictionary for THOLAN citizen eligibility facts.
 * Ensures compatibility between CitizenProfile.eligibilityFacts[] and Stage 1 SchemeVersion.requiredAttributeKeys.
 */

export const ATTRIBUTE_VOCABULARY_VERSION = '1.0.0';
export const ATTRIBUTE_VOCABULARY_COMPATIBILITY = Object.freeze({
  schemeVersionSchema: '>=1',
  citizenProfileSchema: '>=1'
});

/**
 * Core documented domains (non-exhaustive: new domains may be registered in future vocabulary versions).
 */
export const CORE_CITIZEN_DOMAINS = Object.freeze([
  'DEMOGRAPHIC_GENERAL',
  'EDUCATION',
  'AGRICULTURE',
  'EMPLOYMENT',
  'INCOME_ECONOMIC',
  'HOUSING',
  'HEALTHCARE',
  'DISABILITY',
  'SOCIAL_WELFARE',
  'ENTREPRENEURSHIP_MSME'
]);

export const FACT_VALUE_TYPES = Object.freeze([
  'INTEGER_PAISE',
  'INTEGER_SCALAR',
  'BOOLEAN',
  'STRING_CODE',
  'STRING_ARRAY'
]);

/**
 * Canonical attribute definitions keyed by attributeKey.
 * Compatible with Stage 1 SchemeVersion.requiredAttributeKeys (e.g. annualFamilyIncomePaise, collegeType).
 */
export const CANONICAL_ATTRIBUTE_DICTIONARY = Object.freeze({
  // DEMOGRAPHIC_GENERAL
  ageYears: Object.freeze({
    key: 'ageYears',
    domain: 'DEMOGRAPHIC_GENERAL',
    valueType: 'INTEGER_SCALAR',
    unit: 'YEARS',
    min: 0,
    max: 120,
    sinceVersion: '1.0.0'
  }),
  birthYear: Object.freeze({
    key: 'birthYear',
    domain: 'DEMOGRAPHIC_GENERAL',
    valueType: 'INTEGER_SCALAR',
    unit: 'YEAR',
    min: 1900,
    max: 2100,
    sinceVersion: '1.0.0'
  }),
  gender: Object.freeze({
    key: 'gender',
    domain: 'DEMOGRAPHIC_GENERAL',
    valueType: 'STRING_CODE',
    unit: null,
    allowedValues: Object.freeze(['FEMALE', 'MALE', 'TRANSGENDER', 'OTHER']),
    sinceVersion: '1.0.0'
  }),
  householdSize: Object.freeze({
    key: 'householdSize',
    domain: 'DEMOGRAPHIC_GENERAL',
    valueType: 'INTEGER_SCALAR',
    unit: 'PERSONS',
    min: 1,
    max: 50,
    sinceVersion: '1.0.0'
  }),
  residenceType: Object.freeze({
    key: 'residenceType',
    domain: 'DEMOGRAPHIC_GENERAL',
    valueType: 'STRING_CODE',
    unit: null,
    allowedValues: Object.freeze(['RURAL', 'URBAN', 'SEMI_URBAN']),
    sinceVersion: '1.0.0'
  }),

  // EDUCATION (Initial Pilot Domain)
  educationLevel: Object.freeze({
    key: 'educationLevel',
    domain: 'EDUCATION',
    valueType: 'STRING_CODE',
    unit: null,
    allowedValues: Object.freeze([
      'SCHOOL_PRIMARY',
      'SCHOOL_SECONDARY',
      'HIGHER_SECONDARY',
      'DIPLOMA',
      'UNDERGRADUATE',
      'POSTGRADUATE',
      'DOCTORAL',
      'VOCATIONAL',
      'OTHER'
    ]),
    sinceVersion: '1.0.0'
  }),
  collegeType: Object.freeze({
    key: 'collegeType',
    domain: 'EDUCATION',
    valueType: 'STRING_CODE',
    unit: null,
    allowedValues: Object.freeze([
      'government',
      'government_aided',
      'private',
      'open_university'
    ]),
    sinceVersion: '1.0.0'
  }),
  courseStream: Object.freeze({
    key: 'courseStream',
    domain: 'EDUCATION',
    valueType: 'STRING_CODE',
    unit: null,
    allowedValues: Object.freeze([
      'ARTS_SCIENCE',
      'ENGINEERING_TECH',
      'MEDICAL_HEALTH',
      'LAW',
      'AGRICULTURE',
      'POLYTECHNIC_ITI',
      'COMPETITIVE_EXAM',
      'OTHER'
    ]),
    sinceVersion: '1.0.0'
  }),
  isHosteller: Object.freeze({
    key: 'isHosteller',
    domain: 'EDUCATION',
    valueType: 'BOOLEAN',
    unit: null,
    sinceVersion: '1.0.0'
  }),
  studiedInGovtSchool6To12: Object.freeze({
    key: 'studiedInGovtSchool6To12',
    domain: 'EDUCATION',
    valueType: 'BOOLEAN',
    unit: null,
    sinceVersion: '1.0.0'
  }),
  isFirstGenerationGraduate: Object.freeze({
    key: 'isFirstGenerationGraduate',
    domain: 'EDUCATION',
    valueType: 'BOOLEAN',
    unit: null,
    sinceVersion: '1.0.0'
  }),

  // INCOME_ECONOMIC
  annualFamilyIncomePaise: Object.freeze({
    key: 'annualFamilyIncomePaise',
    domain: 'INCOME_ECONOMIC',
    valueType: 'INTEGER_PAISE',
    unit: 'PAISE_PER_YEAR',
    min: 0,
    sinceVersion: '1.0.0'
  }),
  monthlyHouseholdIncomePaise: Object.freeze({
    key: 'monthlyHouseholdIncomePaise',
    domain: 'INCOME_ECONOMIC',
    valueType: 'INTEGER_PAISE',
    unit: 'PAISE_PER_MONTH',
    min: 0,
    sinceVersion: '1.0.0'
  }),
  bplCardHolder: Object.freeze({
    key: 'bplCardHolder',
    domain: 'INCOME_ECONOMIC',
    valueType: 'BOOLEAN',
    unit: null,
    sinceVersion: '1.0.0'
  }),
  isIncomeTaxPayer: Object.freeze({
    key: 'isIncomeTaxPayer',
    domain: 'INCOME_ECONOMIC',
    valueType: 'BOOLEAN',
    unit: null,
    sinceVersion: '1.0.0'
  }),

  // AGRICULTURE
  landHoldingCents: Object.freeze({
    key: 'landHoldingCents',
    domain: 'AGRICULTURE',
    valueType: 'INTEGER_SCALAR',
    unit: 'LAND_CENTS',
    min: 0,
    sinceVersion: '1.0.0'
  }),
  farmerCategory: Object.freeze({
    key: 'farmerCategory',
    domain: 'AGRICULTURE',
    valueType: 'STRING_CODE',
    unit: null,
    allowedValues: Object.freeze(['LANDLESS_TENANT', 'MARGINAL', 'SMALL', 'MEDIUM', 'LARGE']),
    sinceVersion: '1.0.0'
  }),
  irrigationSource: Object.freeze({
    key: 'irrigationSource',
    domain: 'AGRICULTURE',
    valueType: 'STRING_CODE',
    unit: null,
    allowedValues: Object.freeze(['RAINFED', 'CANAL', 'BOREWELL', 'DRIP', 'OTHER']),
    sinceVersion: '1.0.0'
  }),

  // EMPLOYMENT
  employmentStatus: Object.freeze({
    key: 'employmentStatus',
    domain: 'EMPLOYMENT',
    valueType: 'STRING_CODE',
    unit: null,
    allowedValues: Object.freeze([
      'EMPLOYED_FORMAL',
      'EMPLOYED_INFORMAL',
      'SELF_EMPLOYED',
      'UNEMPLOYED',
      'STUDENT',
      'RETIRED',
      'HOMEMAKER'
    ]),
    sinceVersion: '1.0.0'
  }),
  unorganisedWorkerRegistered: Object.freeze({
    key: 'unorganisedWorkerRegistered',
    domain: 'EMPLOYMENT',
    valueType: 'BOOLEAN',
    unit: null,
    sinceVersion: '1.0.0'
  }),

  // HOUSING
  housingTenureStatus: Object.freeze({
    key: 'housingTenureStatus',
    domain: 'HOUSING',
    valueType: 'STRING_CODE',
    unit: null,
    allowedValues: Object.freeze([
      'OWNED_PUCCA',
      'OWNED_KUTCHA',
      'RENTED',
      'HOMELESS',
      'HOSTEL_OR_INSTITUTIONAL'
    ]),
    sinceVersion: '1.0.0'
  }),
  shelterAreaSqFt: Object.freeze({
    key: 'shelterAreaSqFt',
    domain: 'HOUSING',
    valueType: 'INTEGER_SCALAR',
    unit: 'SQ_FEET',
    min: 0,
    sinceVersion: '1.0.0'
  }),

  // HEALTHCARE
  publicHealthInsuranceEnrolled: Object.freeze({
    key: 'publicHealthInsuranceEnrolled',
    domain: 'HEALTHCARE',
    valueType: 'BOOLEAN',
    unit: null,
    sinceVersion: '1.0.0'
  }),
  chronicCareNeeded: Object.freeze({
    key: 'chronicCareNeeded',
    domain: 'HEALTHCARE',
    valueType: 'BOOLEAN',
    unit: null,
    sinceVersion: '1.0.0'
  }),

  // DISABILITY
  hasBenchmarkDisability: Object.freeze({
    key: 'hasBenchmarkDisability',
    domain: 'DISABILITY',
    valueType: 'BOOLEAN',
    unit: null,
    sinceVersion: '1.0.0'
  }),
  disabilityPercentage: Object.freeze({
    key: 'disabilityPercentage',
    domain: 'DISABILITY',
    valueType: 'INTEGER_SCALAR',
    unit: 'PERCENT',
    min: 0,
    max: 100,
    sinceVersion: '1.0.0'
  }),

  // SOCIAL_WELFARE
  socialCategory: Object.freeze({
    key: 'socialCategory',
    domain: 'SOCIAL_WELFARE',
    valueType: 'STRING_CODE',
    unit: null,
    allowedValues: Object.freeze(['OC', 'BC', 'BCM', 'MBC_DNC', 'SC', 'SCA', 'ST']),
    sinceVersion: '1.0.0'
  }),
  isSeniorCitizen: Object.freeze({
    key: 'isSeniorCitizen',
    domain: 'SOCIAL_WELFARE',
    valueType: 'BOOLEAN',
    unit: null,
    sinceVersion: '1.0.0'
  }),
  isSingleParentHousehold: Object.freeze({
    key: 'isSingleParentHousehold',
    domain: 'SOCIAL_WELFARE',
    valueType: 'BOOLEAN',
    unit: null,
    sinceVersion: '1.0.0'
  }),

  // ENTREPRENEURSHIP_MSME
  enterpriseStage: Object.freeze({
    key: 'enterpriseStage',
    domain: 'ENTREPRENEURSHIP_MSME',
    valueType: 'STRING_CODE',
    unit: null,
    allowedValues: Object.freeze(['IDEA', 'MICRO_UNREGISTERED', 'MSME_REGISTERED', 'GROWTH']),
    sinceVersion: '1.0.0'
  }),
  annualTurnoverPaise: Object.freeze({
    key: 'annualTurnoverPaise',
    domain: 'ENTREPRENEURSHIP_MSME',
    valueType: 'INTEGER_PAISE',
    unit: 'PAISE_PER_YEAR',
    min: 0,
    sinceVersion: '1.0.0'
  }),
  isWomenLedEnterprise: Object.freeze({
    key: 'isWomenLedEnterprise',
    domain: 'ENTREPRENEURSHIP_MSME',
    valueType: 'BOOLEAN',
    unit: null,
    sinceVersion: '1.0.0'
  }),

  // Extensible STRING_ARRAY example for multi-value eligibility criteria
  supportNeedsTags: Object.freeze({
    key: 'supportNeedsTags',
    domain: 'SOCIAL_WELFARE',
    valueType: 'STRING_ARRAY',
    unit: null,
    maxItems: 20,
    sinceVersion: '1.0.0'
  })
});

export const FORBIDDEN_PII_KEY_PATTERN =
  /(aadhaar|aadhar|pan_?card|pan_?no|panNumber|passport|voter_?id|ration_?card|phone|mobile|email|bank|ifsc|account_?no|accountNumber|street|door_?no|gps|latitude|longitude|fullName|fatherName|motherName|spouseName|dateOfBirth|dob)/i;

/**
 * Validates an eligibility fact payload against the canonical attribute dictionary.
 * @param {{
 *   attributeKey: string,
 *   domain: string,
 *   valueType: string,
 *   value: unknown,
 *   unit: string | null,
 *   provenance: string
 * }} fact
 * @returns {{ valid: boolean, reason?: string, definition?: Record<string, unknown> }}
 */
export function validateFactAgainstVocabulary(fact) {
  if (FORBIDDEN_PII_KEY_PATTERN.test(fact.attributeKey)) {
    return {
      valid: false,
      reason: `Attribute key '${fact.attributeKey}' is forbidden because it represents restricted PII`
    };
  }

  const def = CANONICAL_ATTRIBUTE_DICTIONARY[fact.attributeKey];
  if (!def) {
    return {
      valid: false,
      reason: `Attribute key '${fact.attributeKey}' is not registered in canonical vocabulary v${ATTRIBUTE_VOCABULARY_VERSION}`
    };
  }

  if (fact.domain !== def.domain) {
    return {
      valid: false,
      reason: `Attribute '${fact.attributeKey}' requires domain '${def.domain}', received '${fact.domain}'`
    };
  }

  if (fact.valueType !== def.valueType) {
    return {
      valid: false,
      reason: `Attribute '${fact.attributeKey}' requires valueType '${def.valueType}', received '${fact.valueType}'`
    };
  }

  if ((fact.unit ?? null) !== def.unit) {
    return {
      valid: false,
      reason: `Attribute '${fact.attributeKey}' requires unit '${def.unit}', received '${fact.unit}'`
    };
  }

  if (fact.provenance === 'UNKNOWN') {
    if (fact.value !== null) {
      return {
        valid: false,
        reason: `Attribute '${fact.attributeKey}' with provenance UNKNOWN must have value null`
      };
    }
    return { valid: true, definition: def };
  }

  if (fact.value === null || fact.value === undefined) {
    return {
      valid: false,
      reason: `Attribute '${fact.attributeKey}' with provenance '${fact.provenance}' requires a non-null value`
    };
  }

  if (def.valueType === 'INTEGER_PAISE' || def.valueType === 'INTEGER_SCALAR') {
    if (typeof fact.value !== 'number' || !Number.isSafeInteger(fact.value)) {
      return {
        valid: false,
        reason: `Attribute '${fact.attributeKey}' requires a safe integer value`
      };
    }
    if (typeof def.min === 'number' && fact.value < def.min) {
      return {
        valid: false,
        reason: `Attribute '${fact.attributeKey}' must be >= ${def.min}`
      };
    }
    if (typeof def.max === 'number' && fact.value > def.max) {
      return {
        valid: false,
        reason: `Attribute '${fact.attributeKey}' must be <= ${def.max}`
      };
    }
  } else if (def.valueType === 'BOOLEAN') {
    if (typeof fact.value !== 'boolean') {
      return {
        valid: false,
        reason: `Attribute '${fact.attributeKey}' requires a boolean value`
      };
    }
  } else if (def.valueType === 'STRING_CODE') {
    if (typeof fact.value !== 'string' || fact.value.trim().length === 0) {
      return {
        valid: false,
        reason: `Attribute '${fact.attributeKey}' requires a non-empty string code`
      };
    }
    if (def.allowedValues && !def.allowedValues.includes(fact.value)) {
      return {
        valid: false,
        reason: `Attribute '${fact.attributeKey}' value '${fact.value}' is not in allowed values [${def.allowedValues.join(', ')}]`
      };
    }
  } else if (def.valueType === 'STRING_ARRAY') {
    if (
      !Array.isArray(fact.value) ||
      fact.value.length === 0 ||
      fact.value.some((v) => typeof v !== 'string' || v.trim().length === 0)
    ) {
      return {
        valid: false,
        reason: `Attribute '${fact.attributeKey}' requires a non-empty array of non-empty strings`
      };
    }
    if (typeof def.maxItems === 'number' && fact.value.length > def.maxItems) {
      return {
        valid: false,
        reason: `Attribute '${fact.attributeKey}' exceeds maxItems (${def.maxItems})`
      };
    }
  }

  return { valid: true, definition: def };
}
