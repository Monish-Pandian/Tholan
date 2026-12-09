import crypto from 'node:crypto';
import mongoose from 'mongoose';
import {
  MAX_NEED_ITEMS,
  MAX_NON_MONETARY_SCALE,
  MONETARY_INPUT_UNITS,
  NEED_ASSESSMENT_PERIOD_TYPES,
  NEED_CATEGORIES,
  NEED_PERIODS,
  NEED_PROFILE_LIFECYCLE_STATUSES,
  NEED_URGENCY_LEVELS,
  NON_MONETARY_QUANTITATIVE_UNITS,
  PROVENANCE_TYPES,
  VERIFICATION_STATUSES,
  validateAssessmentPeriod,
  validateProvenanceAndVerification,
  validateSafeFreeText
} from './citizen.schema.js';
import {
  computeSafeCanonicalQuantity,
  validateNonMonetaryUnitSpec
} from './measurementUnits.js';
import { ConflictError } from '../../utils/errors.js';

const { Schema } = mongoose;

export const NEED_TRANSITION_KINDS = Object.freeze({
  DRAFT_TO_ACTIVE: 'DRAFT_TO_ACTIVE',
  ACTIVE_TO_SUPERSEDED: 'ACTIVE_TO_SUPERSEDED',
  SUPERSEDED_TO_ACTIVE_RECOVERY: 'SUPERSEDED_TO_ACTIVE_RECOVERY',
  PRIVACY_ERASURE_ANONYMIZE: 'PRIVACY_ERASURE_ANONYMIZE'
});

/**
 * Module-private Map storing single-use 256-bit CSPRNG capability nonces for controlled lifecycle
 * and privacy-erasure transitions. Unforgeable by callers/JSON payloads and immune to Mongoose
 * option deep-cloning, eliminating guessable boolean escape hatches like __allowLifecycleTransition.
 */
const VALID_TRANSITION_TICKETS = new Map();

/**
 * Issues a single-use internal capability token authorizing one narrow query transition.
 * @param {string} kind
 */
export function issueNeedProfileTransitionTicket(kind) {
  if (!Object.values(NEED_TRANSITION_KINDS).includes(kind)) {
    throw new Error(`Unsupported CitizenNeedProfile transition kind: ${kind}`);
  }
  const token = `${kind}:${crypto.randomBytes(32).toString('hex')}`;
  VALID_TRANSITION_TICKETS.set(token, kind);
  return token;
}

function consumeTransitionTicket(options) {
  const token = options?.__transitionTicket;
  if (typeof token !== 'string' || !VALID_TRANSITION_TICKETS.has(token)) {
    return null;
  }
  const registeredKind = VALID_TRANSITION_TICKETS.get(token);
  VALID_TRANSITION_TICKETS.delete(token);
  return registeredKind;
}

const DRAFT_TO_ACTIVE_ALLOWED_FIELDS = new Set([
  'lifecycleStatus',
  'isCurrentForPeriod',
  'lockedAt',
  'updatedAt',
  'createdAt'
]);

const SUPERSESSION_ALLOWED_FIELDS = new Set([
  'lifecycleStatus',
  'isCurrentForPeriod',
  'supersededAt',
  'supersessionReason',
  'updatedAt',
  'createdAt'
]);

const ERASURE_ALLOWED_FIELDS = new Set([
  'citizenProfileId',
  'previousVersionId',
  'lifecycleStatus',
  'isCurrentForPeriod',
  'supersededAt',
  'supersessionReason',
  'isAnonymized',
  'anonymizedAt',
  'retentionExpiresAt',
  'needItems',
  'updatedAt',
  'createdAt'
]);

const monetaryAmountSubSchema = new Schema(
  {
    amountPaise: {
      type: Number,
      required: true,
      validate: {
        validator: (val) => Number.isSafeInteger(val) && val >= 1,
        message: 'amountPaise must be a positive safe integer >= 1'
      }
    },
    inputUnit: {
      type: String,
      required: true,
      enum: MONETARY_INPUT_UNITS
    },
    period: {
      type: String,
      required: true,
      enum: ['YEARLY', 'MONTHLY', 'ONE_TIME']
    },
    normalisedAnnualPaise: {
      type: Number,
      default: null,
      validate: {
        validator: (val) => val === null || (Number.isSafeInteger(val) && val >= 1),
        message: 'normalisedAnnualPaise must be null or a positive safe integer >= 1'
      }
    }
  },
  { _id: false }
);

const nonMonetaryQuantitySubSchema = new Schema(
  {
    value: {
      type: Number,
      required: true,
      validate: {
        validator: (val) => Number.isSafeInteger(val) && val >= 1,
        message: 'nonMonetaryQuantity.value must be a positive safe integer >= 1'
      }
    },
    scale: {
      type: Number,
      required: true,
      default: 0,
      validate: {
        validator: (val) =>
          Number.isInteger(val) && val >= 0 && val <= MAX_NON_MONETARY_SCALE,
        message: `nonMonetaryQuantity.scale must be an integer between 0 and ${MAX_NON_MONETARY_SCALE}`
      }
    },
    unit: {
      type: String,
      required: true,
      enum: NON_MONETARY_QUANTITATIVE_UNITS
    },
    period: {
      type: String,
      required: true,
      enum: NEED_PERIODS
    },
    canonicalValue: {
      type: Number,
      required: true,
      validate: {
        validator: (val) => Number.isSafeInteger(val) && val >= 1,
        message: 'nonMonetaryQuantity.canonicalValue must be a positive safe integer >= 1'
      }
    }
  },
  { _id: false }
);

const categoricalRequestSubSchema = new Schema(
  {
    itemCategory: { type: String, required: true, trim: true, maxlength: 60 },
    itemLabel: { type: String, required: true, trim: true, maxlength: 120 },
    notes: { type: String, default: null, trim: true, maxlength: 200 }
  },
  { _id: false }
);

const needItemSubSchema = new Schema(
  {
    needComponentId: {
      type: Schema.Types.ObjectId,
      ref: 'NeedComponent',
      required: true
    },
    componentCode: {
      type: String,
      required: true,
      trim: true
    },
    domain: {
      type: String,
      required: true,
      trim: true
    },
    needCategory: {
      type: String,
      required: true,
      enum: NEED_CATEGORIES
    },
    monetaryAmount: {
      type: monetaryAmountSubSchema,
      default: null
    },
    nonMonetaryQuantity: {
      type: nonMonetaryQuantitySubSchema,
      default: null
    },
    categoricalRequest: {
      type: categoricalRequestSubSchema,
      default: null
    },
    urgency: {
      type: String,
      required: true,
      enum: NEED_URGENCY_LEVELS,
      default: 'UNSPECIFIED'
    },
    conditions: {
      type: [String],
      default: []
    },
    provenance: {
      type: String,
      required: true,
      enum: PROVENANCE_TYPES
    },
    verificationStatus: {
      type: String,
      required: true,
      enum: VERIFICATION_STATUSES
    },
    confidence: {
      type: Number,
      default: null
    },
    sourceRef: {
      type: String,
      default: null,
      trim: true,
      maxlength: 120
    }
  },
  { _id: false }
);

const assessmentPeriodSubSchema = new Schema(
  {
    periodType: {
      type: String,
      required: true,
      enum: NEED_ASSESSMENT_PERIOD_TYPES
    },
    periodCode: {
      type: String,
      required: true,
      trim: true
    },
    startDate: { type: Date, default: null },
    endDate: { type: Date, default: null }
  },
  { _id: false }
);

const citizenNeedProfileSchema = new Schema(
  {
    citizenProfileId: {
      type: Schema.Types.ObjectId,
      ref: 'CitizenProfile',
      default: null
    },
    assessmentPeriod: {
      type: assessmentPeriodSubSchema,
      required: true
    },
    version: {
      type: Number,
      required: true,
      validate: {
        validator: (val) => Number.isInteger(val) && val >= 1,
        message: 'version must be a positive integer'
      }
    },
    lifecycleStatus: {
      type: String,
      required: true,
      enum: NEED_PROFILE_LIFECYCLE_STATUSES,
      default: 'DRAFT'
    },
    isCurrentForPeriod: {
      type: Boolean,
      required: true,
      default: false
    },
    previousVersionId: {
      type: Schema.Types.ObjectId,
      ref: 'CitizenNeedProfile',
      default: null
    },
    supersessionReason: {
      type: String,
      default: null,
      trim: true,
      maxlength: 200
    },
    needItems: {
      type: [needItemSubSchema],
      required: true,
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length >= 1 && arr.length <= MAX_NEED_ITEMS,
        message: `needItems must contain between 1 and ${MAX_NEED_ITEMS} items`
      }
    },
    lockedAt: {
      type: Date,
      default: null
    },
    supersededAt: {
      type: Date,
      default: null
    },
    isAnonymized: {
      type: Boolean,
      required: true,
      default: false
    },
    anonymizedAt: {
      type: Date,
      default: null
    },
    retentionExpiresAt: {
      type: Date,
      default: null
    },
    schemaVersion: {
      type: Number,
      required: true,
      default: 1
    }
  },
  {
    collection: 'citizen_need_profiles',
    timestamps: true,
    strict: 'throw'
  }
);

// Finding 1: Period identity MUST include citizenProfileId + periodType + periodCode
citizenNeedProfileSchema.index(
  {
    citizenProfileId: 1,
    'assessmentPeriod.periodType': 1,
    'assessmentPeriod.periodCode': 1,
    version: 1
  },
  {
    unique: true,
    partialFilterExpression: { citizenProfileId: { $type: 'objectId' } }
  }
);
citizenNeedProfileSchema.index(
  {
    citizenProfileId: 1,
    'assessmentPeriod.periodType': 1,
    'assessmentPeriod.periodCode': 1,
    isCurrentForPeriod: 1
  },
  {
    unique: true,
    partialFilterExpression: {
      isCurrentForPeriod: true,
      citizenProfileId: { $type: 'objectId' }
    }
  }
);
citizenNeedProfileSchema.index({
  citizenProfileId: 1,
  'assessmentPeriod.periodType': -1,
  'assessmentPeriod.periodCode': -1,
  version: -1
});
citizenNeedProfileSchema.index({
  'needItems.componentCode': 1,
  'needItems.domain': 1
});
// Retention purge TTL for anonymized structural statistical/audit stubs
citizenNeedProfileSchema.index(
  { retentionExpiresAt: 1 },
  {
    expireAfterSeconds: 0,
    partialFilterExpression: {
      isAnonymized: true,
      lifecycleStatus: 'ARCHIVED',
      retentionExpiresAt: { $type: 'date' }
    }
  }
);

function extractUpdateFields(update) {
  const fields = new Set();
  if (!update || typeof update !== 'object') {
    return fields;
  }
  for (const [key, val] of Object.entries(update)) {
    if (key.startsWith('$') && val && typeof val === 'object' && !Array.isArray(val)) {
      for (const innerKey of Object.keys(val)) {
        fields.add(innerKey.split('.')[0]);
      }
    } else if (!key.startsWith('$')) {
      fields.add(key.split('.')[0]);
    }
  }
  return fields;
}

function getSetPayload(update) {
  if (!update || typeof update !== 'object') {
    return {};
  }
  return update.$set && typeof update.$set === 'object' ? update.$set : update;
}

function verifyAnonymizedNeedItemsIntegrity(existingItems, nextItems) {
  if (!Array.isArray(existingItems) || !Array.isArray(nextItems) || existingItems.length !== nextItems.length) {
    return false;
  }
  for (let i = 0; i < existingItems.length; i++) {
    const prev = existingItems[i];
    const next = nextItems[i];
    if (
      String(prev.needComponentId) !== String(next.needComponentId) ||
      prev.componentCode !== next.componentCode ||
      prev.domain !== next.domain ||
      prev.needCategory !== next.needCategory ||
      prev.provenance !== next.provenance ||
      prev.verificationStatus !== next.verificationStatus
    ) {
      return false;
    }
    if (next.sourceRef !== null || (Array.isArray(next.conditions) && next.conditions.length > 0)) {
      return false;
    }
    if (prev.needCategory === 'CATEGORICAL_ITEM') {
      if (
        !next.categoricalRequest ||
        next.categoricalRequest.itemCategory !== prev.categoricalRequest?.itemCategory ||
        next.categoricalRequest.itemLabel !== '[REDACTED_ON_ERASURE]' ||
        next.categoricalRequest.notes !== null
      ) {
        return false;
      }
    }
  }
  return true;
}

citizenNeedProfileSchema.pre('validate', async function validateNeedProfile(next) {
  if (!this.isNew) {
    const existing = await this.constructor
      .findById(this._id)
      .select('lifecycleStatus isAnonymized')
      .lean();
    if (existing && (existing.lifecycleStatus !== 'DRAFT' || existing.isAnonymized)) {
      return next(
        new ConflictError(
          `CitizenNeedProfile in status '${existing.lifecycleStatus}' is immutable and cannot be modified`,
          'NEED_PROFILE_IMMUTABLE'
        )
      );
    }
  }

  if (this.isAnonymized) {
    if (
      this.lifecycleStatus !== 'ARCHIVED' ||
      this.isCurrentForPeriod !== false ||
      this.citizenProfileId !== null ||
      this.previousVersionId !== null ||
      !(this.anonymizedAt instanceof Date) ||
      !(this.retentionExpiresAt instanceof Date)
    ) {
      return next(
        new Error(
          'Anonymized CitizenNeedProfile must be ARCHIVED, non-current, unlinked from citizenProfileId/previousVersionId, and carry retention timestamps'
        )
      );
    }
  } else if (!this.citizenProfileId) {
    return next(new Error('Non-anonymized CitizenNeedProfile requires citizenProfileId'));
  }

  const apCheck = validateAssessmentPeriod(this.assessmentPeriod);
  if (!apCheck.valid) {
    return next(new Error(apCheck.reason));
  }

  if (this.supersessionReason) {
    const reasonPii = validateSafeFreeText(this.supersessionReason, 'supersessionReason');
    if (!reasonPii.valid) {
      return next(new Error(reasonPii.reason));
    }
  }

  if (this.isCurrentForPeriod && this.lifecycleStatus !== 'ACTIVE') {
    return next(new Error('isCurrentForPeriod can only be true when lifecycleStatus is ACTIVE'));
  }

  const seenCodes = new Set();
  for (const item of this.needItems || []) {
    if (seenCodes.has(item.componentCode)) {
      return next(new Error(`Duplicate componentCode in CitizenNeedProfile: ${item.componentCode}`));
    }
    seenCodes.add(item.componentCode);

    const pv = validateProvenanceAndVerification(item);
    if (!pv.valid) {
      return next(new Error(`needItems[${item.componentCode}]: ${pv.reason}`));
    }

    if (item.sourceRef && !this.isAnonymized) {
      const refCheck = validateSafeFreeText(item.sourceRef, `needItems[${item.componentCode}].sourceRef`);
      if (!refCheck.valid) {
        return next(new Error(refCheck.reason));
      }
    }

    if (item.needCategory === 'QUANTITATIVE_MONETARY') {
      if (!item.monetaryAmount || item.nonMonetaryQuantity !== null || item.categoricalRequest !== null) {
        return next(
          new Error(
            `needItems[${item.componentCode}]: QUANTITATIVE_MONETARY requires monetaryAmount only`
          )
        );
      }
    } else if (item.needCategory === 'QUANTITATIVE_NON_MONETARY') {
      if (!item.nonMonetaryQuantity || item.monetaryAmount !== null || item.categoricalRequest !== null) {
        return next(
          new Error(
            `needItems[${item.componentCode}]: QUANTITATIVE_NON_MONETARY requires nonMonetaryQuantity only`
          )
        );
      }
      const unitCheck = validateNonMonetaryUnitSpec(item.nonMonetaryQuantity);
      if (!unitCheck.valid) {
        return next(new Error(`needItems[${item.componentCode}]: ${unitCheck.reason}`));
      }
      try {
        const expectedCanonical = computeSafeCanonicalQuantity(
          item.nonMonetaryQuantity.value,
          item.nonMonetaryQuantity.scale
        );
        if (item.nonMonetaryQuantity.canonicalValue !== expectedCanonical) {
          return next(
            new Error(
              `needItems[${item.componentCode}]: canonicalValue (${item.nonMonetaryQuantity.canonicalValue}) does not match deterministic value * 10^scale (${expectedCanonical})`
            )
          );
        }
      } catch (err) {
        return next(new Error(`needItems[${item.componentCode}]: ${err.message}`));
      }
    } else if (item.needCategory === 'CATEGORICAL_ITEM') {
      if (!item.categoricalRequest || item.monetaryAmount !== null || item.nonMonetaryQuantity !== null) {
        return next(
          new Error(
            `needItems[${item.componentCode}]: CATEGORICAL_ITEM requires categoricalRequest only`
          )
        );
      }
      if (!this.isAnonymized) {
        for (const [fKey, fVal] of [
          ['itemCategory', item.categoricalRequest.itemCategory],
          ['itemLabel', item.categoricalRequest.itemLabel],
          ['notes', item.categoricalRequest.notes]
        ]) {
          if (fVal !== null && fVal !== undefined) {
            const pii = validateSafeFreeText(fVal, `needItems[${item.componentCode}].${fKey}`);
            if (!pii.valid) {
              return next(new Error(pii.reason));
            }
          }
        }
      }
    }
  }

  return next();
});

// Block .save() overwrites on ACTIVE, SUPERSEDED, or ARCHIVED historical snapshots (zero escape hatch)
citizenNeedProfileSchema.pre('save', async function guardImmutableSave(next) {
  if (this.isNew) {
    return next();
  }
  const existing = await this.constructor
    .findById(this._id)
    .select('lifecycleStatus isAnonymized')
    .lean();
  if (existing && (existing.lifecycleStatus !== 'DRAFT' || existing.isAnonymized)) {
    return next(
      new ConflictError(
        `CitizenNeedProfile in status '${existing.lifecycleStatus}' is immutable and cannot be modified`,
        'NEED_PROFILE_IMMUTABLE'
      )
    );
  }
  return next();
});

// Block query-level updates/replacements unless authorized by a single-use WeakMap capability ticket
citizenNeedProfileSchema.pre(
  ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace'],
  async function guardNeedProfileQueryUpdate(next) {
    const isReplace = this.op === 'replaceOne' || this.op === 'findOneAndReplace';
    const transitionKind = consumeTransitionTicket(this.getOptions());

    const matched = await this.model
      .find(this.getFilter())
      .select('_id lifecycleStatus isAnonymized needItems')
      .lean();

    if (matched.some((doc) => doc.isAnonymized)) {
      return next(
        new ConflictError(
          'Anonymized ARCHIVED CitizenNeedProfile records are permanently immutable',
          'NEED_PROFILE_IMMUTABLE'
        )
      );
    }

    if (isReplace) {
      if (matched.some((doc) => doc.lifecycleStatus !== 'DRAFT')) {
        return next(
          new ConflictError(
            'Non-DRAFT CitizenNeedProfile snapshots cannot be replaced',
            'NEED_PROFILE_IMMUTABLE'
          )
        );
      }
      this.where({ lifecycleStatus: 'DRAFT', isAnonymized: false });
      return next();
    }

    const touched = extractUpdateFields(this.getUpdate());
    const setPayload = getSetPayload(this.getUpdate());

    if (transitionKind === NEED_TRANSITION_KINDS.PRIVACY_ERASURE_ANONYMIZE) {
      const hasDisallowed = [...touched].some((f) => !ERASURE_ALLOWED_FIELDS.has(f));
      if (
        hasDisallowed ||
        setPayload.lifecycleStatus !== 'ARCHIVED' ||
        setPayload.isCurrentForPeriod !== false ||
        setPayload.isAnonymized !== true ||
        setPayload.citizenProfileId !== null ||
        setPayload.previousVersionId !== null
      ) {
        return next(
          new ConflictError(
            'Invalid privacy-erasure payload on CitizenNeedProfile',
            'NEED_PROFILE_IMMUTABLE'
          )
        );
      }
      for (const doc of matched) {
        if (!['ACTIVE', 'SUPERSEDED', 'ARCHIVED'].includes(doc.lifecycleStatus)) {
          return next(
            new ConflictError(
              'Privacy erasure anonymization applies only to locked non-DRAFT snapshots',
              'NEED_PROFILE_IMMUTABLE'
            )
          );
        }
        if (
          setPayload.needItems &&
          !verifyAnonymizedNeedItemsIntegrity(doc.needItems, setPayload.needItems)
        ) {
          return next(
            new ConflictError(
              'Privacy erasure cannot alter structural component or quantitative values',
              'NEED_PROFILE_IMMUTABLE'
            )
          );
        }
      }
      this.where({
        lifecycleStatus: { $in: ['ACTIVE', 'SUPERSEDED', 'ARCHIVED'] },
        isAnonymized: false
      });
      return next();
    }

    if (matched.some((doc) => doc.lifecycleStatus === 'ARCHIVED')) {
      return next(
        new ConflictError(
          'ARCHIVED CitizenNeedProfile snapshots are immutable',
          'NEED_PROFILE_IMMUTABLE'
        )
      );
    }

    if (transitionKind === NEED_TRANSITION_KINDS.DRAFT_TO_ACTIVE) {
      const hasDisallowed = [...touched].some((f) => !DRAFT_TO_ACTIVE_ALLOWED_FIELDS.has(f));
      if (
        matched.some((doc) => doc.lifecycleStatus !== 'DRAFT') ||
        hasDisallowed ||
        setPayload.lifecycleStatus !== 'ACTIVE' ||
        setPayload.isCurrentForPeriod !== true
      ) {
        return next(
          new ConflictError(
            'Invalid DRAFT -> ACTIVE transition payload',
            'NEED_PROFILE_IMMUTABLE'
          )
        );
      }
      this.where({ lifecycleStatus: 'DRAFT', isAnonymized: false });
      return next();
    }

    if (transitionKind === NEED_TRANSITION_KINDS.ACTIVE_TO_SUPERSEDED) {
      const hasDisallowed = [...touched].some((f) => !SUPERSESSION_ALLOWED_FIELDS.has(f));
      if (
        matched.some((doc) => doc.lifecycleStatus !== 'ACTIVE') ||
        hasDisallowed ||
        setPayload.lifecycleStatus !== 'SUPERSEDED' ||
        setPayload.isCurrentForPeriod !== false
      ) {
        return next(
          new ConflictError(
            'Invalid ACTIVE -> SUPERSEDED transition payload',
            'NEED_PROFILE_IMMUTABLE'
          )
        );
      }
      this.where({ lifecycleStatus: 'ACTIVE', isCurrentForPeriod: true, isAnonymized: false });
      return next();
    }

    if (transitionKind === NEED_TRANSITION_KINDS.SUPERSEDED_TO_ACTIVE_RECOVERY) {
      const hasDisallowed = [...touched].some((f) => !SUPERSESSION_ALLOWED_FIELDS.has(f));
      if (
        matched.some((doc) => doc.lifecycleStatus !== 'SUPERSEDED') ||
        hasDisallowed ||
        setPayload.lifecycleStatus !== 'ACTIVE' ||
        setPayload.isCurrentForPeriod !== true ||
        setPayload.supersededAt !== null ||
        setPayload.supersessionReason !== null
      ) {
        return next(
          new ConflictError(
            'Invalid SUPERSEDED -> ACTIVE recovery transition payload',
            'NEED_PROFILE_IMMUTABLE'
          )
        );
      }
      this.where({
        lifecycleStatus: 'SUPERSEDED',
        isCurrentForPeriod: false,
        isAnonymized: false
      });
      return next();
    }

    // No valid internal transition ticket -> strictly only DRAFT updates are permitted
    if (matched.some((doc) => doc.lifecycleStatus !== 'DRAFT')) {
      return next(
        new ConflictError(
          'ACTIVE, SUPERSEDED, and ARCHIVED CitizenNeedProfile snapshots are immutable',
          'NEED_PROFILE_IMMUTABLE'
        )
      );
    }

    if (touched.has('lifecycleStatus') || touched.has('isCurrentForPeriod') || touched.has('isAnonymized')) {
      return next(
        new ConflictError(
          'Direct updates to lifecycleStatus, isCurrentForPeriod, or isAnonymized are forbidden',
          'NEED_PROFILE_IMMUTABLE'
        )
      );
    }

    this.where({ lifecycleStatus: 'DRAFT', isAnonymized: false });
    return next();
  }
);

// Explicit Mongoose 8 document-level deleteOne middleware
citizenNeedProfileSchema.pre(
  'deleteOne',
  { document: true, query: false },
  async function guardNeedProfileDocDelete(next) {
    const existing = await this.constructor
      .findById(this._id)
      .select('lifecycleStatus isAnonymized')
      .lean();
    const status = existing?.lifecycleStatus ?? this.lifecycleStatus;
    if ((status && status !== 'DRAFT') || existing?.isAnonymized || this.isAnonymized) {
      return next(
        new ConflictError(
          `CitizenNeedProfile in status '${status}' is immutable and cannot be deleted`,
          'NEED_PROFILE_IMMUTABLE'
        )
      );
    }
    return next();
  }
);

// Explicit Mongoose 8 query-level delete middleware
citizenNeedProfileSchema.pre(
  ['deleteOne', 'deleteMany', 'findOneAndDelete'],
  { document: false, query: true },
  async function guardNeedProfileQueryDelete(next) {
    const matched = await this.model
      .find(this.getFilter())
      .select('_id lifecycleStatus isAnonymized')
      .lean();
    if (matched.some((doc) => doc.lifecycleStatus !== 'DRAFT' || doc.isAnonymized)) {
      return next(
        new ConflictError(
          'ACTIVE, SUPERSEDED, and ARCHIVED CitizenNeedProfile snapshots cannot be deleted',
          'NEED_PROFILE_IMMUTABLE'
        )
      );
    }
    this.where({ lifecycleStatus: 'DRAFT', isAnonymized: false });
    return next();
  }
);

/**
 * Registers the CitizenNeedProfile Mongoose model on the operational connection.
 * @param {import('mongoose').Connection} operationalConnection
 */
export function createCitizenNeedProfileModel(operationalConnection) {
  return (
    operationalConnection.models.CitizenNeedProfile ||
    operationalConnection.model('CitizenNeedProfile', citizenNeedProfileSchema)
  );
}
