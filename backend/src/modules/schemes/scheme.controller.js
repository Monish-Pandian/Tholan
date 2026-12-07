import { asyncHandler } from '../../utils/asyncHandler.js';

/**
 * Creates HTTP controller handlers for Scheme, SchemeVersion, and SchemeSource routes.
 * @param {{ schemeService: ReturnType<import('./scheme.service.js').createSchemeService> }} deps
 */
export function createSchemeController({ schemeService }) {
  const createScheme = asyncHandler(async (req, res) => {
    const scheme = await schemeService.createScheme(req.body, req.user);
    res.status(201).json({ data: scheme });
  });

  const listSchemes = asyncHandler(async (req, res) => {
    const schemes = await schemeService.listSchemes(req.query);
    res.status(200).json({ data: schemes });
  });

  const getSchemeById = asyncHandler(async (req, res) => {
    const scheme = await schemeService.getSchemeById(req.params.schemeId);
    res.status(200).json({ data: scheme });
  });

  const createVersion = asyncHandler(async (req, res) => {
    const version = await schemeService.createVersion(req.params.schemeId, req.body, req.user);
    res.status(201).json({ data: version });
  });

  const listVersions = asyncHandler(async (req, res) => {
    const versions = await schemeService.listVersionsForScheme(req.params.schemeId);
    res.status(200).json({ data: versions });
  });

  const getVersionById = asyncHandler(async (req, res) => {
    const version = await schemeService.getVersionById(req.params.versionId);
    res.status(200).json({ data: version });
  });

  const updateDraftVersion = asyncHandler(async (req, res) => {
    const updated = await schemeService.updateDraftVersion(
      req.params.versionId,
      req.body,
      req.user
    );
    res.status(200).json({ data: updated });
  });

  const submitForReview = asyncHandler(async (req, res) => {
    const updated = await schemeService.submitForReview(
      req.params.versionId,
      req.body,
      req.user
    );
    res.status(200).json({ data: updated });
  });

  const returnToDraft = asyncHandler(async (req, res) => {
    const updated = await schemeService.returnToDraft(
      req.params.versionId,
      req.body,
      req.user
    );
    res.status(200).json({ data: updated });
  });

  const reviewDecision = asyncHandler(async (req, res) => {
    const result = await schemeService.applyReviewDecision(
      req.params.versionId,
      req.body,
      req.user
    );
    res.status(200).json({ data: result.version, meta: { usedTransaction: result.usedTransaction } });
  });

  const publishVersion = asyncHandler(async (req, res) => {
    const result = await schemeService.publishVersion(
      req.params.versionId,
      req.body,
      req.user
    );
    res.status(200).json({ data: result.version, meta: { usedTransaction: result.usedTransaction } });
  });

  const reconcilePointer = asyncHandler(async (req, res) => {
    const result = await schemeService.reconcileSchemePublishedPointer(
      req.params.schemeId,
      req.user
    );
    res.status(200).json({ data: result });
  });

  const attachSource = asyncHandler(async (req, res) => {
    const source = await schemeService.attachSource(
      req.params.schemeId,
      req.params.versionId,
      req.body,
      req.user
    );
    res.status(201).json({ data: source });
  });

  const listSources = asyncHandler(async (req, res) => {
    const sources = await schemeService.listSourcesForVersion(
      req.params.schemeId,
      req.params.versionId
    );
    res.status(200).json({ data: sources });
  });

  const verifySource = asyncHandler(async (req, res) => {
    const source = await schemeService.verifySource(req.params.sourceId, req.body, req.user);
    res.status(200).json({ data: source });
  });

  const supersedeSource = asyncHandler(async (req, res) => {
    const result = await schemeService.supersedeSource(req.params.sourceId, req.body, req.user);
    res.status(201).json({ data: result });
  });

  return Object.freeze({
    createScheme,
    listSchemes,
    getSchemeById,
    createVersion,
    listVersions,
    getVersionById,
    updateDraftVersion,
    submitForReview,
    returnToDraft,
    reviewDecision,
    publishVersion,
    reconcilePointer,
    attachSource,
    listSources,
    verifySource,
    supersedeSource
  });
}
