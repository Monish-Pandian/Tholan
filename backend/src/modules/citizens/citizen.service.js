import crypto from 'node:crypto';
import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError
} from '../../utils/errors.js';
import { CITIZEN_OR_ADMIN_ROLES } from '../../middleware/requirePrivilegedRole.js';
import { MAX_ASSERTION_HISTORY, MAX_ELIGIBILITY_FACTS } from './citizen.schema.js';
import {
  NEED_TRANSITION_KINDS,
  issueNeedProfileTransitionTicket
} from './citizenNeedProfile.model.js';
import {
  computeSafeAnnualPaise,
  computeSafeCanonicalQuantity,
  validateNonMonetaryUnitSpec
} from './measurementUnits.js';

export const ANONYMIZED_NEED_RETENTION_DAYS = 180;

const PROVENANCE_RANK = Object.freeze({
  UNKNOWN: 0,
  SYSTEM_INFERRED: 1,
  CITIZEN_REPORTED: 2,
  DOCUMENT_VERIFIED: 3
});

/**
 * Ensures actor has CITIZEN or ADMIN role and valid identity fields.
 * For CITIZEN role, subjectKey is mandatory so unregistered/anonymous actors cannot spoof citizen state.
 * @param {{ actorId?: string, role?: string, subjectKey?: string } | null | undefined} actor
 * @param {string} contextLabel
 */
function assertCitizenOrAdminActor(actor, contextLabel) {
  if (!actor || typeof actor.actorId !== 'string' || !actor.actorId.trim()) {
    throw new UnauthorizedError(`Authenticated actor is required for ${contextLabel}`);
  }
  if (!CITIZEN_OR_ADMIN_ROLES.includes(actor.role)) {
    throw new ForbiddenError(`Insufficient role for ${contextLabel}`);
  }
  if (actor.role === 'CITIZEN' && (typeof actor.subjectKey !== 'string' || !actor.subjectKey.trim())) {
    throw new UnauthorizedError(`Verified citizen subjectKey is required for ${contextLabel}`);
  }
}

/**
 * Enforces ownership when actor role is CITIZEN (ADMIN has administrative access).
 * @param {{ subjectKey: string }} profile
 * @param {{ actorId: string, role: string, subjectKey?: string }} actor
 */
function assertProfileOwnership(profile, actor) {
  if (actor.role === 'ADMIN') {
    return;
  }
  const actorSubject = actor.subjectKey;
  if (!actorSubject || profile.subjectKey !== actorSubject) {
    throw new ForbiddenError('Access to another citizen profile is forbidden');
  }
}

/**
 * Builds an assertionHistory snapshot from an existing or rejected assertion.
 * @param {Record<string, unknown>} existingFact
 * @param {string | null} note
 */
function toHistoryEntry(existingFact, note = null) {
  return {
    value: existingFact.value ?? null,
    valueType: existingFact.valueType,
    provenance: existingFact.provenance,
    verificationStatus: existingFact.verificationStatus,
    confidence: existingFact.confidence ?? null,
    sourceRef: existingFact.sourceRef ?? null,
    recordedAt: existingFact.updatedAt || new Date(),
    note
  };
}

/**
 * Scrubs any potentially identifying free-text/source references from a locked snapshot's
 * needItems while preserving non-identifying structured component metrics for audit retention.
 * @param {Array<Record<string, any>>} needItems
 */
function buildAnonymizedNeedItems(needItems) {
  return (needItems || []).map((item) => ({
    ...item,
    conditions: [],
    sourceRef: null,
    categoricalRequest: item.categoricalRequest
      ? {
          itemCategory: item.categoricalRequest.itemCategory,
          itemLabel: '[REDACTED_ON_ERASURE]',
          notes: null
        }
      : null
  }));
}

/**
 * Creates the controlled CitizenProfile and CitizenNeedProfile service.
 * Bound strictly to tholan_operational models.
 * @param {{
 *   CitizenProfile: import('mongoose').Model,
 *   CitizenNeedProfile: import('mongoose').Model,
 *   NeedComponent: import('mongoose').Model,
 *   operationalConnection: import('mongoose').Connection,
 *   supportsTransactions?: () => Promise<boolean>
 * }} deps
 */
export function createCitizenService({
  CitizenProfile,
  CitizenNeedProfile,
  NeedComponent,
  operationalConnection,
  supportsTransactions = async () => false
}) {
  /**
   * Validates needItems against active Stage 1 NeedComponent definitions and
   * computes deterministic, safe-integer canonical quantities without fabricating monetary equivalents.
   * @param {Array<Record<string, any>>} needItems
   */
  async function normalizeAndValidateNeedItems(needItems) {
    const codes = [...new Set(needItems.map((item) => item.componentCode))];
    const components = await NeedComponent.find({ code: { $in: codes } }).lean();
    const byCode = new Map(components.map((c) => [c.code, c]));

    return needItems.map((item) => {
      const comp = byCode.get(item.componentCode);
      if (!comp) {
        throw new ValidationError(`Referenced NeedComponent does not exist: ${item.componentCode}`);
      }
      if (!comp.isActive) {
        throw new ValidationError(`Referenced NeedComponent is inactive: ${item.componentCode}`);
      }
      if (String(comp._id) !== String(item.needComponentId)) {
        throw new ValidationError(
          `needComponentId does not match NeedComponent '${item.componentCode}'`
        );
      }

      if (item.needCategory === 'QUANTITATIVE_MONETARY') {
        if (comp.measurementType !== 'QUANTITATIVE_MONETARY') {
          throw new ValidationError(
            `NeedComponent '${item.componentCode}' has measurementType '${comp.measurementType}', not QUANTITATIVE_MONETARY`
          );
        }
        const m = item.monetaryAmount;
        if (m.inputUnit !== comp.canonicalUnit || m.period !== comp.period) {
          throw new ValidationError(
            `Monetary inputUnit/period (${m.inputUnit}/${m.period}) must match NeedComponent '${item.componentCode}' (${comp.canonicalUnit}/${comp.period})`
          );
        }
        // Always guard safe integer even for ONE_TIME_PAISE
        computeSafeAnnualPaise(m.amountPaise, 1);
        const normalisedAnnualPaise =
          m.inputUnit === 'PAISE_PER_YEAR' || m.inputUnit === 'PAISE_PER_MONTH'
            ? computeSafeAnnualPaise(m.amountPaise, comp.annualMultiplier)
            : null;
        return {
          ...item,
          monetaryAmount: {
            ...m,
            normalisedAnnualPaise
          },
          nonMonetaryQuantity: null,
          categoricalRequest: null
        };
      }

      if (item.needCategory === 'QUANTITATIVE_NON_MONETARY') {
        if (comp.measurementType === 'QUANTITATIVE_MONETARY') {
          throw new ValidationError(
            `NeedComponent '${item.componentCode}' is monetary and cannot accept QUANTITATIVE_NON_MONETARY`
          );
        }
        const q = item.nonMonetaryQuantity;
        const unitSpecCheck = validateNonMonetaryUnitSpec(q);
        if (!unitSpecCheck.valid) {
          throw new ValidationError(unitSpecCheck.reason);
        }
        if (q.unit !== comp.canonicalUnit || q.period !== comp.period) {
          throw new ValidationError(
            `Non-monetary quantity unit/period (${q.unit}/${q.period}) must match NeedComponent '${item.componentCode}' (${comp.canonicalUnit}/${comp.period})`
          );
        }
        const scale = q.scale ?? 0;
        const canonicalValue = computeSafeCanonicalQuantity(q.value, scale);
        return {
          ...item,
          monetaryAmount: null,
          nonMonetaryQuantity: {
            ...q,
            scale,
            canonicalValue
          },
          categoricalRequest: null
        };
      }

      // CATEGORICAL_ITEM
      if (comp.measurementType !== 'CATEGORICAL_ITEM') {
        throw new ValidationError(
          `NeedComponent '${item.componentCode}' has measurementType '${comp.measurementType}', not CATEGORICAL_ITEM`
        );
      }
      return {
        ...item,
        monetaryAmount: null,
        nonMonetaryQuantity: null
      };
    });
  }

  /**
   * Creates a minimal universal CitizenProfile.
   * No JWT identity issuance is implied or performed here; callers must arrive pre-authenticated.
   * @param {Record<string, any>} payload
   * @param {{ actorId: string, role: string, subjectKey?: string }} actor
   */
  async function createCitizenProfile(payload, actor) {
    assertCitizenOrAdminActor(actor, 'citizen profile creation');
    const subjectKey =
      actor.role === 'CITIZEN' ? actor.subjectKey : crypto.randomUUID();

    const now = new Date();
    const expiresAt =
      payload.sessionMode === 'ANONYMOUS_EPHEMERAL'
        ? new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
        : null;

    const locationDoc = payload.location
      ? {
          state: payload.location.state
            ? { ...payload.location.state, updatedAt: now }
            : null,
          district: payload.location.district
            ? { ...payload.location.district, updatedAt: now }
            : null
        }
      : null;

    const facts = (payload.eligibilityFacts || []).map((f) => ({
      ...f,
      validityPeriod: {
        periodType: 'OPEN_ENDED',
        periodCode: 'CURRENT',
        effectiveFrom: null,
        effectiveTo: null,
        ...(f.validityPeriod || {})
      },
      hasConflict: f.verificationStatus === 'DISPUTED',
      discrepancyNote: null,
      assertionHistory: [],
      updatedAt: now
    }));

    const docs = (payload.documentPossession || []).map((d) => ({
      ...d,
      updatedAt: now
    }));

    try {
      const created = await CitizenProfile.create({
        subjectKey,
        preferredLanguage: payload.preferredLanguage,
        sessionMode: payload.sessionMode,
        location: locationDoc,
        eligibilityFacts: facts,
        documentPossession: docs,
        expiresAt,
        deletedAt: null
      });
      return created.toObject();
    } catch (err) {
      if (err?.code === 11000) {
        throw new ConflictError(
          'CitizenProfile already exists for this subjectKey',
          'DUPLICATE_CITIZEN_PROFILE'
        );
      }
      throw err;
    }
  }

  /**
   * Retrieves an active (non-deleted) CitizenProfile by ID.
   * @param {string} profileId
   * @param {{ actorId: string, role: string, subjectKey?: string }} actor
   */
  async function getCitizenProfileById(profileId, actor) {
    assertCitizenOrAdminActor(actor, 'citizen profile retrieval');
    const profile = await CitizenProfile.findOne({ _id: profileId, deletedAt: null }).lean();
    if (!profile) {
      throw new NotFoundError(`CitizenProfile not found: ${profileId}`);
    }
    assertProfileOwnership(profile, actor);
    return profile;
  }

  /**
   * Updates language, optional coarse location, or document possession status.
   * @param {string} profileId
   * @param {Record<string, any>} payload
   * @param {{ actorId: string, role: string, subjectKey?: string }} actor
   */
  async function updateCitizenPreferences(profileId, payload, actor) {
    assertCitizenOrAdminActor(actor, 'citizen preferences update');
    const profile = await CitizenProfile.findOne({ _id: profileId, deletedAt: null });
    if (!profile) {
      throw new NotFoundError(`CitizenProfile not found: ${profileId}`);
    }
    assertProfileOwnership(profile, actor);

    const now = new Date();
    if (payload.preferredLanguage !== undefined) {
      profile.preferredLanguage = payload.preferredLanguage;
    }
    if (payload.location !== undefined) {
      profile.location = payload.location
        ? {
            state: payload.location.state
              ? { ...payload.location.state, updatedAt: now }
              : null,
            district: payload.location.district
              ? { ...payload.location.district, updatedAt: now }
              : null
          }
        : null;
    }
    if (payload.documentPossession !== undefined) {
      profile.documentPossession = payload.documentPossession.map((d) => ({
        ...d,
        updatedAt: now
      }));
    }

    await profile.save();
    return profile.toObject();
  }

  /**
   * Records or updates an eligibility fact while preserving conflicting assertions
   * and preventing lower-authority sources from overwriting DOCUMENT_VERIFIED facts.
   * Enforces bounded assertionHistory (max 10) and rejects overflow without silently dropping conflict evidence.
   * @param {string} profileId
   * @param {Record<string, any>} incomingFact
   * @param {{ actorId: string, role: string, subjectKey?: string }} actor
   */
  async function upsertEligibilityFact(profileId, incomingFact, actor) {
    assertCitizenOrAdminActor(actor, 'eligibility fact assertion');
    const profile = await CitizenProfile.findOne({ _id: profileId, deletedAt: null });
    if (!profile) {
      throw new NotFoundError(`CitizenProfile not found: ${profileId}`);
    }
    assertProfileOwnership(profile, actor);

    const now = new Date();
    const normalizedPeriod = {
      periodType: 'OPEN_ENDED',
      periodCode: 'CURRENT',
      effectiveFrom: null,
      effectiveTo: null,
      ...(incomingFact.validityPeriod || {})
    };
    const normalizedIncoming = {
      ...incomingFact,
      validityPeriod: normalizedPeriod
    };
    const targetPeriodType = normalizedPeriod.periodType;
    const targetPeriodCode = normalizedPeriod.periodCode;

    const existingIdx = profile.eligibilityFacts.findIndex(
      (f) =>
        f.attributeKey === normalizedIncoming.attributeKey &&
        (f.validityPeriod?.periodType || 'OPEN_ENDED') === targetPeriodType &&
        (f.validityPeriod?.periodCode || 'CURRENT') === targetPeriodCode
    );

    if (existingIdx === -1) {
      if (profile.eligibilityFacts.length >= MAX_ELIGIBILITY_FACTS) {
        throw new ValidationError(
          `Maximum of ${MAX_ELIGIBILITY_FACTS} eligibility facts reached for CitizenProfile`
        );
      }
      profile.eligibilityFacts.push({
        ...normalizedIncoming,
        hasConflict: normalizedIncoming.verificationStatus === 'DISPUTED',
        discrepancyNote: null,
        assertionHistory: [],
        updatedAt: now
      });
      await profile.save();
      return profile.toObject();
    }

    const existing = profile.eligibilityFacts[existingIdx];
    const valuesMatch = JSON.stringify(existing.value) === JSON.stringify(normalizedIncoming.value);
    const existingRank = PROVENANCE_RANK[existing.provenance] ?? 0;
    const incomingRank = PROVENANCE_RANK[normalizedIncoming.provenance] ?? 0;

    if ((existing.assertionHistory?.length || 0) >= MAX_ASSERTION_HISTORY) {
      // Never silently discard conflicting or higher-authority assertions; reject explicitly with conflict preserved
      if (!valuesMatch && !existing.hasConflict) {
        existing.hasConflict = true;
        existing.verificationStatus = 'DISPUTED';
        existing.discrepancyNote =
          'Overflow assertion conflicted after reaching maximum assertionHistory capacity';
        existing.updatedAt = now;
        profile.markModified('eligibilityFacts');
        await profile.save();
      }
      throw new ConflictError(
        `Maximum assertionHistory (${MAX_ASSERTION_HISTORY}) reached for '${normalizedIncoming.attributeKey}'; existing assertions preserved without silent discard`,
        'ASSERTION_HISTORY_LIMIT_REACHED',
        {
          attributeKey: normalizedIncoming.attributeKey,
          incomingConflictsWithActive: !valuesMatch,
          incomingHigherAuthority: incomingRank > existingRank
        }
      );
    }

    if (incomingRank < existingRank) {
      existing.assertionHistory.push(
        toHistoryEntry(
          { ...normalizedIncoming, updatedAt: now },
          valuesMatch
            ? `Lower-authority ${normalizedIncoming.provenance} assertion corroborates active ${existing.provenance}`
            : `Conflicting ${normalizedIncoming.provenance} assertion preserved alongside active ${existing.provenance}`
        )
      );
      if (
        !valuesMatch &&
        existing.provenance === 'DOCUMENT_VERIFIED' &&
        normalizedIncoming.provenance === 'CITIZEN_REPORTED'
      ) {
        existing.verificationStatus = 'DISPUTED';
        existing.hasConflict = true;
        existing.discrepancyNote =
          'Citizen-reported value conflicts with document-verified evidence';
      }
      existing.updatedAt = now;
    } else if (incomingRank > existingRank) {
      existing.assertionHistory.push(
        toHistoryEntry(
          existing,
          valuesMatch
            ? `Superseded by corroborating ${normalizedIncoming.provenance}`
            : `Conflicting prior ${existing.provenance} assertion preserved`
        )
      );
      existing.value = normalizedIncoming.value;
      existing.provenance = normalizedIncoming.provenance;
      existing.confidence = normalizedIncoming.confidence ?? null;
      existing.sourceRef = normalizedIncoming.sourceRef ?? null;
      existing.validityPeriod = normalizedPeriod;
      if (
        !valuesMatch &&
        existingRank >= PROVENANCE_RANK.CITIZEN_REPORTED &&
        normalizedIncoming.provenance === 'DOCUMENT_VERIFIED'
      ) {
        existing.verificationStatus = 'DISPUTED';
        existing.hasConflict = true;
        existing.discrepancyNote =
          'Document-verified evidence conflicts with prior citizen-reported assertion';
      } else {
        existing.verificationStatus = normalizedIncoming.verificationStatus;
        existing.hasConflict = normalizedIncoming.verificationStatus === 'DISPUTED';
        existing.discrepancyNote = null;
      }
      existing.updatedAt = now;
    } else {
      existing.assertionHistory.push(
        toHistoryEntry(existing, `Updated by ${normalizedIncoming.provenance}`)
      );
      existing.value = normalizedIncoming.value;
      existing.verificationStatus = normalizedIncoming.verificationStatus;
      existing.confidence = normalizedIncoming.confidence ?? null;
      existing.sourceRef = normalizedIncoming.sourceRef ?? null;
      existing.validityPeriod = normalizedPeriod;
      existing.hasConflict = normalizedIncoming.verificationStatus === 'DISPUTED';
      existing.discrepancyNote = null;
      existing.updatedAt = now;
    }

    profile.markModified('eligibilityFacts');
    await profile.save();
    return profile.toObject();
  }

  /**
   * Privacy-safe erasure lifecycle across CitizenProfile and ALL CitizenNeedProfile statuses:
   * - DRAFT snapshots: hard-deleted immediately.
   * - ACTIVE / SUPERSEDED / ARCHIVED (non-anonymized) snapshots: explicitly transitioned
   *   via controlled PRIVACY_ERASURE_ANONYMIZE capability to ARCHIVED (isCurrentForPeriod: false,
   *   isAnonymized: true), stripping citizenProfileId, previousVersionId, sourceRef, conditions,
   *   supersessionReason, and categorical free text while retaining minimal non-identifying structural
   *   audit stubs under a 180-day TTL retention policy.
   * - CitizenProfile: PII/facts/location wiped, subjectKey tombstoned, deletedAt marked,
   *   and ephemeral sessions flagged for immediate TTL purge.
   *
   * Zero writes ever touch janaswara_analytical.
   * @param {string} profileId
   * @param {{ actorId: string, role: string, subjectKey?: string }} actor
   */
  async function eraseCitizenProfile(profileId, actor) {
    assertCitizenOrAdminActor(actor, 'citizen profile erasure');
    const profile = await CitizenProfile.findOne({ _id: profileId, deletedAt: null });
    if (!profile) {
      throw new NotFoundError(`CitizenProfile not found: ${profileId}`);
    }
    assertProfileOwnership(profile, actor);

    const now = new Date();
    const retentionExpiresAt = new Date(
      now.getTime() + ANONYMIZED_NEED_RETENTION_DAYS * 24 * 60 * 60 * 1000
    );

    // Step 1: Scrub CitizenProfile direct location/facts/documents first
    profile.location = null;
    profile.eligibilityFacts = [];
    profile.documentPossession = [];
    profile.preferredLanguage = 'en';
    await profile.save();

    // Step 2: Hard-delete unsubmitted DRAFT need snapshots
    const draftDeleteRes = await CitizenNeedProfile.deleteMany({
      citizenProfileId: profile._id,
      lifecycleStatus: 'DRAFT'
    });

    // Step 3: Anonymize locked snapshots (ACTIVE, SUPERSEDED, non-anonymized ARCHIVED)
    const lockedSnapshots = await CitizenNeedProfile.find({
      citizenProfileId: profile._id,
      lifecycleStatus: { $in: ['ACTIVE', 'SUPERSEDED', 'ARCHIVED'] },
      isAnonymized: false
    }).lean();

    let lockedSnapshotsAnonymizedCount = 0;
    for (const snap of lockedSnapshots) {
      const anonymizedItems = buildAnonymizedNeedItems(snap.needItems);
      const updated = await CitizenNeedProfile.findOneAndUpdate(
        {
          _id: snap._id,
          lifecycleStatus: { $in: ['ACTIVE', 'SUPERSEDED', 'ARCHIVED'] },
          isAnonymized: false
        },
        {
          $set: {
            citizenProfileId: null,
            previousVersionId: null,
            lifecycleStatus: 'ARCHIVED',
            isCurrentForPeriod: false,
            supersededAt: snap.supersededAt || now,
            supersessionReason: '[REDACTED_ON_ERASURE]',
            isAnonymized: true,
            anonymizedAt: now,
            retentionExpiresAt,
            needItems: anonymizedItems
          }
        },
        {
          new: true,
          runValidators: true,
          __transitionTicket: issueNeedProfileTransitionTicket(
            NEED_TRANSITION_KINDS.PRIVACY_ERASURE_ANONYMIZE
          )
        }
      ).lean();

      if (updated) {
        lockedSnapshotsAnonymizedCount += 1;
      }
    }

    // Step 4: Tombstone CitizenProfile (rotates subjectKey to break linkability with deleted profile)
    profile.deletedAt = now;
    profile.subjectKey = `erased_${crypto.randomUUID()}`;
    if (profile.sessionMode === 'ANONYMOUS_EPHEMERAL') {
      profile.expiresAt = now;
    }
    await profile.save();

    return {
      erased: true,
      profileId: profile._id.toString(),
      deletedAt: now,
      draftDeletedCount: draftDeleteRes?.deletedCount || 0,
      lockedSnapshotsAnonymizedCount,
      anonymizedRetentionDays: ANONYMIZED_NEED_RETENTION_DAYS
    };
  }

  /**
   * Creates a new DRAFT CitizenNeedProfile scoped to period identity:
   * (citizenProfileId + assessmentPeriod.periodType + assessmentPeriod.periodCode).
   * @param {string} profileId
   * @param {Record<string, any>} payload
   * @param {{ actorId: string, role: string, subjectKey?: string }} actor
   */
  async function createNeedProfile(profileId, payload, actor) {
    assertCitizenOrAdminActor(actor, 'need profile creation');
    const profile = await CitizenProfile.findOne({ _id: profileId, deletedAt: null }).lean();
    if (!profile) {
      throw new NotFoundError(`CitizenProfile not found: ${profileId}`);
    }
    assertProfileOwnership(profile, actor);

    const normalizedItems = await normalizeAndValidateNeedItems(payload.needItems);
    const { periodType, periodCode } = payload.assessmentPeriod;

    const latest = await CitizenNeedProfile.findOne({
      citizenProfileId: profile._id,
      'assessmentPeriod.periodType': periodType,
      'assessmentPeriod.periodCode': periodCode
    })
      .sort({ version: -1 })
      .select('version')
      .lean();

    const nextVersion = latest ? latest.version + 1 : 1;

    try {
      const created = await CitizenNeedProfile.create({
        citizenProfileId: profile._id,
        assessmentPeriod: payload.assessmentPeriod,
        version: nextVersion,
        lifecycleStatus: 'DRAFT',
        isCurrentForPeriod: false,
        previousVersionId: null,
        supersessionReason: null,
        needItems: normalizedItems
      });
      return created.toObject();
    } catch (err) {
      if (err?.code === 11000) {
        throw new ConflictError(
          `Concurrent version conflict creating CitizenNeedProfile v${nextVersion} for period ${periodType}:${periodCode}`,
          'DUPLICATE_NEED_VERSION'
        );
      }
      throw err;
    }
  }

  /**
   * Lists non-anonymized CitizenNeedProfiles for a CitizenProfile (current & historical).
   * @param {string} profileId
   * @param {{ periodType?: string, periodCode?: string, lifecycleStatus?: string, isCurrentForPeriod?: boolean }} filter
   * @param {{ actorId: string, role: string, subjectKey?: string }} actor
   */
  async function listNeedProfiles(profileId, filter = {}, actor) {
    assertCitizenOrAdminActor(actor, 'need profile listing');
    const profile = await CitizenProfile.findOne({ _id: profileId, deletedAt: null }).lean();
    if (!profile) {
      throw new NotFoundError(`CitizenProfile not found: ${profileId}`);
    }
    assertProfileOwnership(profile, actor);

    const query = { citizenProfileId: profile._id, isAnonymized: false };
    if (filter.periodType) {
      query['assessmentPeriod.periodType'] = filter.periodType;
    }
    if (filter.periodCode) {
      query['assessmentPeriod.periodCode'] = filter.periodCode;
    }
    if (filter.lifecycleStatus) {
      query.lifecycleStatus = filter.lifecycleStatus;
    }
    if (typeof filter.isCurrentForPeriod === 'boolean') {
      query.isCurrentForPeriod = filter.isCurrentForPeriod;
    }

    return CitizenNeedProfile.find(query)
      .sort({
        'assessmentPeriod.periodType': -1,
        'assessmentPeriod.periodCode': -1,
        version: -1
      })
      .lean();
  }

  /**
   * Retrieves a single non-anonymized CitizenNeedProfile belonging to a non-erased CitizenProfile.
   * @param {string} needProfileId
   * @param {{ actorId: string, role: string, subjectKey?: string }} actor
   */
  async function getNeedProfileById(needProfileId, actor) {
    assertCitizenOrAdminActor(actor, 'need profile retrieval');
    const needProfile = await CitizenNeedProfile.findById(needProfileId).lean();
    if (!needProfile || needProfile.isAnonymized || !needProfile.citizenProfileId) {
      throw new NotFoundError(`CitizenNeedProfile not found: ${needProfileId}`);
    }
    const profile = await CitizenProfile.findOne({
      _id: needProfile.citizenProfileId,
      deletedAt: null
    }).lean();
    if (!profile) {
      throw new NotFoundError(`Parent CitizenProfile not found or erased`);
    }
    assertProfileOwnership(profile, actor);
    return needProfile;
  }

  /**
   * Updates a CitizenNeedProfile ONLY while in DRAFT status.
   * @param {string} needProfileId
   * @param {Record<string, any>} payload
   * @param {{ actorId: string, role: string, subjectKey?: string }} actor
   */
  async function updateDraftNeedProfile(needProfileId, payload, actor) {
    assertCitizenOrAdminActor(actor, 'draft need profile update');
    const existing = await CitizenNeedProfile.findById(needProfileId).lean();
    if (!existing || existing.isAnonymized || !existing.citizenProfileId) {
      throw new NotFoundError(`CitizenNeedProfile not found: ${needProfileId}`);
    }
    const profile = await CitizenProfile.findOne({
      _id: existing.citizenProfileId,
      deletedAt: null
    }).lean();
    if (!profile) {
      throw new NotFoundError(`Parent CitizenProfile not found or erased`);
    }
    assertProfileOwnership(profile, actor);

    if (existing.lifecycleStatus !== 'DRAFT') {
      throw new ConflictError(
        `CitizenNeedProfile in status '${existing.lifecycleStatus}' is immutable; supersede instead`,
        'NEED_PROFILE_IMMUTABLE'
      );
    }

    const updateDoc = {};
    if (payload.assessmentPeriod) {
      updateDoc.assessmentPeriod = payload.assessmentPeriod;
    }
    if (payload.needItems) {
      updateDoc.needItems = await normalizeAndValidateNeedItems(payload.needItems);
    }

    try {
      const updated = await CitizenNeedProfile.findOneAndUpdate(
        { _id: needProfileId, lifecycleStatus: 'DRAFT', isAnonymized: false },
        { $set: updateDoc },
        { new: true, runValidators: true }
      ).lean();

      if (!updated) {
        throw new ConflictError(
          'CitizenNeedProfile could not be updated because its lifecycle status changed',
          'NEED_PROFILE_IMMUTABLE'
        );
      }
      return updated;
    } catch (err) {
      if (err?.code === 11000) {
        throw new ConflictError(
          'Draft update conflicts with an existing CitizenNeedProfile version for the target period',
          'DUPLICATE_NEED_VERSION'
        );
      }
      throw err;
    }
  }

  /**
   * Activates a DRAFT CitizenNeedProfile (DRAFT -> ACTIVE, isCurrentForPeriod: true).
   * Enforces at most one ACTIVE current profile per (citizenProfileId, periodType, periodCode).
   * @param {string} needProfileId
   * @param {{ actorId: string, role: string, subjectKey?: string }} actor
   */
  async function activateNeedProfile(needProfileId, actor) {
    assertCitizenOrAdminActor(actor, 'need profile activation');
    const existing = await CitizenNeedProfile.findById(needProfileId).lean();
    if (!existing || existing.isAnonymized || !existing.citizenProfileId) {
      throw new NotFoundError(`CitizenNeedProfile not found: ${needProfileId}`);
    }
    const profile = await CitizenProfile.findOne({
      _id: existing.citizenProfileId,
      deletedAt: null
    }).lean();
    if (!profile) {
      throw new NotFoundError(`Parent CitizenProfile not found or erased`);
    }
    assertProfileOwnership(profile, actor);

    if (existing.lifecycleStatus !== 'DRAFT') {
      throw new ConflictError(
        `Cannot activate CitizenNeedProfile from status '${existing.lifecycleStatus}'; must be DRAFT`,
        'INVALID_LIFECYCLE_TRANSITION'
      );
    }

    await normalizeAndValidateNeedItems(existing.needItems);

    try {
      const activated = await CitizenNeedProfile.findOneAndUpdate(
        { _id: needProfileId, lifecycleStatus: 'DRAFT', isAnonymized: false },
        {
          $set: {
            lifecycleStatus: 'ACTIVE',
            isCurrentForPeriod: true,
            lockedAt: new Date()
          }
        },
        {
          new: true,
          __transitionTicket: issueNeedProfileTransitionTicket(
            NEED_TRANSITION_KINDS.DRAFT_TO_ACTIVE
          )
        }
      ).lean();

      if (!activated) {
        throw new ConflictError(
          'CitizenNeedProfile was already activated or modified concurrently',
          'CONCURRENT_ACTIVATION_CONFLICT'
        );
      }
      return activated;
    } catch (err) {
      if (err?.code === 11000) {
        throw new ConflictError(
          `An ACTIVE CitizenNeedProfile already exists for period '${existing.assessmentPeriod.periodType}:${existing.assessmentPeriod.periodCode}'; use supersede instead`,
          'ACTIVE_NEED_PROFILE_EXISTS'
        );
      }
      throw err;
    }
  }

  /**
   * Controlled supersession: marks the current ACTIVE snapshot as SUPERSEDED
   * and atomically (when replica-set TX supported) or with compensating rollback (on standalone)
   * creates version + 1 as ACTIVE for the same period identity.
   * @param {string} activeNeedProfileId
   * @param {{ reason: string, assessmentPeriod?: Record<string, any>, needItems: Array<Record<string, any>> }} payload
   * @param {{ actorId: string, role: string, subjectKey?: string }} actor
   */
  async function supersedeNeedProfile(activeNeedProfileId, payload, actor) {
    assertCitizenOrAdminActor(actor, 'need profile supersession');
    const existing = await CitizenNeedProfile.findById(activeNeedProfileId).lean();
    if (!existing || existing.isAnonymized || !existing.citizenProfileId) {
      throw new NotFoundError(`CitizenNeedProfile not found: ${activeNeedProfileId}`);
    }
    const profile = await CitizenProfile.findOne({
      _id: existing.citizenProfileId,
      deletedAt: null
    }).lean();
    if (!profile) {
      throw new NotFoundError(`Parent CitizenProfile not found or erased`);
    }
    assertProfileOwnership(profile, actor);

    if (existing.lifecycleStatus !== 'ACTIVE' || !existing.isCurrentForPeriod) {
      throw new ConflictError(
        `Only the current ACTIVE CitizenNeedProfile can be superseded (current status: ${existing.lifecycleStatus})`,
        'INVALID_LIFECYCLE_TRANSITION'
      );
    }

    const targetPeriod = payload.assessmentPeriod || existing.assessmentPeriod;
    if (
      targetPeriod.periodType !== existing.assessmentPeriod.periodType ||
      targetPeriod.periodCode !== existing.assessmentPeriod.periodCode
    ) {
      throw new ValidationError(
        'Supersession cannot change assessmentPeriod.periodType or periodCode; create a new version for the other period instead'
      );
    }

    const normalizedItems = await normalizeAndValidateNeedItems(payload.needItems);
    const now = new Date();
    const txSupported = await supportsTransactions();

    async function executeSupersede(session) {
      const sessionOpt = session ? { session } : {};
      const superseded = await CitizenNeedProfile.findOneAndUpdate(
        {
          _id: existing._id,
          lifecycleStatus: 'ACTIVE',
          isCurrentForPeriod: true,
          isAnonymized: false
        },
        {
          $set: {
            lifecycleStatus: 'SUPERSEDED',
            isCurrentForPeriod: false,
            supersededAt: now,
            supersessionReason: payload.reason
          }
        },
        {
          new: true,
          __transitionTicket: issueNeedProfileTransitionTicket(
            NEED_TRANSITION_KINDS.ACTIVE_TO_SUPERSEDED
          ),
          ...sessionOpt
        }
      ).lean();

      if (!superseded) {
        throw new ConflictError(
          'CitizenNeedProfile was already superseded concurrently',
          'CONCURRENT_SUPERSESSION_CONFLICT'
        );
      }

      try {
        const latestForPeriod = await CitizenNeedProfile.findOne(
          {
            citizenProfileId: existing.citizenProfileId,
            'assessmentPeriod.periodType': targetPeriod.periodType,
            'assessmentPeriod.periodCode': targetPeriod.periodCode
          },
          'version',
          sessionOpt
        )
          .sort({ version: -1 })
          .lean();

        const nextVersion = latestForPeriod ? latestForPeriod.version + 1 : 1;

        const [newActive] = await CitizenNeedProfile.create(
          [
            {
              citizenProfileId: existing.citizenProfileId,
              assessmentPeriod: targetPeriod,
              version: nextVersion,
              lifecycleStatus: 'ACTIVE',
              isCurrentForPeriod: true,
              previousVersionId: existing._id,
              supersessionReason: null,
              needItems: normalizedItems,
              lockedAt: now
            }
          ],
          sessionOpt
        );

        return {
          supersededVersion: superseded,
          activeVersion: newActive.toObject(),
          usedTransaction: Boolean(session)
        };
      } catch (createErr) {
        // Standalone MongoDB compensating rollback when Write 2 fails after Write 1 succeeded
        if (!session) {
          let rolledBack = null;
          try {
            const successorExists = await CitizenNeedProfile.exists({
              citizenProfileId: existing.citizenProfileId,
              'assessmentPeriod.periodType': targetPeriod.periodType,
              'assessmentPeriod.periodCode': targetPeriod.periodCode,
              isCurrentForPeriod: true
            });
            if (!successorExists) {
              rolledBack = await CitizenNeedProfile.findOneAndUpdate(
                {
                  _id: existing._id,
                  lifecycleStatus: 'SUPERSEDED',
                  isCurrentForPeriod: false,
                  supersededAt: now,
                  isAnonymized: false
                },
                {
                  $set: {
                    lifecycleStatus: 'ACTIVE',
                    isCurrentForPeriod: true,
                    supersededAt: null,
                    supersessionReason: null
                  }
                },
                {
                  new: true,
                  __transitionTicket: issueNeedProfileTransitionTicket(
                    NEED_TRANSITION_KINDS.SUPERSEDED_TO_ACTIVE_RECOVERY
                  )
                }
              ).lean();
            }
          } catch (_rollbackErr) {
            throw new AppError(
              'Standalone supersession failed mid-flight and automatic rollback failed; run period reconciliation',
              500,
              'SUPERSESSION_RECONCILIATION_REQUIRED',
              { previousActiveId: existing._id.toString() }
            );
          }

          if (rolledBack) {
            throw new AppError(
              `Supersession write failed; compensating rollback restored previous ACTIVE v${rolledBack.version}`,
              createErr?.statusCode || 500,
              'SUPERSESSION_ROLLED_BACK',
              { restoredVersion: rolledBack.version }
            );
          }

          throw new AppError(
            'Standalone supersession left no current snapshot; run period reconciliation',
            500,
            'SUPERSESSION_RECONCILIATION_REQUIRED',
            { previousActiveId: existing._id.toString() }
          );
        }

        throw createErr;
      }
    }

    if (txSupported && typeof operationalConnection?.startSession === 'function') {
      const session = await operationalConnection.startSession();
      try {
        let result = null;
        await session.withTransaction(async () => {
          result = await executeSupersede(session);
        });
        return result;
      } finally {
        await session.endSession();
      }
    }

    return executeSupersede(null);
  }

  /**
   * Idempotent reconciliation helper for standalone MongoDB deployments:
   * If a crash or double failure during supersession left a period with a dangling
   * SUPERSEDED snapshot and zero ACTIVE current snapshot, restores the latest
   * non-anonymized SUPERSEDED snapshot to ACTIVE (isCurrentForPeriod: true).
   * @param {string} profileId
   * @param {{ periodType: string, periodCode: string }} periodIdentity
   * @param {{ actorId: string, role: string, subjectKey?: string }} actor
   */
  async function reconcilePeriodCurrentSnapshot(profileId, periodIdentity, actor) {
    assertCitizenOrAdminActor(actor, 'period snapshot reconciliation');
    const profile = await CitizenProfile.findOne({ _id: profileId, deletedAt: null }).lean();
    if (!profile) {
      throw new NotFoundError(`CitizenProfile not found: ${profileId}`);
    }
    assertProfileOwnership(profile, actor);

    const { periodType, periodCode } = periodIdentity;
    const snapshots = await CitizenNeedProfile.find({
      citizenProfileId: profile._id,
      'assessmentPeriod.periodType': periodType,
      'assessmentPeriod.periodCode': periodCode,
      isAnonymized: false
    })
      .sort({ version: -1 })
      .lean();

    const currentActive = snapshots.find(
      (s) => s.lifecycleStatus === 'ACTIVE' && s.isCurrentForPeriod
    );
    if (currentActive) {
      return {
        reconciled: false,
        currentSnapshot: currentActive
      };
    }

    const latestSuperseded = snapshots.find((s) => s.lifecycleStatus === 'SUPERSEDED');
    if (!latestSuperseded) {
      return {
        reconciled: false,
        currentSnapshot: null
      };
    }

    const restored = await CitizenNeedProfile.findOneAndUpdate(
      {
        _id: latestSuperseded._id,
        lifecycleStatus: 'SUPERSEDED',
        isCurrentForPeriod: false,
        isAnonymized: false
      },
      {
        $set: {
          lifecycleStatus: 'ACTIVE',
          isCurrentForPeriod: true,
          supersededAt: null,
          supersessionReason: null
        }
      },
      {
        new: true,
        __transitionTicket: issueNeedProfileTransitionTicket(
          NEED_TRANSITION_KINDS.SUPERSEDED_TO_ACTIVE_RECOVERY
        )
      }
    ).lean();

    return {
      reconciled: Boolean(restored),
      restoredVersion: restored?.version ?? null,
      currentSnapshot: restored
    };
  }

  return Object.freeze({
    createCitizenProfile,
    getCitizenProfileById,
    updateCitizenPreferences,
    upsertEligibilityFact,
    eraseCitizenProfile,
    createNeedProfile,
    listNeedProfiles,
    getNeedProfileById,
    updateDraftNeedProfile,
    activateNeedProfile,
    supersedeNeedProfile,
    reconcilePeriodCurrentSnapshot
  });
}
