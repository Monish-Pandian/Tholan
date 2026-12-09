import { asyncHandler } from '../../utils/asyncHandler.js';

/**
 * Creates HTTP controller handlers for CitizenProfile and CitizenNeedProfile routes.
 * @param {{ citizenService: ReturnType<import('./citizen.service.js').createCitizenService> }} deps
 */
export function createCitizenController({ citizenService }) {
  const createProfile = asyncHandler(async (req, res) => {
    const profile = await citizenService.createCitizenProfile(req.body, req.user);
    res.status(201).json({ data: profile });
  });

  const getProfileById = asyncHandler(async (req, res) => {
    const profile = await citizenService.getCitizenProfileById(req.params.profileId, req.user);
    res.status(200).json({ data: profile });
  });

  const updatePreferences = asyncHandler(async (req, res) => {
    const updated = await citizenService.updateCitizenPreferences(
      req.params.profileId,
      req.body,
      req.user
    );
    res.status(200).json({ data: updated });
  });

  const upsertFact = asyncHandler(async (req, res) => {
    const updated = await citizenService.upsertEligibilityFact(
      req.params.profileId,
      req.body,
      req.user
    );
    res.status(200).json({ data: updated });
  });

  const eraseProfile = asyncHandler(async (req, res) => {
    const result = await citizenService.eraseCitizenProfile(req.params.profileId, req.user);
    res.status(200).json({ data: result });
  });

  const createNeedProfile = asyncHandler(async (req, res) => {
    const created = await citizenService.createNeedProfile(
      req.params.profileId,
      req.body,
      req.user
    );
    res.status(201).json({ data: created });
  });

  const listNeedProfiles = asyncHandler(async (req, res) => {
    const items = await citizenService.listNeedProfiles(
      req.params.profileId,
      req.query,
      req.user
    );
    res.status(200).json({ data: items });
  });

  const getNeedProfileById = asyncHandler(async (req, res) => {
    const item = await citizenService.getNeedProfileById(req.params.needProfileId, req.user);
    res.status(200).json({ data: item });
  });

  const updateDraftNeedProfile = asyncHandler(async (req, res) => {
    const updated = await citizenService.updateDraftNeedProfile(
      req.params.needProfileId,
      req.body,
      req.user
    );
    res.status(200).json({ data: updated });
  });

  const activateNeedProfile = asyncHandler(async (req, res) => {
    const activated = await citizenService.activateNeedProfile(req.params.needProfileId, req.user);
    res.status(200).json({ data: activated });
  });

  const supersedeNeedProfile = asyncHandler(async (req, res) => {
    const result = await citizenService.supersedeNeedProfile(
      req.params.needProfileId,
      req.body,
      req.user
    );
    res.status(201).json({ data: result });
  });

  const reconcilePeriod = asyncHandler(async (req, res) => {
    const result = await citizenService.reconcilePeriodCurrentSnapshot(
      req.params.profileId,
      req.body,
      req.user
    );
    res.status(200).json({ data: result });
  });

  return Object.freeze({
    createProfile,
    getProfileById,
    updatePreferences,
    upsertFact,
    eraseProfile,
    createNeedProfile,
    listNeedProfiles,
    getNeedProfileById,
    updateDraftNeedProfile,
    activateNeedProfile,
    supersedeNeedProfile,
    reconcilePeriod
  });
}
