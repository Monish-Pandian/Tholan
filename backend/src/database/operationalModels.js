import { createNeedComponentModel } from '../modules/needComponents/needComponent.model.js';
import { createSchemeModel } from '../modules/schemes/scheme.model.js';
import { createSchemeVersionModel } from '../modules/schemes/schemeVersion.model.js';
import { createSchemeSourceModel } from '../modules/schemes/schemeSource.model.js';

/**
 * Registers and returns Stage 1 foundational models bound strictly to tholan_operational.
 * @param {import('mongoose').Connection} operationalConnection
 */
export function createOperationalModels(operationalConnection) {
  return Object.freeze({
    NeedComponent: createNeedComponentModel(operationalConnection),
    Scheme: createSchemeModel(operationalConnection),
    SchemeVersion: createSchemeVersionModel(operationalConnection),
    SchemeSource: createSchemeSourceModel(operationalConnection)
  });
}
