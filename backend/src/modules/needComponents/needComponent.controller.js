import { asyncHandler } from '../../utils/asyncHandler.js';

/**
 * Creates HTTP controller handlers for NeedComponent routes.
 * @param {{ needComponentService: ReturnType<import('./needComponent.service.js').createNeedComponentService> }} deps
 */
export function createNeedComponentController({ needComponentService }) {
  const list = asyncHandler(async (req, res) => {
    const items = await needComponentService.listNeedComponents(req.query);
    res.status(200).json({ data: items });
  });

  const getByCode = asyncHandler(async (req, res) => {
    const item = await needComponentService.getNeedComponentByCode(req.params.code);
    res.status(200).json({ data: item });
  });

  const create = asyncHandler(async (req, res) => {
    const item = await needComponentService.createNeedComponent(req.body, req.user);
    res.status(201).json({ data: item });
  });

  const update = asyncHandler(async (req, res) => {
    const item = await needComponentService.updateNeedComponent(
      req.params.code,
      req.body,
      req.user
    );
    res.status(200).json({ data: item });
  });

  return Object.freeze({ list, getByCode, create, update });
}
