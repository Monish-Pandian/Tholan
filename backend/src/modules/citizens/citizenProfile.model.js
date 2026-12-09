import mongoose from 'mongoose';
import {
  FACT_VALUE_TYPES,
  validateFactAgainstVocabulary
} from './attributeVocabulary.js';
import {
  DOCUMENT_POSSESSION_STATUSES,
  FACT_PERIOD_TYPES,
  MAX_ASSERTION_HISTORY,
  MAX_ELIGIBILITY_FACTS,
  PREFERRED_LANGUAGES,
  PROVENANCE_TYPES,
  SESSION_MODES,
  VERIFICATION_STATUSES,
  validateFactValidityPeriod,
  validateProvenanceAndVerification,
  validateSafeFreeText
} from './citizen.schema.js';

const { Schema } = mongoose;

const locationFieldSubSchema = new Schema(
  {
    value: { type: String, default: null, trim: true },
    provenance: { type: String, required: true, enum: PROVENANCE_TYPES },
    verificationStatus: { type: String, required: true, enum: VERIFICATION_STATUSES },
    confidence: { type: Number, default: null },
    sourceRef: { type: String, default: null, trim: true },
    updatedAt: { type: Date, required: true, default: () => new Date() }
  },
  { _id: false }
);

const assertionHistoryEntrySubSchema = new Schema(
  {
    value: { type: Schema.Types.Mixed, default: null },
    valueType: { type: String, required: true, enum: FACT_VALUE_TYPES },
    provenance: { type: String, required: true, enum: PROVENANCE_TYPES },
    verificationStatus: { type: String, required: true, enum: VERIFICATION_STATUSES },
    confidence: { type: Number, default: null },
    sourceRef: { type: String, default: null, trim: true },
    recordedAt: { type: Date, required: true, default: () => new Date() },
    note: { type: String, default: null, trim: true }
  },
  { _id: false }
);

const validityPeriodSubSchema = new Schema(
  {
    periodType: { type: String, required: true, enum: FACT_PERIOD_TYPES, default: 'OPEN_ENDED' },
    periodCode: { type: String, required: true, trim: true, default: 'CURRENT' },
    effectiveFrom: { type: Date, default: null },
    effectiveTo: { type: Date, default: null }
  },
  { _id: false }
);

const eligibilityFactSubSchema = new Schema(
  {
    attributeKey: { type: String, required: true, trim: true },
    domain: { type: String, required: true, trim: true },
    valueType: { type: String, required: true, enum: FACT_VALUE_TYPES },
    value: { type: Schema.Types.Mixed, default: null },
    unit: { type: String, default: null, trim: true },
    provenance: { type: String, required: true, enum: PROVENANCE_TYPES },
    verificationStatus: { type: String, required: true, enum: VERIFICATION_STATUSES },
    confidence: { type: Number, default: null },
    validityPeriod: { type: validityPeriodSubSchema, required: true, default: () => ({}) },
    sourceRef: { type: String, default: null, trim: true },
    vocabularyVersion: { type: String, required: true, trim: true, default: '1.0.0' },
    hasConflict: { type: Boolean, required: true, default: false },
    discrepancyNote: { type: String, default: null, trim: true },
    assertionHistory: {
      type: [assertionHistoryEntrySubSchema],
      default: [],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length <= MAX_ASSERTION_HISTORY,
        message: `assertionHistory cannot exceed ${MAX_ASSERTION_HISTORY} entries`
      }
    },
    updatedAt: { type: Date, required: true, default: () => new Date() }
  },
  { _id: false }
);

const documentPossessionSubSchema = new Schema(
  {
    docCode: { type: String, required: true, trim: true },
    status: { type: String, required: true, enum: DOCUMENT_POSSESSION_STATUSES },
    provenance: { type: String, required: true, enum: PROVENANCE_TYPES },
    updatedAt: { type: Date, required: true, default: () => new Date() }
  },
  { _id: false }
);

const citizenProfileSchema = new Schema(
  {
    subjectKey: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    preferredLanguage: {
      type: String,
      required: true,
      enum: PREFERRED_LANGUAGES,
      default: 'en'
    },
    sessionMode: {
      type: String,
      required: true,
      enum: SESSION_MODES,
      default: 'ANONYMOUS_EPHEMERAL'
    },
    location: {
      type: new Schema(
        {
          state: { type: locationFieldSubSchema, default: null },
          district: { type: locationFieldSubSchema, default: null }
        },
        { _id: false }
      ),
      default: null
    },
    eligibilityFacts: {
      type: [eligibilityFactSubSchema],
      default: [],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length <= MAX_ELIGIBILITY_FACTS,
        message: `eligibilityFacts cannot exceed ${MAX_ELIGIBILITY_FACTS} entries`
      }
    },
    documentPossession: {
      type: [documentPossessionSubSchema],
      default: []
    },
    expiresAt: {
      type: Date,
      default: null
    },
    deletedAt: {
      type: Date,
      default: null
    },
    schemaVersion: {
      type: Number,
      required: true,
      default: 1,
      validate: {
        validator: (val) => Number.isInteger(val) && val >= 1,
        message: 'schemaVersion must be a positive integer'
      }
    }
  },
  {
    collection: 'citizen_profiles',
    timestamps: true,
    strict: 'throw'
  }
);

citizenProfileSchema.index(
  { expiresAt: 1 },
  {
    expireAfterSeconds: 0,
    partialFilterExpression: {
      sessionMode: 'ANONYMOUS_EPHEMERAL',
      expiresAt: { $type: 'date' }
    }
  }
);
citizenProfileSchema.index({ deletedAt: 1, updatedAt: -1 });
citizenProfileSchema.index({
  'eligibilityFacts.attributeKey': 1,
  'eligibilityFacts.domain': 1
});

citizenProfileSchema.pre('validate', function validateCitizenProfile(next) {
  if (this.sessionMode === 'ANONYMOUS_EPHEMERAL' && !this.expiresAt) {
    return next(new Error('ANONYMOUS_EPHEMERAL profile requires expiresAt'));
  }

  if (this.location) {
    for (const locKey of ['state', 'district']) {
      const loc = this.location[locKey];
      if (loc) {
        const pv = validateProvenanceAndVerification(loc);
        if (!pv.valid) {
          return next(new Error(`location.${locKey}: ${pv.reason}`));
        }
        if (loc.provenance === 'UNKNOWN' && loc.value !== null) {
          return next(new Error(`location.${locKey}: UNKNOWN provenance requires value null`));
        }
        if (loc.provenance !== 'UNKNOWN') {
          if (!loc.value) {
            return next(new Error(`location.${locKey}: non-UNKNOWN provenance requires a value`));
          }
          const locTextCheck = validateSafeFreeText(loc.value, `location.${locKey}`);
          if (!locTextCheck.valid) {
            return next(new Error(locTextCheck.reason));
          }
        }
      }
    }
  }

  const seenFacts = new Set();
  for (const fact of this.eligibilityFacts || []) {
    const pv = validateProvenanceAndVerification(fact);
    if (!pv.valid) {
      return next(new Error(`eligibilityFacts[${fact.attributeKey}]: ${pv.reason}`));
    }
    const vocab = validateFactAgainstVocabulary(fact);
    if (!vocab.valid) {
      return next(new Error(vocab.reason));
    }
    if (typeof fact.value === 'string') {
      const piiCheck = validateSafeFreeText(fact.value, `eligibilityFacts[${fact.attributeKey}].value`);
      if (!piiCheck.valid) {
        return next(new Error(piiCheck.reason));
      }
    } else if (Array.isArray(fact.value)) {
      for (const entry of fact.value) {
        const piiCheck = validateSafeFreeText(entry, `eligibilityFacts[${fact.attributeKey}].value[]`);
        if (!piiCheck.valid) {
          return next(new Error(piiCheck.reason));
        }
      }
    }
    const vp = fact.validityPeriod || {};
    const vpCheck = validateFactValidityPeriod({
      periodType: vp.periodType || 'OPEN_ENDED',
      periodCode: vp.periodCode || 'CURRENT',
      effectiveFrom: vp.effectiveFrom ?? null,
      effectiveTo: vp.effectiveTo ?? null
    });
    if (!vpCheck.valid) {
      return next(new Error(`eligibilityFacts[${fact.attributeKey}]: ${vpCheck.reason}`));
    }
    const dedupeKey = `${fact.attributeKey}::${vp.periodType || 'OPEN_ENDED'}::${vp.periodCode || 'CURRENT'}`;
    if (seenFacts.has(dedupeKey)) {
      return next(
        new Error(
          `Duplicate eligibilityFact for (${fact.attributeKey}, ${vp.periodType || 'OPEN_ENDED'}:${vp.periodCode || 'CURRENT'})`
        )
      );
    }
    seenFacts.add(dedupeKey);
  }

  return next();
});

/**
 * Registers the CitizenProfile Mongoose model on the operational connection.
 * @param {import('mongoose').Connection} operationalConnection
 */
export function createCitizenProfileModel(operationalConnection) {
  return (
    operationalConnection.models.CitizenProfile ||
    operationalConnection.model('CitizenProfile', citizenProfileSchema)
  );
}
