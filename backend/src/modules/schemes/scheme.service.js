import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError
} from '../../utils/errors.js';
import {
  CURATOR_OR_ADMIN_ROLES,
  REVIEWER_OR_ADMIN_ROLES
} from '../../middleware/requirePrivilegedRole.js';
import {
  checkAttributeKeyConsistency,
  eligibilityAstSchema
} from './scheme.schema.js';

/**
 * Ensures an actor holds one of the expected roles.
 * @param {{ actorId?: string, role?: string } | null | undefined} actor
 * @param {readonly string[]} allowedRoles
 * @param {string} contextLabel
 */
function assertActorRole(actor, allowedRoles, contextLabel) {
  if (!actor || typeof actor.actorId !== 'string' || !actor.actorId.trim()) {
    throw new UnauthorizedError(`Authenticated actor is required for ${contextLabel}`);
  }
  if (!allowedRoles.includes(actor.role)) {
    throw new ForbiddenError(`Insufficient role for ${contextLabel}`);
  }
}

/**
 * Creates the controlled Scheme, SchemeVersion, and SchemeSource service.
 * @param {{
 *   NeedComponent: import('mongoose').Model,
 *   Scheme: import('mongoose').Model,
 *   SchemeVersion: import('mongoose').Model,
 *   SchemeSource: import('mongoose').Model,
 *   operationalConnection: import('mongoose').Connection,
 *   supportsTransactions?: () => Promise<boolean>
 * }} deps
 */
export function createSchemeService({
  NeedComponent,
  Scheme,
  SchemeVersion,
  SchemeSource,
  operationalConnection,
  supportsTransactions = async () => false
}) {
  /**
   * Validates that every benefit references an existing, active NeedComponent
   * and matches its canonical benefitType.
   * @param {Array<{ componentCode: string, benefitKind: string }>} benefits
   */
  async function assertValidBenefitComponents(benefits) {
    const codes = [...new Set(benefits.map((b) => b.componentCode))];
    const components = await NeedComponent.find({ code: { $in: codes } }).lean();
    const byCode = new Map(components.map((c) => [c.code, c]));

    for (const benefit of benefits) {
      const comp = byCode.get(benefit.componentCode);
      if (!comp) {
        throw new ValidationError(`Referenced NeedComponent does not exist: ${benefit.componentCode}`);
      }
      if (!comp.isActive) {
        throw new ValidationError(`Referenced NeedComponent is inactive: ${benefit.componentCode}`);
      }
      if (comp.benefitType !== benefit.benefitKind) {
        throw new ValidationError(
          `Benefit kind ${benefit.benefitKind} does not match NeedComponent ${benefit.componentCode} (${comp.benefitType})`
        );
      }
    }
  }

  /**
   * Validates AST syntax/depth and exact parity with declared requiredAttributeKeys.
   * @param {unknown} ast
   * @param {string[]} requiredAttributeKeys
   */
  function assertValidAstAndAttributes(ast, requiredAttributeKeys) {
    const astCheck = eligibilityAstSchema.safeParse(ast);
    if (!astCheck.success) {
      throw new ValidationError(
        `Invalid eligibilityConditions AST: ${astCheck.error.issues[0]?.message || 'Malformed AST'}`
      );
    }
    const parity = checkAttributeKeyConsistency(ast, requiredAttributeKeys);
    if (!parity.valid) {
      throw new ValidationError(
        `requiredAttributeKeys must match eligibilityConditions attributes (missing: [${parity.missingInDeclared.join(', ')}], extra: [${parity.extraInDeclared.join(', ')}])`
      );
    }
  }

  /**
   * Creates a new Scheme master record (KB_CURATOR or ADMIN).
   * @param {Record<string, unknown>} payload
   * @param {{ actorId: string, role: string }} actor
   */
  async function createScheme(payload, actor) {
    assertActorRole(actor, CURATOR_OR_ADMIN_ROLES, 'scheme creation');
    try {
      const created = await Scheme.create(payload);
      return created.toObject();
    } catch (err) {
      if (err?.code === 11000) {
        throw new ConflictError(
          `Scheme code already exists: ${payload.schemeCode}`,
          'DUPLICATE_SCHEME_CODE'
        );
      }
      throw err;
    }
  }

  /**
   * Lists schemes filtered by optional jurisdiction, category, or isActive.
   * @param {{ jurisdiction?: string, category?: string, isActive?: boolean }} [filter={}]
   */
  async function listSchemes(filter = {}) {
    const query = {};
    if (filter.jurisdiction) {
      query.jurisdiction = filter.jurisdiction;
    }
    if (filter.category) {
      query.category = filter.category;
    }
    if (typeof filter.isActive === 'boolean') {
      query.isActive = filter.isActive;
    }
    return Scheme.find(query).sort({ schemeCode: 1 }).lean();
  }

  /**
   * Retrieves a single Scheme by its ObjectId, populating currentPublishedVersionId if present.
   * @param {string} schemeId
   */
  async function getSchemeById(schemeId) {
    const scheme = await Scheme.findById(schemeId)
      .populate('currentPublishedVersionId')
      .lean();
    if (!scheme) {
      throw new NotFoundError(`Scheme not found: ${schemeId}`);
    }
    return scheme;
  }

  /**
   * Creates a new SchemeVersion in DRAFT status (KB_CURATOR or ADMIN).
   * @param {string} schemeId
   * @param {Record<string, unknown>} payload
   * @param {{ actorId: string, role: string }} actor
   */
  async function createVersion(schemeId, payload, actor) {
    assertActorRole(actor, CURATOR_OR_ADMIN_ROLES, 'scheme version creation');
    const scheme = await Scheme.findById(schemeId).lean();
    if (!scheme) {
      throw new NotFoundError(`Scheme not found: ${schemeId}`);
    }

    await assertValidBenefitComponents(payload.benefits);
    assertValidAstAndAttributes(payload.eligibilityConditions, payload.requiredAttributeKeys);

    let targetVersion = payload.version;
    if (targetVersion === undefined) {
      const latest = await SchemeVersion.findOne({ schemeId: scheme._id })
        .sort({ version: -1 })
        .select('version')
        .lean();
      targetVersion = latest ? latest.version + 1 : 1;
    }

    try {
      const created = await SchemeVersion.create({
        ...payload,
        schemeId: scheme._id,
        schemeCode: scheme.schemeCode,
        version: targetVersion,
        lifecycleStatus: 'DRAFT',
        sourceIds: []
      });
      return created.toObject();
    } catch (err) {
      if (err?.code === 11000) {
        throw new ConflictError(
          `Version ${targetVersion} already exists for scheme ${scheme.schemeCode}`,
          'DUPLICATE_SCHEME_VERSION'
        );
      }
      throw err;
    }
  }

  /**
   * Lists all versions (including historical published versions) for a Scheme.
   * @param {string} schemeId
   */
  async function listVersionsForScheme(schemeId) {
    const schemeExists = await Scheme.exists({ _id: schemeId });
    if (!schemeExists) {
      throw new NotFoundError(`Scheme not found: ${schemeId}`);
    }
    return SchemeVersion.find({ schemeId }).sort({ version: -1 }).lean();
  }

  /**
   * Retrieves a single SchemeVersion by ID.
   * @param {string} versionId
   */
  async function getVersionById(versionId) {
    const version = await SchemeVersion.findById(versionId).lean();
    if (!version) {
      throw new NotFoundError(`SchemeVersion not found: ${versionId}`);
    }
    return version;
  }

  /**
   * Updates mutable fields of a SchemeVersion ONLY while in DRAFT status (KB_CURATOR or ADMIN).
   * @param {string} versionId
   * @param {Record<string, unknown>} payload
   * @param {{ actorId: string, role: string }} actor
   */
  async function updateDraftVersion(versionId, payload, actor) {
    assertActorRole(actor, CURATOR_OR_ADMIN_ROLES, 'draft version update');
    const existing = await SchemeVersion.findById(versionId).lean();
    if (!existing) {
      throw new NotFoundError(`SchemeVersion not found: ${versionId}`);
    }
    if (existing.lifecycleStatus === 'PUBLISHED') {
      throw new ConflictError(
        'Published SchemeVersion records are immutable and cannot be modified',
        'PUBLISHED_VERSION_IMMUTABLE'
      );
    }
    if (existing.lifecycleStatus === 'UNDER_REVIEW') {
      throw new ConflictError(
        'Submitted SchemeVersion records cannot be modified while UNDER_REVIEW; return to DRAFT first',
        'VERSION_UNDER_REVIEW'
      );
    }

    const effectiveFrom = payload.effectiveFrom ?? existing.effectiveFrom;
    const effectiveTo =
      payload.effectiveTo !== undefined ? payload.effectiveTo : existing.effectiveTo;
    if (effectiveTo && effectiveTo <= effectiveFrom) {
      throw new ValidationError('effectiveTo must be strictly after effectiveFrom');
    }

    const mergedAst = payload.eligibilityConditions ?? existing.eligibilityConditions;
    const mergedAttrKeys = payload.requiredAttributeKeys ?? existing.requiredAttributeKeys;
    assertValidAstAndAttributes(mergedAst, mergedAttrKeys);

    if (payload.benefits) {
      await assertValidBenefitComponents(payload.benefits);
    }

    const updated = await SchemeVersion.findOneAndUpdate(
      { _id: versionId, lifecycleStatus: 'DRAFT' },
      { $set: payload },
      { new: true, runValidators: true }
    ).lean();

    if (!updated) {
      throw new ConflictError(
        'SchemeVersion could not be updated because its lifecycle status changed',
        'INVALID_LIFECYCLE_TRANSITION'
      );
    }
    return updated;
  }

  /**
   * Explicitly blocks deletion of PUBLISHED or UNDER_REVIEW versions.
   * Only unsubmitted DRAFT versions can be removed by a curator/admin.
   * @param {string} versionId
   * @param {{ actorId: string, role: string }} actor
   */
  async function deleteVersion(versionId, actor) {
    assertActorRole(actor, CURATOR_OR_ADMIN_ROLES, 'draft version deletion');
    const existing = await SchemeVersion.findById(versionId).lean();
    if (!existing) {
      throw new NotFoundError(`SchemeVersion not found: ${versionId}`);
    }
    if (existing.lifecycleStatus === 'PUBLISHED') {
      throw new ConflictError(
        'Published SchemeVersion records are immutable and cannot be deleted',
        'PUBLISHED_VERSION_IMMUTABLE'
      );
    }
    if (existing.lifecycleStatus === 'UNDER_REVIEW') {
      throw new ConflictError(
        'Submitted SchemeVersion records cannot be deleted while UNDER_REVIEW',
        'VERSION_UNDER_REVIEW'
      );
    }

    await SchemeSource.deleteMany({ schemeVersionId: versionId });
    await SchemeVersion.deleteOne({ _id: versionId, lifecycleStatus: 'DRAFT' });
    return { deleted: true, versionId };
  }

  /**
   * Attaches a SchemeSource (initial status: PENDING) to a DRAFT SchemeVersion (KB_CURATOR or ADMIN).
   * @param {string} schemeId
   * @param {string} versionId
   * @param {Record<string, unknown>} payload
   * @param {{ actorId: string, role: string }} actor
   */
  async function attachSource(schemeId, versionId, payload, actor) {
    assertActorRole(actor, CURATOR_OR_ADMIN_ROLES, 'source attachment');
    const version = await SchemeVersion.findOne({ _id: versionId, schemeId }).lean();
    if (!version) {
      throw new NotFoundError(`SchemeVersion ${versionId} not found for scheme ${schemeId}`);
    }
    if (version.lifecycleStatus === 'PUBLISHED') {
      throw new ConflictError(
        'Cannot attach sources to an already published SchemeVersion',
        'PUBLISHED_VERSION_IMMUTABLE'
      );
    }
    if (version.lifecycleStatus === 'UNDER_REVIEW') {
      throw new ConflictError(
        'Cannot attach sources while SchemeVersion is UNDER_REVIEW; return to DRAFT first',
        'VERSION_UNDER_REVIEW'
      );
    }

    const createdSource = await SchemeSource.create({
      ...payload,
      schemeId: version.schemeId,
      schemeVersionId: version._id,
      attachedBy: actor.actorId,
      verificationStatus: 'PENDING',
      verifiedAt: null,
      verifiedBy: null,
      isSuperseded: false
    });

    const updatedVersion = await SchemeVersion.findOneAndUpdate(
      { _id: version._id, lifecycleStatus: 'DRAFT' },
      { $addToSet: { sourceIds: createdSource._id } },
      { new: true }
    ).lean();

    if (!updatedVersion) {
      await SchemeSource.deleteOne({ _id: createdSource._id });
      throw new ConflictError(
        'SchemeVersion left DRAFT status while attaching source',
        'INVALID_LIFECYCLE_TRANSITION'
      );
    }

    return createdSource.toObject();
  }

  /**
   * Lists all SchemeSource records attached to a specific SchemeVersion.
   * @param {string} schemeId
   * @param {string} versionId
   */
  async function listSourcesForVersion(schemeId, versionId) {
    const versionExists = await SchemeVersion.exists({ _id: versionId, schemeId });
    if (!versionExists) {
      throw new NotFoundError(`SchemeVersion ${versionId} not found for scheme ${schemeId}`);
    }
    return SchemeSource.find({ schemeId, schemeVersionId: versionId })
      .sort({ createdAt: 1 })
      .lean();
  }

  /**
   * Verifies or rejects a PENDING/REJECTED SchemeSource while parent SchemeVersion is DRAFT.
   * Restricted to KB_REVIEWER or ADMIN, and prevents self-verification by the source attacher.
   * @param {string} sourceId
   * @param {{ verificationStatus: 'VERIFIED' | 'REJECTED', verificationNotes?: string }} payload
   * @param {{ actorId: string, role: string }} actor
   */
  async function verifySource(sourceId, payload, actor) {
    assertActorRole(actor, REVIEWER_OR_ADMIN_ROLES, 'source verification');
    const source = await SchemeSource.findById(sourceId).lean();
    if (!source) {
      throw new NotFoundError(`SchemeSource not found: ${sourceId}`);
    }

    if (source.attachedBy && source.attachedBy === actor.actorId) {
      throw new ForbiddenError(
        'Reviewer cannot verify a source that they attached themselves'
      );
    }

    const version = await SchemeVersion.findById(source.schemeVersionId).lean();
    if (!version) {
      throw new NotFoundError(`Parent SchemeVersion not found: ${source.schemeVersionId}`);
    }
    if (version.lifecycleStatus === 'PUBLISHED') {
      throw new ConflictError(
        'Sources for a published SchemeVersion cannot be modified',
        'PUBLISHED_VERSION_IMMUTABLE'
      );
    }
    if (version.lifecycleStatus === 'UNDER_REVIEW') {
      throw new ConflictError(
        'Source verification status cannot be changed while parent SchemeVersion is UNDER_REVIEW; return to DRAFT first',
        'VERSION_UNDER_REVIEW'
      );
    }
    if (source.isSuperseded) {
      throw new ConflictError(
        'Superseded SchemeSource records cannot be modified',
        'SOURCE_IMMUTABLE'
      );
    }
    if (source.verificationStatus === 'VERIFIED') {
      throw new ConflictError(
        'Verified SchemeSource records are immutable; use controlled supersession to replace evidence',
        'SOURCE_IMMUTABLE'
      );
    }

    const updated = await SchemeSource.findOneAndUpdate(
      { _id: sourceId, verificationStatus: { $ne: 'VERIFIED' }, isSuperseded: false },
      {
        $set: {
          verificationStatus: payload.verificationStatus,
          verificationNotes: payload.verificationNotes ?? null,
          verifiedAt: new Date(),
          verifiedBy: actor.actorId
        }
      },
      { new: true, runValidators: true }
    ).lean();

    if (!updated) {
      throw new ConflictError(
        'SchemeSource verification state changed concurrently',
        'SOURCE_IMMUTABLE'
      );
    }

    return updated;
  }

  /**
   * Controlled supersession workflow: preserves a VERIFIED/REJECTED/PENDING source
   * intact for audit history, marks it superseded, and creates a new PENDING replacement source
   * attached to the same DRAFT SchemeVersion.
   * @param {string} sourceId
   * @param {{ reason: string, replacement: Record<string, unknown> }} payload
   * @param {{ actorId: string, role: string }} actor
   */
  async function supersedeSource(sourceId, payload, actor) {
    assertActorRole(actor, CURATOR_OR_ADMIN_ROLES, 'source supersession');
    const original = await SchemeSource.findById(sourceId).lean();
    if (!original) {
      throw new NotFoundError(`SchemeSource not found: ${sourceId}`);
    }
    if (original.isSuperseded) {
      throw new ConflictError(
        'SchemeSource has already been superseded',
        'SOURCE_ALREADY_SUPERSEDED'
      );
    }

    const version = await SchemeVersion.findById(original.schemeVersionId).lean();
    if (!version) {
      throw new NotFoundError(`Parent SchemeVersion not found: ${original.schemeVersionId}`);
    }
    if (version.lifecycleStatus === 'PUBLISHED') {
      throw new ConflictError(
        'Sources linked to a published SchemeVersion cannot be superseded',
        'PUBLISHED_VERSION_IMMUTABLE'
      );
    }
    if (version.lifecycleStatus === 'UNDER_REVIEW') {
      throw new ConflictError(
        'Sources cannot be superseded while parent SchemeVersion is UNDER_REVIEW; return to DRAFT first',
        'VERSION_UNDER_REVIEW'
      );
    }

    const replacementSource = await SchemeSource.create({
      ...payload.replacement,
      schemeId: version.schemeId,
      schemeVersionId: version._id,
      attachedBy: actor.actorId,
      verificationStatus: 'PENDING',
      verifiedAt: null,
      verifiedBy: null,
      isSuperseded: false,
      supersedesSourceId: original._id
    });

    const supersededOriginal = await SchemeSource.findOneAndUpdate(
      { _id: original._id, isSuperseded: false },
      {
        $set: {
          isSuperseded: true,
          supersededBySourceId: replacementSource._id,
          supersessionReason: payload.reason,
          supersededAt: new Date(),
          supersededBy: actor.actorId
        }
      },
      { new: true, __allowSupersede: true }
    ).lean();

    if (!supersededOriginal) {
      await SchemeSource.deleteOne({ _id: replacementSource._id });
      throw new ConflictError(
        'SchemeSource was superseded concurrently',
        'SOURCE_ALREADY_SUPERSEDED'
      );
    }

    await SchemeVersion.findOneAndUpdate(
      { _id: version._id, lifecycleStatus: 'DRAFT' },
      { $addToSet: { sourceIds: replacementSource._id } },
      { new: true }
    );

    return {
      supersededSource: supersededOriginal,
      replacementSource: replacementSource.toObject()
    };
  }

  /**
   * Submits a DRAFT SchemeVersion for review (DRAFT -> UNDER_REVIEW) (KB_CURATOR or ADMIN).
   * @param {string} versionId
   * @param {{ notes?: string }} payload
   * @param {{ actorId: string, role: string }} actor
   */
  async function submitForReview(versionId, payload, actor) {
    assertActorRole(actor, CURATOR_OR_ADMIN_ROLES, 'version submission');
    const existing = await SchemeVersion.findById(versionId).lean();
    if (!existing) {
      throw new NotFoundError(`SchemeVersion not found: ${versionId}`);
    }
    if (existing.lifecycleStatus !== 'DRAFT') {
      throw new ConflictError(
        `Cannot submit SchemeVersion from status ${existing.lifecycleStatus}; must be DRAFT`,
        'INVALID_LIFECYCLE_TRANSITION'
      );
    }

    await assertValidBenefitComponents(existing.benefits);
    assertValidAstAndAttributes(existing.eligibilityConditions, existing.requiredAttributeKeys);

    const activeAttachedSourceCount = await SchemeSource.countDocuments({
      _id: { $in: existing.sourceIds },
      schemeId: existing.schemeId,
      schemeVersionId: existing._id,
      isSuperseded: false
    });
    if (activeAttachedSourceCount < 1) {
      throw new ConflictError(
        'At least one active (non-superseded) SchemeSource must be attached before submitting for review',
        'MISSING_SUPPORTING_SOURCE'
      );
    }

    const updated = await SchemeVersion.findOneAndUpdate(
      { _id: versionId, lifecycleStatus: 'DRAFT' },
      {
        $set: {
          lifecycleStatus: 'UNDER_REVIEW',
          submittedAt: new Date(),
          submittedBy: actor.actorId,
          ...(payload?.notes ? { reviewNotes: payload.notes } : {})
        }
      },
      { new: true, __allowLifecycleTransition: true }
    ).lean();

    if (!updated) {
      throw new ConflictError(
        'SchemeVersion lifecycle state changed concurrently during submission',
        'INVALID_LIFECYCLE_TRANSITION'
      );
    }
    return updated;
  }

  /**
   * Returns an UNDER_REVIEW SchemeVersion back to DRAFT (UNDER_REVIEW -> DRAFT) (KB_REVIEWER or ADMIN).
   * Enforces separation of duties: reviewer cannot be the same actor who submitted the version.
   * @param {string} versionId
   * @param {{ reviewNotes?: string }} payload
   * @param {{ actorId: string, role: string }} actor
   */
  async function returnToDraft(versionId, payload, actor) {
    assertActorRole(actor, REVIEWER_OR_ADMIN_ROLES, 'returning version to draft');
    const existing = await SchemeVersion.findById(versionId).lean();
    if (!existing) {
      throw new NotFoundError(`SchemeVersion not found: ${versionId}`);
    }
    if (existing.lifecycleStatus !== 'UNDER_REVIEW') {
      throw new ConflictError(
        `Cannot return SchemeVersion to DRAFT from status ${existing.lifecycleStatus}; must be UNDER_REVIEW`,
        'INVALID_LIFECYCLE_TRANSITION'
      );
    }
    if (existing.submittedBy && existing.submittedBy === actor.actorId) {
      throw new ForbiddenError(
        'Reviewer cannot review a SchemeVersion that they submitted themselves'
      );
    }

    const updated = await SchemeVersion.findOneAndUpdate(
      { _id: versionId, lifecycleStatus: 'UNDER_REVIEW' },
      {
        $set: {
          lifecycleStatus: 'DRAFT',
          reviewedAt: new Date(),
          reviewedBy: actor.actorId,
          ...(payload?.reviewNotes ? { reviewNotes: payload.reviewNotes } : {})
        }
      },
      { new: true, __allowLifecycleTransition: true }
    ).lean();

    if (!updated) {
      throw new ConflictError(
        'SchemeVersion lifecycle state changed concurrently',
        'INVALID_LIFECYCLE_TRANSITION'
      );
    }
    return updated;
  }

  /**
   * Publishes an UNDER_REVIEW SchemeVersion (UNDER_REVIEW -> PUBLISHED) (KB_REVIEWER or ADMIN).
   * Enforces separation of duties (submittedBy !== publishedBy), verified active sources,
   * checked pointer updates, and optional replica-set transaction wrapping.
   * @param {string} versionId
   * @param {{ reviewNotes?: string }} payload
   * @param {{ actorId: string, role: string }} actor
   */
  async function publishVersion(versionId, payload, actor) {
    assertActorRole(actor, REVIEWER_OR_ADMIN_ROLES, 'version publication');
    const existing = await SchemeVersion.findById(versionId).lean();
    if (!existing) {
      throw new NotFoundError(`SchemeVersion not found: ${versionId}`);
    }
    if (existing.lifecycleStatus !== 'UNDER_REVIEW') {
      throw new ConflictError(
        `Cannot publish SchemeVersion from status ${existing.lifecycleStatus}; must be UNDER_REVIEW`,
        'INVALID_LIFECYCLE_TRANSITION'
      );
    }
    if (existing.submittedBy && existing.submittedBy === actor.actorId) {
      throw new ForbiddenError(
        'Publisher cannot publish a SchemeVersion that they submitted themselves'
      );
    }

    await assertValidBenefitComponents(existing.benefits);
    assertValidAstAndAttributes(existing.eligibilityConditions, existing.requiredAttributeKeys);

    const verifiedCount = await SchemeSource.countDocuments({
      _id: { $in: existing.sourceIds },
      schemeId: existing.schemeId,
      schemeVersionId: existing._id,
      verificationStatus: 'VERIFIED',
      isSuperseded: false
    });
    if (verifiedCount < 1) {
      throw new ConflictError(
        'Publication requires at least one VERIFIED, non-superseded SchemeSource linked to this SchemeVersion',
        'UNVERIFIED_EVIDENCE'
      );
    }

    const parentSchemeExists = await Scheme.exists({ _id: existing.schemeId });
    if (!parentSchemeExists) {
      throw new NotFoundError(`Parent Scheme not found for version ${versionId}`);
    }

    const now = new Date();
    const txSupported = await supportsTransactions();

    /**
     * @param {import('mongoose').ClientSession | null} session
     */
    async function executeAtomicPublish(session) {
      const sessionOpt = session ? { session } : {};
      const published = await SchemeVersion.findOneAndUpdate(
        { _id: existing._id, lifecycleStatus: 'UNDER_REVIEW' },
        {
          $set: {
            lifecycleStatus: 'PUBLISHED',
            publishedAt: now,
            publishedBy: actor.actorId,
            reviewedAt: now,
            reviewedBy: actor.actorId,
            ...(payload?.reviewNotes ? { reviewNotes: payload.reviewNotes } : {})
          }
        },
        { new: true, __allowLifecycleTransition: true, ...sessionOpt }
      ).lean();

      if (!published) {
        throw new ConflictError(
          'SchemeVersion was already published or modified concurrently',
          'CONCURRENT_PUBLICATION_CONFLICT'
        );
      }

      const pointerUpdate = await Scheme.findOneAndUpdate(
        {
          _id: existing.schemeId,
          $or: [
            { currentPublishedVersion: null },
            { currentPublishedVersion: { $lt: published.version } }
          ]
        },
        {
          $set: {
            currentPublishedVersion: published.version,
            currentPublishedVersionId: published._id
          }
        },
        { new: true, ...sessionOpt }
      ).lean();

      if (!pointerUpdate) {
        const currentScheme = await Scheme.findById(
          existing.schemeId,
          'currentPublishedVersion currentPublishedVersionId',
          sessionOpt
        ).lean();

        if (!currentScheme || currentScheme.currentPublishedVersion === null || currentScheme.currentPublishedVersion < published.version) {
          throw new AppError(
            'SchemeVersion transitioned to PUBLISHED, but updating Scheme.currentPublishedVersion failed; reconciliation is required',
            500,
            'PUBLICATION_POINTER_UPDATE_FAILED',
            {
              schemeId: existing.schemeId.toString(),
              versionId: published._id.toString(),
              publishedVersion: published.version,
              requiresReconciliation: true
            }
          );
        }
      }

      return published;
    }

    if (txSupported && typeof operationalConnection?.startSession === 'function') {
      const session = await operationalConnection.startSession();
      try {
        let publishedDoc = null;
        await session.withTransaction(async () => {
          publishedDoc = await executeAtomicPublish(session);
        });
        return { version: publishedDoc, usedTransaction: true };
      } finally {
        await session.endSession();
      }
    }

    const publishedDoc = await executeAtomicPublish(null);
    return { version: publishedDoc, usedTransaction: false };
  }

  /**
   * Reconciles a Scheme's currentPublishedVersion pointer against the highest PUBLISHED
   * SchemeVersion in the database (idempotent recovery for standalone crash/partial-write scenarios).
   * @param {string} schemeId
   * @param {{ actorId: string, role: string }} actor
   */
  async function reconcileSchemePublishedPointer(schemeId, actor) {
    assertActorRole(actor, REVIEWER_OR_ADMIN_ROLES, 'published pointer reconciliation');
    const scheme = await Scheme.findById(schemeId).lean();
    if (!scheme) {
      throw new NotFoundError(`Scheme not found: ${schemeId}`);
    }

    const highestPublished = await SchemeVersion.findOne({
      schemeId: scheme._id,
      lifecycleStatus: 'PUBLISHED'
    })
      .sort({ version: -1 })
      .lean();

    if (!highestPublished) {
      return {
        reconciled: false,
        schemeId: scheme._id.toString(),
        currentPublishedVersion: scheme.currentPublishedVersion
      };
    }

    const isStale =
      scheme.currentPublishedVersion === null ||
      scheme.currentPublishedVersion < highestPublished.version ||
      String(scheme.currentPublishedVersionId) !== String(highestPublished._id);

    if (!isStale) {
      return {
        reconciled: false,
        schemeId: scheme._id.toString(),
        currentPublishedVersion: scheme.currentPublishedVersion
      };
    }

    const updatedScheme = await Scheme.findOneAndUpdate(
      {
        _id: scheme._id,
        $or: [
          { currentPublishedVersion: null },
          { currentPublishedVersion: { $lt: highestPublished.version } },
          {
            currentPublishedVersion: highestPublished.version,
            currentPublishedVersionId: { $ne: highestPublished._id }
          }
        ]
      },
      {
        $set: {
          currentPublishedVersion: highestPublished.version,
          currentPublishedVersionId: highestPublished._id
        }
      },
      { new: true }
    ).lean();

    return {
      reconciled: Boolean(updatedScheme),
      schemeId: scheme._id.toString(),
      previousPublishedVersion: scheme.currentPublishedVersion,
      currentPublishedVersion: updatedScheme?.currentPublishedVersion ?? highestPublished.version,
      currentPublishedVersionId:
        updatedScheme?.currentPublishedVersionId?.toString() ?? highestPublished._id.toString()
    };
  }

  /**
   * Executes a controlled review decision (PUBLISH or RETURN_TO_DRAFT).
   * @param {string} versionId
   * @param {{ decision: 'PUBLISH' | 'RETURN_TO_DRAFT', reviewNotes?: string }} payload
   * @param {{ actorId: string, role: string }} actor
   */
  async function applyReviewDecision(versionId, payload, actor) {
    if (payload.decision === 'PUBLISH') {
      return publishVersion(versionId, { reviewNotes: payload.reviewNotes }, actor);
    }
    return {
      version: await returnToDraft(versionId, { reviewNotes: payload.reviewNotes }, actor),
      usedTransaction: false
    };
  }

  return Object.freeze({
    createScheme,
    listSchemes,
    getSchemeById,
    createVersion,
    listVersionsForScheme,
    getVersionById,
    updateDraftVersion,
    deleteVersion,
    attachSource,
    listSourcesForVersion,
    verifySource,
    supersedeSource,
    submitForReview,
    returnToDraft,
    publishVersion,
    reconcileSchemePublishedPointer,
    applyReviewDecision
  });
}
