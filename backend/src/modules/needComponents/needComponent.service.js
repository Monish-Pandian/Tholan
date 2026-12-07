import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors.js';
import { CURATOR_OR_ADMIN_ROLES } from '../../middleware/requirePrivilegedRole.js';

/**
 * Ensures privileged NeedComponent mutations receive an authenticated curator/admin actor.
 * @param {{ actorId?: string, role?: string } | null | undefined} actor
 */
function assertCuratorOrAdmin(actor) {
  if (!actor || typeof actor.actorId !== 'string' || !actor.actorId.trim()) {
    throw new UnauthorizedError('Authenticated curator/admin actor is required');
  }
  if (!CURATOR_OR_ADMIN_ROLES.includes(actor.role)) {
    throw new ForbiddenError('Insufficient role for NeedComponent management');
  }
}

/**
 * Creates the controlled NeedComponent service.
 * @param {{ NeedComponent: import('mongoose').Model }} deps
 */
export function createNeedComponentService({ NeedComponent }) {
  /**
   * Lists NeedComponents ordered by code.
   * @param {{ isActive?: boolean }} [filter={}]
   */
  async function listNeedComponents(filter = {}) {
    const query = {};
    if (typeof filter.isActive === 'boolean') {
      query.isActive = filter.isActive;
    }
    return NeedComponent.find(query).sort({ code: 1 }).lean();
  }

  /**
   * Retrieves a single NeedComponent by its canonical code.
   * @param {string} code
   */
  async function getNeedComponentByCode(code) {
    const component = await NeedComponent.findOne({ code }).lean();
    if (!component) {
      throw new NotFoundError(`NeedComponent not found: ${code}`);
    }
    return component;
  }

  /**
   * Creates a new NeedComponent record, enforcing unique component codes.
   * @param {Record<string, unknown>} payload
   * @param {{ actorId: string, role: string }} actor
   */
  async function createNeedComponent(payload, actor) {
    assertCuratorOrAdmin(actor);
    try {
      const created = await NeedComponent.create(payload);
      return created.toObject();
    } catch (err) {
      if (err?.code === 11000) {
        throw new ConflictError(
          `NeedComponent code already exists: ${payload.code}`,
          'DUPLICATE_COMPONENT_CODE'
        );
      }
      throw err;
    }
  }

  /**
   * Updates allowed metadata (label, isActive) on an existing NeedComponent.
   * Unit/period/measurement definitions are immutable after creation.
   * @param {string} code
   * @param {{ label?: { en: string, ta: string }, isActive?: boolean }} payload
   * @param {{ actorId: string, role: string }} actor
   */
  async function updateNeedComponent(code, payload, actor) {
    assertCuratorOrAdmin(actor);
    const updated = await NeedComponent.findOneAndUpdate(
      { code },
      { $set: payload },
      { new: true, runValidators: true }
    ).lean();

    if (!updated) {
      throw new NotFoundError(`NeedComponent not found: ${code}`);
    }
    return updated;
  }

  return Object.freeze({
    listNeedComponents,
    getNeedComponentByCode,
    createNeedComponent,
    updateNeedComponent
  });
}
