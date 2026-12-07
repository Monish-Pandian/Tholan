import mongoose from 'mongoose';
import { JURISDICTIONS, SCHEME_CATEGORIES } from './scheme.schema.js';

const { Schema } = mongoose;

const schemeSchema = new Schema(
  {
    schemeCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true
    },
    name: {
      en: { type: String, required: true, trim: true },
      ta: { type: String, required: true, trim: true }
    },
    jurisdiction: {
      type: String,
      required: true,
      enum: JURISDICTIONS
    },
    department: {
      type: String,
      required: true,
      trim: true
    },
    category: {
      type: String,
      required: true,
      enum: SCHEME_CATEGORIES
    },
    currentPublishedVersion: {
      type: Number,
      default: null,
      validate: {
        validator: (val) => val === null || (Number.isInteger(val) && val >= 1),
        message: 'currentPublishedVersion must be null or a positive integer'
      }
    },
    currentPublishedVersionId: {
      type: Schema.Types.ObjectId,
      ref: 'SchemeVersion',
      default: null
    },
    isActive: {
      type: Boolean,
      required: true,
      default: true
    },
    schemaVersion: {
      type: Number,
      required: true,
      default: 1
    }
  },
  {
    collection: 'schemes',
    timestamps: true,
    strict: 'throw'
  }
);

schemeSchema.index({ jurisdiction: 1, category: 1, isActive: 1 });

/**
 * Registers the Scheme Mongoose model on the operational connection.
 * @param {import('mongoose').Connection} operationalConnection
 */
export function createSchemeModel(operationalConnection) {
  return (
    operationalConnection.models.Scheme ||
    operationalConnection.model('Scheme', schemeSchema)
  );
}
