import mongoose from 'mongoose';
import {
  SHA256_HEX_REGEX,
  SOURCE_TYPES,
  VERIFICATION_STATUSES,
  isValidHttpsUrl
} from './scheme.schema.js';
import { ConflictError } from '../../utils/errors.js';

const { Schema } = mongoose;

const SUPERSESSION_ALLOWED_FIELDS = new Set([
  'isSuperseded',
  'supersededBySourceId',
  'supersessionReason',
  'supersededAt',
  'supersededBy',
  'updatedAt',
  'createdAt'
]);

const schemeSourceSchema = new Schema(
  {
    schemeId: {
      type: Schema.Types.ObjectId,
      ref: 'Scheme',
      required: true
    },
    schemeVersionId: {
      type: Schema.Types.ObjectId,
      ref: 'SchemeVersion',
      required: true
    },
    sourceType: {
      type: String,
      required: true,
      enum: SOURCE_TYPES
    },
    title: {
      type: String,
      required: true,
      trim: true
    },
    issuingAuthority: {
      type: String,
      required: true,
      trim: true
    },
    documentUrl: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: (val) => isValidHttpsUrl(val),
        message: 'documentUrl must be a valid https:// URL'
      }
    },
    publicationDate: {
      type: Date,
      default: null
    },
    relevantSection: {
      type: String,
      default: null,
      trim: true
    },
    documentHash: {
      type: String,
      default: null,
      trim: true,
      validate: {
        validator: (val) => val === null || SHA256_HEX_REGEX.test(val),
        message: 'documentHash must be null or a 64-character SHA-256 hex digest'
      }
    },
    attachedBy: {
      type: String,
      default: null,
      trim: true
    },
    verificationStatus: {
      type: String,
      required: true,
      enum: VERIFICATION_STATUSES,
      default: 'PENDING'
    },
    verificationNotes: {
      type: String,
      default: null
    },
    verifiedAt: {
      type: Date,
      default: null
    },
    verifiedBy: {
      type: String,
      default: null
    },
    isSuperseded: {
      type: Boolean,
      required: true,
      default: false
    },
    supersedesSourceId: {
      type: Schema.Types.ObjectId,
      ref: 'SchemeSource',
      default: null
    },
    supersededBySourceId: {
      type: Schema.Types.ObjectId,
      ref: 'SchemeSource',
      default: null
    },
    supersessionReason: {
      type: String,
      default: null
    },
    supersededAt: {
      type: Date,
      default: null
    },
    supersededBy: {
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
    collection: 'scheme_sources',
    timestamps: true,
    strict: 'throw'
  }
);

schemeSourceSchema.index({ schemeId: 1, schemeVersionId: 1 });
schemeSourceSchema.index({ verificationStatus: 1, isSuperseded: 1 });

/**
 * Inspects parent SchemeVersion lifecycle statuses without circular JS module imports.
 * @param {import('mongoose').Model} sourceModel
 * @param {Array<import('mongoose').Types.ObjectId>} versionIds
 * @returns {Promise<{ hasPublished: boolean, hasUnderReview: boolean }>}
 */
async function inspectParentVersionStatuses(sourceModel, versionIds) {
  const SchemeVersion = sourceModel.db?.models?.SchemeVersion;
  if (!SchemeVersion || versionIds.length === 0) {
    return { hasPublished: false, hasUnderReview: false };
  }
  const versions = await SchemeVersion.find({ _id: { $in: versionIds } })
    .select('lifecycleStatus')
    .lean();
  return {
    hasPublished: versions.some((v) => v.lifecycleStatus === 'PUBLISHED'),
    hasUnderReview: versions.some((v) => v.lifecycleStatus === 'UNDER_REVIEW')
  };
}

/**
 * Extracts flattened field names from a Mongoose update object.
 * @param {Record<string, unknown> | undefined} update
 * @returns {Set<string>}
 */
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

// Guard .save() mutations on VERIFIED sources or sources linked to UNDER_REVIEW / PUBLISHED versions
schemeSourceSchema.pre('save', async function guardSourceSave(next) {
  if (this.isNew) {
    return next();
  }
  const existing = await this.constructor
    .findById(this._id)
    .select('verificationStatus schemeVersionId isSuperseded')
    .lean();
  if (!existing) {
    return next();
  }

  const parent = await inspectParentVersionStatuses(this.constructor, [existing.schemeVersionId]);
  if (parent.hasPublished) {
    return next(
      new ConflictError(
        'Sources linked to a published SchemeVersion are immutable',
        'PUBLISHED_VERSION_IMMUTABLE'
      )
    );
  }
  if (parent.hasUnderReview) {
    return next(
      new ConflictError(
        'Sources cannot be modified while parent SchemeVersion is UNDER_REVIEW',
        'VERSION_UNDER_REVIEW'
      )
    );
  }
  if (existing.verificationStatus === 'VERIFIED' || existing.isSuperseded) {
    return next(
      new ConflictError(
        'Verified or superseded SchemeSource records are immutable; use controlled supersession',
        'SOURCE_IMMUTABLE'
      )
    );
  }
  return next();
});

// Guard query-level updates/replacements on VERIFIED sources or sources linked to PUBLISHED / UNDER_REVIEW versions
schemeSourceSchema.pre(
  ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace'],
  async function guardSourceQueryUpdate(next) {
    const op = this.op;
    const isReplace = op === 'replaceOne' || op === 'findOneAndReplace';
    const allowSupersede = this.getOptions()?.__allowSupersede === true;

    const matched = await this.model
      .find(this.getFilter())
      .select('_id verificationStatus schemeVersionId isSuperseded')
      .lean();

    if (matched.length === 0) {
      return next();
    }

    const parent = await inspectParentVersionStatuses(
      this.model,
      matched.map((m) => m.schemeVersionId)
    );

    if (parent.hasPublished) {
      return next(
        new ConflictError(
          'Sources linked to a published SchemeVersion cannot be modified',
          'PUBLISHED_VERSION_IMMUTABLE'
        )
      );
    }
    if (parent.hasUnderReview) {
      return next(
        new ConflictError(
          'Sources cannot be modified while parent SchemeVersion is UNDER_REVIEW',
          'VERSION_UNDER_REVIEW'
        )
      );
    }

    if (isReplace) {
      if (matched.some((m) => m.verificationStatus === 'VERIFIED' || m.isSuperseded)) {
        return next(
          new ConflictError(
            'Verified or superseded SchemeSource records cannot be replaced',
            'SOURCE_IMMUTABLE'
          )
        );
      }
      this.where({ verificationStatus: { $ne: 'VERIFIED' }, isSuperseded: false });
      return next();
    }

    if (allowSupersede) {
      const touched = extractUpdateFields(this.getUpdate());
      const hasDisallowedField = [...touched].some((f) => !SUPERSESSION_ALLOWED_FIELDS.has(f));
      if (hasDisallowedField) {
        return next(
          new ConflictError(
            'Supersession cannot alter original source evidence or verification fields',
            'SOURCE_IMMUTABLE'
          )
        );
      }
      this.where({ isSuperseded: false });
      return next();
    }

    if (matched.some((m) => m.verificationStatus === 'VERIFIED' || m.isSuperseded)) {
      return next(
        new ConflictError(
          'Verified or superseded SchemeSource records are immutable; use controlled supersession',
          'SOURCE_IMMUTABLE'
        )
      );
    }

    // Conditional race guard against concurrent verification/supersession
    this.where({ verificationStatus: { $ne: 'VERIFIED' }, isSuperseded: false });
    return next();
  }
);

// Explicit Mongoose 8 document-level deleteOne middleware
schemeSourceSchema.pre('deleteOne', { document: true, query: false }, async function guardSourceDocDelete(next) {
  const existing = await this.constructor
    .findById(this._id)
    .select('verificationStatus schemeVersionId isSuperseded')
    .lean();

  const status = existing?.verificationStatus ?? this.verificationStatus;
  const superseded = existing?.isSuperseded ?? this.isSuperseded;
  const versionId = existing?.schemeVersionId ?? this.schemeVersionId;

  const parent = await inspectParentVersionStatuses(this.constructor, versionId ? [versionId] : []);
  if (parent.hasPublished) {
    return next(
      new ConflictError(
        'Sources linked to a published SchemeVersion cannot be deleted',
        'PUBLISHED_VERSION_IMMUTABLE'
      )
    );
  }
  if (parent.hasUnderReview) {
    return next(
      new ConflictError(
        'Sources cannot be deleted while parent SchemeVersion is UNDER_REVIEW',
        'VERSION_UNDER_REVIEW'
      )
    );
  }
  if (status === 'VERIFIED' || superseded) {
    return next(
      new ConflictError(
        'Verified or superseded SchemeSource records cannot be deleted',
        'SOURCE_IMMUTABLE'
      )
    );
  }
  return next();
});

// Explicit Mongoose 8 query-level delete middleware
schemeSourceSchema.pre(
  ['deleteOne', 'deleteMany', 'findOneAndDelete'],
  { document: false, query: true },
  async function guardSourceQueryDelete(next) {
    const sources = await this.model
      .find(this.getFilter())
      .select('schemeVersionId verificationStatus isSuperseded')
      .lean();
    if (sources.length === 0) {
      return next();
    }

    const parent = await inspectParentVersionStatuses(
      this.model,
      sources.map((s) => s.schemeVersionId)
    );
    if (parent.hasPublished) {
      return next(
        new ConflictError(
          'Sources linked to a published SchemeVersion cannot be deleted',
          'PUBLISHED_VERSION_IMMUTABLE'
        )
      );
    }
    if (parent.hasUnderReview) {
      return next(
        new ConflictError(
          'Sources cannot be deleted while parent SchemeVersion is UNDER_REVIEW',
          'VERSION_UNDER_REVIEW'
        )
      );
    }
    if (sources.some((s) => s.verificationStatus === 'VERIFIED' || s.isSuperseded)) {
      return next(
        new ConflictError(
          'Verified or superseded SchemeSource records cannot be deleted',
          'SOURCE_IMMUTABLE'
        )
      );
    }

    this.where({ verificationStatus: { $ne: 'VERIFIED' }, isSuperseded: false });
    return next();
  }
);

/**
 * Registers the SchemeSource Mongoose model on the operational connection.
 * @param {import('mongoose').Connection} operationalConnection
 */
export function createSchemeSourceModel(operationalConnection) {
  return (
    operationalConnection.models.SchemeSource ||
    operationalConnection.model('SchemeSource', schemeSourceSchema)
  );
}
