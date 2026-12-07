import mongoose from 'mongoose';
import {
  BENEFIT_TYPES,
  CANONICAL_UNITS,
  COMPONENT_PERIODS,
  MEASUREMENT_TYPES,
  NEED_COMPONENT_CODES,
  validateNeedComponentCombination
} from './needComponent.schema.js';
import { ConflictError } from '../../utils/errors.js';

const { Schema } = mongoose;

const IMMUTABLE_COMPONENT_FIELDS = Object.freeze([
  'code',
  'measurementType',
  'benefitType',
  'canonicalUnit',
  'period',
  'annualMultiplier'
]);

const needComponentSchema = new Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      enum: NEED_COMPONENT_CODES,
      trim: true
    },
    label: {
      en: { type: String, required: true, trim: true },
      ta: { type: String, required: true, trim: true }
    },
    measurementType: {
      type: String,
      required: true,
      enum: MEASUREMENT_TYPES
    },
    benefitType: {
      type: String,
      required: true,
      enum: BENEFIT_TYPES
    },
    canonicalUnit: {
      type: String,
      required: true,
      enum: CANONICAL_UNITS
    },
    period: {
      type: String,
      required: true,
      enum: COMPONENT_PERIODS
    },
    annualMultiplier: {
      type: Number,
      required: true,
      validate: {
        validator: (val) => Number.isInteger(val) && val >= 1,
        message: 'annualMultiplier must be a positive integer'
      }
    },
    isActive: {
      type: Boolean,
      required: true,
      default: true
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
    collection: 'need_components',
    timestamps: true,
    strict: 'throw'
  }
);

needComponentSchema.pre('validate', function validateCombination(next) {
  if (!this.isNew) {
    for (const field of IMMUTABLE_COMPONENT_FIELDS) {
      if (this.isModified(field)) {
        return next(
          new ConflictError(
            `NeedComponent field '${field}' is immutable after creation`,
            'NEED_COMPONENT_IMMUTABLE'
          )
        );
      }
    }
  }
  const check = validateNeedComponentCombination({
    measurementType: this.measurementType,
    benefitType: this.benefitType,
    canonicalUnit: this.canonicalUnit,
    period: this.period,
    annualMultiplier: this.annualMultiplier
  });
  if (!check.valid) {
    return next(new Error(check.reason));
  }
  return next();
});

needComponentSchema.pre('save', function guardImmutableComponentFields(next) {
  if (this.isNew) {
    return next();
  }
  for (const field of IMMUTABLE_COMPONENT_FIELDS) {
    if (this.isModified(field)) {
      return next(
        new ConflictError(
          `NeedComponent field '${field}' is immutable after creation`,
          'NEED_COMPONENT_IMMUTABLE'
        )
      );
    }
  }
  return next();
});

/**
 * Extracts flattened modified field names from a Mongoose query update object.
 * @param {Record<string, unknown> | undefined} update
 * @returns {Set<string>}
 */
function extractUpdateFieldNames(update) {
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

needComponentSchema.pre(
  ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace'],
  function guardImmutableComponentQueryUpdate(next) {
    const op = this.op;
    if (op === 'replaceOne' || op === 'findOneAndReplace') {
      return next(
        new ConflictError(
          'NeedComponent records cannot be replaced via replaceOne/findOneAndReplace',
          'NEED_COMPONENT_IMMUTABLE'
        )
      );
    }
    const touched = extractUpdateFieldNames(this.getUpdate());
    for (const field of IMMUTABLE_COMPONENT_FIELDS) {
      if (touched.has(field)) {
        return next(
          new ConflictError(
            `NeedComponent field '${field}' is immutable after creation`,
            'NEED_COMPONENT_IMMUTABLE'
          )
        );
      }
    }
    return next();
  }
);

/**
 * Registers the NeedComponent Mongoose model on the operational connection.
 * @param {import('mongoose').Connection} operationalConnection
 */
export function createNeedComponentModel(operationalConnection) {
  return (
    operationalConnection.models.NeedComponent ||
    operationalConnection.model('NeedComponent', needComponentSchema)
  );
}
