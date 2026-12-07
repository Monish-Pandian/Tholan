import mongoose from 'mongoose';
import { BENEFIT_TYPES, NEED_COMPONENT_CODES } from '../needComponents/needComponent.schema.js';
import {
  LIFECYCLE_STATUSES,
  checkAttributeKeyConsistency,
  eligibilityAstSchema,
  isValidAcademicYear
} from './scheme.schema.js';
import { ConflictError } from '../../utils/errors.js';

const { Schema } = mongoose;

const benefitSubSchema = new Schema(
  {
    componentCode: {
      type: String,
      required: true,
      enum: NEED_COMPONENT_CODES
    },
    benefitKind: {
      type: String,
      required: true,
      enum: BENEFIT_TYPES
    },
    maxAnnualAmountPaise: {
      type: Number,
      default: null,
      validate: {
        validator: (val) => val === null || (Number.isInteger(val) && val >= 1),
        message: 'maxAnnualAmountPaise must be null or a positive integer >= 1'
      }
    },
    categoricalOutcome: {
      type: String,
      enum: ['COVERED', 'PARTIALLY_COVERED', null],
      default: null
    },
    purposeRestriction: {
      type: String,
      required: true,
      trim: true
    }
  },
  { _id: false }
);

const requiredDocumentSubSchema = new Schema(
  {
    code: { type: String, required: true, trim: true },
    labelEn: { type: String, required: true, trim: true },
    labelTa: { type: String, required: true, trim: true },
    mandatory: { type: Boolean, required: true, default: true }
  },
  { _id: false }
);

const schemeVersionSchema = new Schema(
  {
    schemeId: {
      type: Schema.Types.ObjectId,
      ref: 'Scheme',
      required: true
    },
    schemeCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true
    },
    version: {
      type: Number,
      required: true,
      validate: {
        validator: (val) => Number.isInteger(val) && val >= 1,
        message: 'version must be a positive integer'
      }
    },
    academicYear: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: (val) => isValidAcademicYear(val),
        message: 'academicYear must follow YYYY-YYYY format with endYear = startYear + 1'
      }
    },
    lifecycleStatus: {
      type: String,
      required: true,
      enum: LIFECYCLE_STATUSES,
      default: 'DRAFT'
    },
    effectiveFrom: {
      type: Date,
      required: true
    },
    effectiveTo: {
      type: Date,
      default: null
    },
    eligibilityConditions: {
      type: Schema.Types.Mixed,
      required: true,
      validate: {
        validator: (val) => eligibilityAstSchema.safeParse(val).success,
        message: 'eligibilityConditions must be a valid declarative eligibility AST within max nesting depth'
      }
    },
    requiredAttributeKeys: {
      type: [String],
      default: []
    },
    benefits: {
      type: [benefitSubSchema],
      required: true,
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length >= 1,
        message: 'SchemeVersion must contain at least one benefit'
      }
    },
    requiredDocuments: {
      type: [requiredDocumentSubSchema],
      default: []
    },
    sourceIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'SchemeSource' }],
      default: []
    },
    reviewNotes: {
      type: String,
      default: null
    },
    submittedAt: {
      type: Date,
      default: null
    },
    submittedBy: {
      type: String,
      default: null
    },
    reviewedAt: {
      type: Date,
      default: null
    },
    reviewedBy: {
      type: String,
      default: null
    },
    publishedAt: {
      type: Date,
      default: null
    },
    publishedBy: {
      type: String,
      default: null
    },
    schemaVersion: {
      type: Number,
      required: true,
      default: 1
    }
  },
  {
    collection: 'scheme_versions',
    timestamps: true,
    strict: 'throw'
  }
);

schemeVersionSchema.index({ schemeId: 1, version: 1 }, { unique: true });
schemeVersionSchema.index({ schemeCode: 1, lifecycleStatus: 1 });

// Defense-in-depth: validate date ranges, benefit structures, and AST/requiredAttributeKeys parity on document validation
schemeVersionSchema.pre('validate', function validateVersionIntegrity(next) {
  if (this.effectiveTo && this.effectiveFrom && this.effectiveTo <= this.effectiveFrom) {
    return next(new Error('effectiveTo must be strictly after effectiveFrom'));
  }

  for (const benefit of this.benefits || []) {
    if (benefit.benefitKind === 'QUANTITATIVE_PAISE') {
      if (benefit.maxAnnualAmountPaise === null || benefit.categoricalOutcome !== null) {
        return next(
          new Error(
            'QUANTITATIVE_PAISE benefit requires maxAnnualAmountPaise >= 1 and categoricalOutcome = null'
          )
        );
      }
    } else if (benefit.benefitKind === 'CATEGORICAL_STATE') {
      if (benefit.categoricalOutcome === null || benefit.maxAnnualAmountPaise !== null) {
        return next(
          new Error(
            'CATEGORICAL_STATE benefit requires categoricalOutcome and maxAnnualAmountPaise = null'
          )
        );
      }
    }
  }

  const attrCheck = checkAttributeKeyConsistency(
    this.eligibilityConditions,
    this.requiredAttributeKeys
  );
  if (!attrCheck.valid) {
    return next(
      new Error(
        `requiredAttributeKeys mismatch with eligibilityConditions (missing: [${attrCheck.missingInDeclared.join(', ')}], extra: [${attrCheck.extraInDeclared.join(', ')}])`
      )
    );
  }

  return next();
});

// Defense-in-depth: prevent .save() overwrites on already PUBLISHED documents
schemeVersionSchema.pre('save', async function guardPublishedSave(next) {
  if (this.isNew) {
    return next();
  }
  const existing = await this.constructor
    .findById(this._id)
    .select('lifecycleStatus')
    .lean();
  if (existing && existing.lifecycleStatus === 'PUBLISHED') {
    return next(
      new ConflictError(
        'Published SchemeVersion records are immutable and cannot be modified',
        'PUBLISHED_VERSION_IMMUTABLE'
      )
    );
  }
  return next();
});

// Defense-in-depth: block query-level mutations on PUBLISHED and UNDER_REVIEW versions
// (unless explicitly marked __allowLifecycleTransition for controlled state transitions)
schemeVersionSchema.pre(
  ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace'],
  async function guardPublishedQueryUpdate(next) {
    const allowTransition = this.getOptions()?.__allowLifecycleTransition === true;
    const isReplace = this.op === 'replaceOne' || this.op === 'findOneAndReplace';
    const matched = await this.model
      .find(this.getFilter())
      .select('_id lifecycleStatus')
      .lean();

    if (matched.some((doc) => doc.lifecycleStatus === 'PUBLISHED')) {
      return next(
        new ConflictError(
          'Published SchemeVersion records are immutable and cannot be modified',
          'PUBLISHED_VERSION_IMMUTABLE'
        )
      );
    }

    if ((!allowTransition || isReplace) && matched.some((doc) => doc.lifecycleStatus === 'UNDER_REVIEW')) {
      return next(
        new ConflictError(
          'Submitted SchemeVersion records cannot be modified while UNDER_REVIEW; return to DRAFT first',
          'VERSION_UNDER_REVIEW'
        )
      );
    }

    // Atomic race protection: ordinary updates/replacements only match DRAFT;
    // controlled transitions never match PUBLISHED.
    if (allowTransition && !isReplace) {
      this.where({ lifecycleStatus: { $ne: 'PUBLISHED' } });
    } else {
      this.where({ lifecycleStatus: 'DRAFT' });
    }
    return next();
  }
);

// Explicit Mongoose 8 document-level deleteOne middleware
schemeVersionSchema.pre('deleteOne', { document: true, query: false }, async function guardPublishedDocDelete(next) {
  const existing = await this.constructor
    .findById(this._id)
    .select('lifecycleStatus')
    .lean();
  if ((existing && existing.lifecycleStatus === 'PUBLISHED') || this.lifecycleStatus === 'PUBLISHED') {
    return next(
      new ConflictError(
        'Published SchemeVersion records are immutable and cannot be deleted',
        'PUBLISHED_VERSION_IMMUTABLE'
      )
    );
  }
  return next();
});

// Explicit Mongoose 8 query-level delete middleware
schemeVersionSchema.pre(
  ['deleteOne', 'deleteMany', 'findOneAndDelete'],
  { document: false, query: true },
  async function guardPublishedQueryDelete(next) {
    const matched = await this.model
      .find(this.getFilter())
      .select('_id lifecycleStatus')
      .lean();
    if (matched.some((doc) => doc.lifecycleStatus === 'PUBLISHED')) {
      return next(
        new ConflictError(
          'Published SchemeVersion records are immutable and cannot be deleted',
          'PUBLISHED_VERSION_IMMUTABLE'
        )
      );
    }
    this.where({ lifecycleStatus: { $ne: 'PUBLISHED' } });
    return next();
  }
);

/**
 * Registers the SchemeVersion Mongoose model on the operational connection.
 * @param {import('mongoose').Connection} operationalConnection
 */
export function createSchemeVersionModel(operationalConnection) {
  return (
    operationalConnection.models.SchemeVersion ||
    operationalConnection.model('SchemeVersion', schemeVersionSchema)
  );
}
