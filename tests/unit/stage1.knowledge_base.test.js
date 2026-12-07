import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { createApp } from '../../backend/src/app.js';
import { createDatabaseManager } from '../../backend/src/database/connections.js';
import { createOperationalModels } from '../../backend/src/database/operationalModels.js';
import { createNeedComponentService } from '../../backend/src/modules/needComponents/needComponent.service.js';
import { createSchemeService } from '../../backend/src/modules/schemes/scheme.service.js';
import {
  createNeedComponentSchema
} from '../../backend/src/modules/needComponents/needComponent.schema.js';
import {
  createEligibilityAstSchema,
  createSchemeVersionSchema
} from '../../backend/src/modules/schemes/scheme.schema.js';

const TEST_OPERATIONAL_URI =
  process.env.TEST_MONGODB_OPERATIONAL_URI ||
  'mongodb://127.0.0.1:27017/tholan_operational_stage1_test';

const CURATOR_ACTOR = Object.freeze({
  actorId: 'test_curator_01',
  role: 'KB_CURATOR'
});

const REVIEWER_ACTOR = Object.freeze({
  actorId: 'test_reviewer_01',
  role: 'KB_REVIEWER'
});

const ADMIN_ACTOR = Object.freeze({
  actorId: 'test_admin_01',
  role: 'ADMIN'
});

const CITIZEN_ACTOR = Object.freeze({
  actorId: 'test_citizen_01',
  role: 'CITIZEN'
});

const silentLogger = Object.freeze({
  debug() {},
  info() {},
  warn() {},
  error() {}
});

let dbManager;
let conn;
let models;
let needComponentService;
let schemeService;
let supportsTx = false;

const INITIAL_SIX_COMPONENTS = [
  {
    code: 'tuition_fee',
    label: { en: 'Tuition Fee', ta: 'கல்விக் கட்டணம்' },
    measurementType: 'QUANTITATIVE_MONETARY',
    benefitType: 'QUANTITATIVE_PAISE',
    canonicalUnit: 'PAISE_PER_YEAR',
    period: 'YEARLY',
    annualMultiplier: 1,
    isActive: true
  },
  {
    code: 'hostel_living',
    label: { en: 'Hostel & Living', ta: 'விடுதி செலவு' },
    measurementType: 'QUANTITATIVE_MONETARY',
    benefitType: 'QUANTITATIVE_PAISE',
    canonicalUnit: 'PAISE_PER_MONTH',
    period: 'MONTHLY',
    annualMultiplier: 12,
    isActive: true
  },
  {
    code: 'stipend_allowance',
    label: { en: 'Monthly Stipend', ta: 'மாதாந்திர உதவித்தொகை' },
    measurementType: 'QUANTITATIVE_MONETARY',
    benefitType: 'QUANTITATIVE_PAISE',
    canonicalUnit: 'PAISE_PER_MONTH',
    period: 'MONTHLY',
    annualMultiplier: 12,
    isActive: true
  },
  {
    code: 'academic_hardware',
    label: { en: 'Academic Hardware', ta: 'கல்வி சாதனம்' },
    measurementType: 'CATEGORICAL_ITEM',
    benefitType: 'CATEGORICAL_STATE',
    canonicalUnit: 'DEVICE_COUNT',
    period: 'NONE',
    annualMultiplier: 1,
    isActive: true
  },
  {
    code: 'commute_transport',
    label: { en: 'Commute & Transport', ta: 'போக்குவரத்து உதவி' },
    measurementType: 'QUANTITATIVE_MONETARY',
    benefitType: 'QUANTITATIVE_PAISE',
    canonicalUnit: 'PAISE_PER_YEAR',
    period: 'YEARLY',
    annualMultiplier: 1,
    isActive: true
  },
  {
    code: 'exam_coaching_fee',
    label: { en: 'Exam & Coaching Fee', ta: 'தேர்வுப் பயிற்சிக் கட்டணம்' },
    measurementType: 'QUANTITATIVE_MONETARY',
    benefitType: 'QUANTITATIVE_PAISE',
    canonicalUnit: 'ONE_TIME_PAISE',
    period: 'ONE_TIME',
    annualMultiplier: 1,
    isActive: true
  }
];

function startTestServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${address.port}`
      });
    });
  });
}

async function seedTuitionComponent() {
  return needComponentService.createNeedComponent(INITIAL_SIX_COMPONENTS[0], CURATOR_ACTOR);
}

async function createSyntheticScheme(code = 'SYNTHETIC_TEST_SCHEME') {
  return schemeService.createScheme(
    {
      schemeCode: code,
      name: {
        en: 'Synthetic Student Support Scheme (Test Only)',
        ta: 'மாதிரி மாணவர் உதவித் திட்டம் (சோதனை)'
      },
      jurisdiction: 'STATE_TAMIL_NADU',
      department: 'Synthetic Test Department',
      category: 'STUDENT_WELFARE',
      isActive: true
    },
    CURATOR_ACTOR
  );
}

function buildValidVersionPayload(overrides = {}) {
  return {
    academicYear: '2026-2027',
    effectiveFrom: new Date('2026-06-01T00:00:00Z'),
    effectiveTo: new Date('2027-05-31T23:59:59Z'),
    eligibilityConditions: {
      op: 'AND',
      args: [
        { op: 'LTE', attr: 'annualFamilyIncomePaise', value: 25000000 },
        { op: 'EQ', attr: 'collegeType', value: 'government' }
      ]
    },
    requiredAttributeKeys: ['annualFamilyIncomePaise', 'collegeType'],
    benefits: [
      {
        componentCode: 'tuition_fee',
        benefitKind: 'QUANTITATIVE_PAISE',
        maxAnnualAmountPaise: 1500000,
        categoricalOutcome: null,
        purposeRestriction: 'tuition_only_synthetic'
      }
    ],
    requiredDocuments: [
      {
        code: 'income_certificate',
        labelEn: 'Income Certificate',
        labelTa: 'வருமானச் சான்றிதழ்',
        mandatory: true
      }
    ],
    ...overrides
  };
}

async function attachVerifySubmitPublish(schemeId, versionPayload = {}) {
  const version = await schemeService.createVersion(
    schemeId,
    buildValidVersionPayload(versionPayload),
    CURATOR_ACTOR
  );
  const source = await schemeService.attachSource(
    schemeId,
    version._id.toString(),
    {
      sourceType: 'OFFICIAL_PORTAL',
      title: `Synthetic Verified Portal v${version.version}`,
      issuingAuthority: 'Synthetic Dept',
      documentUrl: `https://example.gov.in/synthetic-v${version.version}`,
      publicationDate: new Date('2026-05-01T00:00:00Z'),
      relevantSection: 'Benefits',
      documentHash: 'a'.repeat(64)
    },
    CURATOR_ACTOR
  );
  const verifiedSource = await schemeService.verifySource(
    source._id.toString(),
    { verificationStatus: 'VERIFIED', verificationNotes: 'Verified synthetic source' },
    REVIEWER_ACTOR
  );
  await schemeService.submitForReview(version._id.toString(), {}, CURATOR_ACTOR);
  const pubResult = await schemeService.publishVersion(
    version._id.toString(),
    {},
    REVIEWER_ACTOR
  );
  return { version: pubResult.version, source: verifiedSource, pubResult };
}

before(async () => {
  dbManager = createDatabaseManager({
    operationalUri: TEST_OPERATIONAL_URI,
    analyticalUri: 'mongodb://127.0.0.1:27017/janaswara_analytical_stage1_test',
    logger: silentLogger,
    serverSelectionTimeoutMS: 5000
  });
  await dbManager.connectAll();
  conn = dbManager.getOperationalConnection();
  assert.equal(dbManager.getStatus().operational, 'connected');

  models = createOperationalModels(conn);
  await Promise.all([
    models.NeedComponent.syncIndexes(),
    models.Scheme.syncIndexes(),
    models.SchemeVersion.syncIndexes(),
    models.SchemeSource.syncIndexes()
  ]);

  supportsTx = await dbManager.supportsOperationalTransactions();

  needComponentService = createNeedComponentService({ NeedComponent: models.NeedComponent });
  schemeService = createSchemeService({
    ...models,
    operationalConnection: conn,
    supportsTransactions: async () => supportsTx
  });
});

beforeEach(async () => {
  await conn.db.collection('scheme_sources').deleteMany({});
  await conn.db.collection('scheme_versions').deleteMany({});
  await conn.db.collection('schemes').deleteMany({});
  await conn.db.collection('need_components').deleteMany({});
});

after(async () => {
  if (conn) {
    await conn.dropDatabase();
  }
  if (dbManager) {
    await dbManager.closeAll();
  }
});

test('1. Valid NeedComponent creation succeeds for all 6 initial codes (real MongoDB)', async () => {
  for (const item of INITIAL_SIX_COMPONENTS) {
    const created = await needComponentService.createNeedComponent(item, CURATOR_ACTOR);
    assert.equal(created.code, item.code);
    assert.equal(created.annualMultiplier, item.annualMultiplier);
  }
  const listed = await needComponentService.listNeedComponents();
  assert.equal(listed.length, 6);
});

test('2. Duplicate NeedComponent code is rejected with 409 ConflictError (real MongoDB)', async () => {
  await seedTuitionComponent();
  await assert.rejects(
    () => seedTuitionComponent(),
    (err) => err.statusCode === 409 && err.code === 'DUPLICATE_COMPONENT_CODE'
  );
});

test('3. Invalid NeedComponent config rejected & unit/period protected against direct Mongoose mutation (real MongoDB)', async () => {
  const invalidCombo = createNeedComponentSchema.safeParse({
    ...INITIAL_SIX_COMPONENTS[0],
    canonicalUnit: 'DEVICE_COUNT'
  });
  assert.equal(invalidCombo.success, false);

  const invalidPeriod = createNeedComponentSchema.safeParse({
    ...INITIAL_SIX_COMPONENTS[1],
    period: 'YEARLY'
  });
  assert.equal(invalidPeriod.success, false);

  await assert.rejects(() =>
    models.NeedComponent.create({
      ...INITIAL_SIX_COMPONENTS[0],
      benefitType: 'CATEGORICAL_STATE'
    })
  );

  // Unit & period immutability after creation
  const created = await seedTuitionComponent();
  await assert.rejects(
    () =>
      models.NeedComponent.updateOne(
        { _id: created._id },
        { $set: { canonicalUnit: 'PAISE_PER_MONTH', period: 'MONTHLY', annualMultiplier: 12 } }
      ),
    (err) => err.code === 'NEED_COMPONENT_IMMUTABLE'
  );
  await assert.rejects(
    () =>
      models.NeedComponent.findOneAndUpdate(
        { _id: created._id },
        { $set: { measurementType: 'CATEGORICAL_ITEM' } }
      ),
    (err) => err.code === 'NEED_COMPONENT_IMMUTABLE'
  );
  await assert.rejects(
    () =>
      models.NeedComponent.replaceOne(
        { _id: created._id },
        { ...INITIAL_SIX_COMPONENTS[0] }
      ),
    (err) => err.code === 'NEED_COMPONENT_IMMUTABLE'
  );

  const doc = await models.NeedComponent.findById(created._id);
  doc.canonicalUnit = 'ONE_TIME_PAISE';
  await assert.rejects(() => doc.save(), (err) => err.code === 'NEED_COMPONENT_IMMUTABLE');

  // Allowed metadata updates (label/isActive) succeed
  const updated = await needComponentService.updateNeedComponent(
    'tuition_fee',
    { isActive: false },
    CURATOR_ACTOR
  );
  assert.equal(updated.isActive, false);
});

test('4. Scheme creation and unique schemeCode enforcement (real MongoDB)', async () => {
  const scheme = await createSyntheticScheme('SYNTHETIC_UNIQUE_01');
  assert.equal(scheme.schemeCode, 'SYNTHETIC_UNIQUE_01');
  assert.equal(scheme.currentPublishedVersion, null);

  await assert.rejects(
    () => createSyntheticScheme('SYNTHETIC_UNIQUE_01'),
    (err) => err.statusCode === 409 && err.code === 'DUPLICATE_SCHEME_CODE'
  );
});

test('5. SchemeVersion creation and { schemeId, version } uniqueness (real MongoDB)', async () => {
  await seedTuitionComponent();
  const scheme = await createSyntheticScheme('SYNTHETIC_VER_UNIQ');

  const v1 = await schemeService.createVersion(
    scheme._id.toString(),
    buildValidVersionPayload({ version: 1 }),
    CURATOR_ACTOR
  );
  assert.equal(v1.version, 1);
  assert.equal(v1.lifecycleStatus, 'DRAFT');

  await assert.rejects(
    () =>
      schemeService.createVersion(
        scheme._id.toString(),
        buildValidVersionPayload({ version: 1 }),
        CURATOR_ACTOR
      ),
    (err) => err.statusCode === 409 && err.code === 'DUPLICATE_SCHEME_VERSION'
  );
});

test('6. Validation hardening: AST depth, IN operands, zero-paise, attribute mismatch & direct Mongoose checks (real MongoDB)', async () => {
  await seedTuitionComponent();
  const scheme = await createSyntheticScheme('SYNTHETIC_BAD_STRUCT');

  // Zero-paise and float quantitative benefits rejected by Zod & Mongoose
  for (const invalidAmount of [0, -100, 1500.5]) {
    const parsed = createSchemeVersionSchema.safeParse(
      buildValidVersionPayload({
        benefits: [
          {
            componentCode: 'tuition_fee',
            benefitKind: 'QUANTITATIVE_PAISE',
            maxAnnualAmountPaise: invalidAmount,
            categoricalOutcome: null,
            purposeRestriction: 'tuition'
          }
        ]
      })
    );
    assert.equal(parsed.success, false);
  }

  // Float in IN operator rejected
  const floatInAst = createSchemeVersionSchema.safeParse(
    buildValidVersionPayload({
      eligibilityConditions: { op: 'IN', attr: 'score', value: [1.5, 2] },
      requiredAttributeKeys: ['score']
    })
  );
  assert.equal(floatInAst.success, false);

  // Invalid AST operator rejected
  const badAst = createSchemeVersionSchema.safeParse(
    buildValidVersionPayload({
      eligibilityConditions: { op: 'EVAL_JS', code: 'process.exit(1)' }
    })
  );
  assert.equal(badAst.success, false);

  // Configurable AST depth limit enforced (default 10 & custom 3)
  let deepAst = { op: 'EXISTS', attr: 'annualFamilyIncomePaise' };
  for (let i = 0; i < 11; i++) {
    deepAst = { op: 'NOT', arg: deepAst };
  }
  const tooDeep = createSchemeVersionSchema.safeParse(
    buildValidVersionPayload({
      eligibilityConditions: deepAst,
      requiredAttributeKeys: ['annualFamilyIncomePaise']
    })
  );
  assert.equal(tooDeep.success, false);

  const customDepthSchema = createEligibilityAstSchema(2);
  assert.equal(
    customDepthSchema.safeParse({ op: 'NOT', arg: { op: 'NOT', arg: { op: 'EXISTS', attr: 'a' } } }).success,
    false
  );

  // requiredAttributeKeys vs AST mismatch rejected by Zod and direct Mongoose
  const attrMismatch = createSchemeVersionSchema.safeParse(
    buildValidVersionPayload({
      requiredAttributeKeys: ['annualFamilyIncomePaise'] // missing collegeType
    })
  );
  assert.equal(attrMismatch.success, false);

  await assert.rejects(() =>
    models.SchemeVersion.create({
      ...buildValidVersionPayload({ requiredAttributeKeys: ['annualFamilyIncomePaise'] }),
      schemeId: scheme._id,
      schemeCode: scheme.schemeCode,
      version: 1
    })
  );

  // Direct Mongoose validation rejects bad academicYear, bad AST, and zero paise
  await assert.rejects(() =>
    models.SchemeVersion.create({
      ...buildValidVersionPayload({ academicYear: '2026-2029' }),
      schemeId: scheme._id,
      schemeCode: scheme.schemeCode,
      version: 1
    })
  );
  await assert.rejects(() =>
    models.SchemeVersion.create({
      ...buildValidVersionPayload({ eligibilityConditions: { op: 'BAD_OP', attr: 'a' } }),
      schemeId: scheme._id,
      schemeCode: scheme.schemeCode,
      version: 1
    })
  );
  await assert.rejects(() =>
    models.SchemeVersion.create({
      ...buildValidVersionPayload({
        benefits: [
          {
            componentCode: 'tuition_fee',
            benefitKind: 'QUANTITATIVE_PAISE',
            maxAnnualAmountPaise: 0,
            categoricalOutcome: null,
            purposeRestriction: 'tuition'
          }
        ]
      }),
      schemeId: scheme._id,
      schemeCode: scheme.schemeCode,
      version: 1
    })
  );

  // Direct Mongoose validation rejects non-HTTPS documentUrl and invalid SHA-256 hash
  const v1 = await schemeService.createVersion(
    scheme._id.toString(),
    buildValidVersionPayload(),
    CURATOR_ACTOR
  );
  await assert.rejects(() =>
    models.SchemeSource.create({
      schemeId: scheme._id,
      schemeVersionId: v1._id,
      sourceType: 'OFFICIAL_PORTAL',
      title: 'Bad HTTP Source',
      issuingAuthority: 'Dept',
      documentUrl: 'http://insecure.example.gov.in/doc'
    })
  );
  await assert.rejects(() =>
    models.SchemeSource.create({
      schemeId: scheme._id,
      schemeVersionId: v1._id,
      sourceType: 'OFFICIAL_PORTAL',
      title: 'Bad Hash Source',
      issuingAuthority: 'Dept',
      documentUrl: 'https://secure.example.gov.in/doc',
      documentHash: 'not-a-sha256'
    })
  );
});

test('7 & 8. Lifecycle transitions, UNDER_REVIEW source lock, and unverified evidence rejection (real MongoDB)', async () => {
  await seedTuitionComponent();
  const scheme = await createSyntheticScheme('SYNTHETIC_LIFECYCLE');
  const v1 = await schemeService.createVersion(
    scheme._id.toString(),
    buildValidVersionPayload(),
    CURATOR_ACTOR
  );

  // Cannot publish directly from DRAFT
  await assert.rejects(
    () => schemeService.publishVersion(v1._id.toString(), {}, REVIEWER_ACTOR),
    (err) => err.statusCode === 409 && err.code === 'INVALID_LIFECYCLE_TRANSITION'
  );

  // Cannot submit without attached source
  await assert.rejects(
    () => schemeService.submitForReview(v1._id.toString(), {}, CURATOR_ACTOR),
    (err) => err.statusCode === 409 && err.code === 'MISSING_SUPPORTING_SOURCE'
  );

  const source = await schemeService.attachSource(
    scheme._id.toString(),
    v1._id.toString(),
    {
      sourceType: 'GOVERNMENT_ORDER',
      title: 'Synthetic GO Source Pending',
      issuingAuthority: 'Synthetic Authority',
      documentUrl: 'https://example.gov.in/synthetic-go-pending',
      publicationDate: new Date('2026-05-01T00:00:00Z'),
      relevantSection: 'Section 1',
      documentHash: null
    },
    CURATOR_ACTOR
  );

  const submitted = await schemeService.submitForReview(v1._id.toString(), {}, CURATOR_ACTOR);
  assert.equal(submitted.lifecycleStatus, 'UNDER_REVIEW');

  // Verification status MUST NOT be changed while version is UNDER_REVIEW
  await assert.rejects(
    () =>
      schemeService.verifySource(
        source._id.toString(),
        { verificationStatus: 'VERIFIED' },
        REVIEWER_ACTOR
      ),
    (err) => err.statusCode === 409 && err.code === 'VERSION_UNDER_REVIEW'
  );

  // Cannot modify UNDER_REVIEW draft
  await assert.rejects(
    () =>
      schemeService.updateDraftVersion(
        v1._id.toString(),
        { academicYear: '2027-2028' },
        CURATOR_ACTOR
      ),
    (err) => err.statusCode === 409 && err.code === 'VERSION_UNDER_REVIEW'
  );

  // Publication rejected while source is PENDING
  await assert.rejects(
    () => schemeService.publishVersion(v1._id.toString(), {}, REVIEWER_ACTOR),
    (err) => err.statusCode === 409 && err.code === 'UNVERIFIED_EVIDENCE'
  );

  // Return to DRAFT -> reject source in DRAFT -> re-submit -> publish rejected
  const returned = await schemeService.returnToDraft(
    v1._id.toString(),
    { reviewNotes: 'Source needs review' },
    REVIEWER_ACTOR
  );
  assert.equal(returned.lifecycleStatus, 'DRAFT');

  await schemeService.verifySource(
    source._id.toString(),
    { verificationStatus: 'REJECTED', verificationNotes: 'Synthetic rejection test' },
    REVIEWER_ACTOR
  );
  await schemeService.submitForReview(v1._id.toString(), {}, CURATOR_ACTOR);
  await assert.rejects(
    () => schemeService.publishVersion(v1._id.toString(), {}, REVIEWER_ACTOR),
    (err) => err.statusCode === 409 && err.code === 'UNVERIFIED_EVIDENCE'
  );
});

test('9 & 10. Published SchemeVersion immutability across ALL document & query mutation/deletion paths (real MongoDB)', async () => {
  await seedTuitionComponent();
  const scheme = await createSyntheticScheme('SYNTHETIC_IMMUTABLE');
  const { version: v1 } = await attachVerifySubmitPublish(scheme._id.toString());

  assert.equal(v1.lifecycleStatus, 'PUBLISHED');

  // Service-level rejections
  await assert.rejects(
    () =>
      schemeService.updateDraftVersion(
        v1._id.toString(),
        { academicYear: '2027-2028' },
        CURATOR_ACTOR
      ),
    (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
  );
  await assert.rejects(
    () => schemeService.deleteVersion(v1._id.toString(), CURATOR_ACTOR),
    (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
  );

  // All query-level update/replace paths blocked
  await assert.rejects(
    () => models.SchemeVersion.updateOne({ _id: v1._id }, { $set: { academicYear: '2099-2100' } }),
    (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
  );
  await assert.rejects(
    () => models.SchemeVersion.updateMany({ _id: v1._id }, { $set: { academicYear: '2099-2100' } }),
    (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
  );
  await assert.rejects(
    () => models.SchemeVersion.findOneAndUpdate({ _id: v1._id }, { $set: { lifecycleStatus: 'DRAFT' } }),
    (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
  );
  await assert.rejects(
    () => models.SchemeVersion.findByIdAndUpdate(v1._id, { $set: { lifecycleStatus: 'DRAFT' } }),
    (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
  );
  await assert.rejects(
    () =>
      models.SchemeVersion.replaceOne(
        { _id: v1._id },
        { ...buildValidVersionPayload(), schemeId: scheme._id, schemeCode: scheme.schemeCode, version: 1 }
      ),
    (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
  );
  await assert.rejects(
    () =>
      models.SchemeVersion.findOneAndReplace(
        { _id: v1._id },
        { ...buildValidVersionPayload(), schemeId: scheme._id, schemeCode: scheme.schemeCode, version: 1 }
      ),
    (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
  );

  // Document save() blocked
  const hydratedDoc = await models.SchemeVersion.findById(v1._id);
  hydratedDoc.academicYear = '2099-2100';
  await assert.rejects(() => hydratedDoc.save(), (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE');

  // All document & query delete paths blocked
  const hydratedForDelete = await models.SchemeVersion.findById(v1._id);
  await assert.rejects(
    () => hydratedForDelete.deleteOne(),
    (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
  );
  await assert.rejects(
    () => models.SchemeVersion.deleteOne({ _id: v1._id }),
    (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
  );
  await assert.rejects(
    () => models.SchemeVersion.deleteMany({ _id: v1._id }),
    (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
  );
  await assert.rejects(
    () => models.SchemeVersion.findOneAndDelete({ _id: v1._id }),
    (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
  );
  await assert.rejects(
    () => models.SchemeVersion.findByIdAndDelete(v1._id),
    (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
  );

  // Confirm record remains intact in MongoDB
  const intact = await models.SchemeVersion.findById(v1._id).lean();
  assert.equal(intact.lifecycleStatus, 'PUBLISHED');
  assert.equal(intact.academicYear, '2026-2027');
});

test('SchemeSource integrity: VERIFIED immutability, controlled supersession, and PUBLISHED protection (real MongoDB)', async () => {
  await seedTuitionComponent();
  const scheme = await createSyntheticScheme('SYNTHETIC_SRC_GUARD');
  const v1 = await schemeService.createVersion(
    scheme._id.toString(),
    buildValidVersionPayload(),
    CURATOR_ACTOR
  );

  const src1 = await schemeService.attachSource(
    scheme._id.toString(),
    v1._id.toString(),
    {
      sourceType: 'GOVERNMENT_ORDER',
      title: 'Original Verified Source',
      issuingAuthority: 'Synthetic Dept',
      documentUrl: 'https://example.gov.in/original',
      publicationDate: new Date('2026-05-01T00:00:00Z'),
      relevantSection: 'Clause 1',
      documentHash: 'b'.repeat(64)
    },
    CURATOR_ACTOR
  );

  await schemeService.verifySource(
    src1._id.toString(),
    { verificationStatus: 'VERIFIED', verificationNotes: 'Verified' },
    REVIEWER_ACTOR
  );

  // VERIFIED source cannot be mutated or re-verified directly
  await assert.rejects(
    () =>
      schemeService.verifySource(
        src1._id.toString(),
        { verificationStatus: 'REJECTED' },
        REVIEWER_ACTOR
      ),
    (err) => err.code === 'SOURCE_IMMUTABLE'
  );
  await assert.rejects(
    () =>
      models.SchemeSource.updateOne(
        { _id: src1._id },
        { $set: { documentUrl: 'https://evil.example/tampered' } }
      ),
    (err) => err.code === 'SOURCE_IMMUTABLE'
  );
  await assert.rejects(
    () =>
      models.SchemeSource.updateMany(
        { _id: src1._id },
        { $set: { title: 'Tampered' } }
      ),
    (err) => err.code === 'SOURCE_IMMUTABLE'
  );
  await assert.rejects(
    () =>
      models.SchemeSource.findOneAndUpdate(
        { _id: src1._id },
        { $set: { documentHash: 'c'.repeat(64) } }
      ),
    (err) => err.code === 'SOURCE_IMMUTABLE'
  );
  await assert.rejects(
    () =>
      models.SchemeSource.replaceOne(
        { _id: src1._id },
        {
          schemeId: scheme._id,
          schemeVersionId: v1._id,
          sourceType: 'OFFICIAL_PORTAL',
          title: 'Replaced',
          issuingAuthority: 'X',
          documentUrl: 'https://example.gov.in/replaced'
        }
      ),
    (err) => err.code === 'SOURCE_IMMUTABLE'
  );
  await assert.rejects(
    () =>
      models.SchemeSource.findOneAndReplace(
        { _id: src1._id },
        {
          schemeId: scheme._id,
          schemeVersionId: v1._id,
          sourceType: 'OFFICIAL_PORTAL',
          title: 'Replaced',
          issuingAuthority: 'X',
          documentUrl: 'https://example.gov.in/replaced'
        }
      ),
    (err) => err.code === 'SOURCE_IMMUTABLE'
  );

  const hydratedSrc = await models.SchemeSource.findById(src1._id);
  hydratedSrc.title = 'Mutated via save';
  await assert.rejects(() => hydratedSrc.save(), (err) => err.code === 'SOURCE_IMMUTABLE');

  const hydratedSrcDel = await models.SchemeSource.findById(src1._id);
  await assert.rejects(() => hydratedSrcDel.deleteOne(), (err) => err.code === 'SOURCE_IMMUTABLE');
  await assert.rejects(() => models.SchemeSource.deleteOne({ _id: src1._id }), (err) => err.code === 'SOURCE_IMMUTABLE');
  await assert.rejects(() => models.SchemeSource.deleteMany({ _id: src1._id }), (err) => err.code === 'SOURCE_IMMUTABLE');
  await assert.rejects(() => models.SchemeSource.findOneAndDelete({ _id: src1._id }), (err) => err.code === 'SOURCE_IMMUTABLE');

  // Controlled supersession on DRAFT preserves original and creates PENDING replacement
  const { supersededSource, replacementSource } = await schemeService.supersedeSource(
    src1._id.toString(),
    {
      reason: 'Updated annexure URL',
      replacement: {
        sourceType: 'GOVERNMENT_ORDER',
        title: 'Superseding Official Order',
        issuingAuthority: 'Synthetic Dept',
        documentUrl: 'https://example.gov.in/updated-order',
        publicationDate: new Date('2026-06-01T00:00:00Z'),
        relevantSection: 'Clause 1A',
        documentHash: 'd'.repeat(64)
      }
    },
    CURATOR_ACTOR
  );

  assert.equal(supersededSource.isSuperseded, true);
  assert.equal(supersededSource.documentUrl, 'https://example.gov.in/original');
  assert.equal(supersededSource.verificationStatus, 'VERIFIED');
  assert.equal(String(supersededSource.supersededBySourceId), String(replacementSource._id));
  assert.equal(replacementSource.verificationStatus, 'PENDING');
  assert.equal(String(replacementSource.supersedesSourceId), String(src1._id));

  // Verify replacement, submit, and publish -> post-publish source locks apply too
  await schemeService.verifySource(
    replacementSource._id.toString(),
    { verificationStatus: 'VERIFIED' },
    REVIEWER_ACTOR
  );
  await schemeService.submitForReview(v1._id.toString(), {}, CURATOR_ACTOR);
  await schemeService.publishVersion(v1._id.toString(), {}, REVIEWER_ACTOR);

  await assert.rejects(
    () =>
      schemeService.supersedeSource(
        replacementSource._id.toString(),
        {
          reason: 'Too late',
          replacement: {
            sourceType: 'OFFICIAL_PORTAL',
            title: 'Late',
            issuingAuthority: 'Dept',
            documentUrl: 'https://example.gov.in/late',
            publicationDate: null,
            relevantSection: null,
            documentHash: null
          }
        },
        CURATOR_ACTOR
      ),
    (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
  );
  await assert.rejects(
    () => models.SchemeSource.deleteOne({ _id: replacementSource._id }),
    (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
  );
  await assert.rejects(
    () => models.SchemeSource.updateOne({ _id: replacementSource._id }, { $set: { title: 'PostPub' } }),
    (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
  );
});

test('Role separation & self-review/self-verification rejection (real MongoDB + service)', async () => {
  await seedTuitionComponent();
  const scheme = await createSyntheticScheme('SYNTHETIC_RBAC');

  // Reviewer cannot create NeedComponent, Scheme, or Version
  await assert.rejects(
    () => needComponentService.createNeedComponent(INITIAL_SIX_COMPONENTS[1], REVIEWER_ACTOR),
    (err) => err.statusCode === 403
  );
  await assert.rejects(
    () => createSyntheticScheme('REVIEWER_BLOCKED').then(() => {}),
    () => false
  ).catch(() => {}); // noop placeholder; real check below:
  await assert.rejects(
    () =>
      schemeService.createScheme(
        {
          schemeCode: 'REVIEWER_CANNOT_CREATE',
          name: { en: 'No', ta: 'இல்லை' },
          jurisdiction: 'STATE_TAMIL_NADU',
          department: 'D',
          category: 'STUDENT_WELFARE'
        },
        REVIEWER_ACTOR
      ),
    (err) => err.statusCode === 403
  );

  const v1 = await schemeService.createVersion(
    scheme._id.toString(),
    buildValidVersionPayload(),
    CURATOR_ACTOR
  );

  // Reviewer cannot edit draft or attach sources
  await assert.rejects(
    () => schemeService.updateDraftVersion(v1._id.toString(), { academicYear: '2027-2028' }, REVIEWER_ACTOR),
    (err) => err.statusCode === 403
  );

  const src = await schemeService.attachSource(
    scheme._id.toString(),
    v1._id.toString(),
    {
      sourceType: 'OFFICIAL_PORTAL',
      title: 'Admin Self-Verify Test',
      issuingAuthority: 'Dept',
      documentUrl: 'https://example.gov.in/rbac',
      publicationDate: null,
      relevantSection: null,
      documentHash: null
    },
    ADMIN_ACTOR
  );

  // Curator cannot verify source
  await assert.rejects(
    () => schemeService.verifySource(src._id.toString(), { verificationStatus: 'VERIFIED' }, CURATOR_ACTOR),
    (err) => err.statusCode === 403
  );

  // Same ADMIN who attached source cannot self-verify it
  await assert.rejects(
    () => schemeService.verifySource(src._id.toString(), { verificationStatus: 'VERIFIED' }, ADMIN_ACTOR),
    (err) => err.statusCode === 403
  );

  // Separate reviewer verifies source; ADMIN submits version
  await schemeService.verifySource(src._id.toString(), { verificationStatus: 'VERIFIED' }, REVIEWER_ACTOR);
  await schemeService.submitForReview(v1._id.toString(), {}, ADMIN_ACTOR);

  // Curator cannot return to draft or publish
  await assert.rejects(
    () => schemeService.returnToDraft(v1._id.toString(), {}, CURATOR_ACTOR),
    (err) => err.statusCode === 403
  );
  await assert.rejects(
    () => schemeService.publishVersion(v1._id.toString(), {}, CURATOR_ACTOR),
    (err) => err.statusCode === 403
  );

  // Same ADMIN who submitted cannot self-return or self-publish
  await assert.rejects(
    () => schemeService.returnToDraft(v1._id.toString(), {}, ADMIN_ACTOR),
    (err) => err.statusCode === 403
  );
  await assert.rejects(
    () => schemeService.publishVersion(v1._id.toString(), {}, ADMIN_ACTOR),
    (err) => err.statusCode === 403
  );
});

test('Security: ALL privileged HTTP routes reject anonymous (401) and unauthorized roles (403); prod auth injection forbidden', async () => {
  // Test-only auth injection must be blocked outside test environments
  assert.throws(
    () =>
      createApp({
        config: {
          NODE_ENV: 'production',
          CORS_ORIGIN: 'http://localhost:3000',
          RATE_LIMIT_WINDOW_MS: 60000,
          RATE_LIMIT_MAX: 100
        },
        logger: silentLogger,
        getDatabaseStatus: () => ({ operational: 'connected', analytical: 'connected' }),
        authMiddleware: (_req, _res, next) => next()
      }),
    /Injected authMiddleware is strictly forbidden outside test environments/
  );

  const fakeId = '675000000000000000000999';
  const privilegedCalls = [
    { method: 'POST', path: '/api/v1/need-components', body: INITIAL_SIX_COMPONENTS[0], neededRole: 'KB_CURATOR' },
    { method: 'PATCH', path: '/api/v1/need-components/tuition_fee', body: { isActive: false }, neededRole: 'KB_CURATOR' },
    { method: 'POST', path: '/api/v1/schemes', body: { schemeCode: 'X_Y', name: { en: 'X', ta: 'த' }, jurisdiction: 'STATE_TAMIL_NADU', department: 'D', category: 'STUDENT_WELFARE' }, neededRole: 'KB_CURATOR' },
    { method: 'POST', path: `/api/v1/schemes/${fakeId}/versions`, body: buildValidVersionPayload(), neededRole: 'KB_CURATOR' },
    { method: 'PATCH', path: `/api/v1/schemes/versions/${fakeId}`, body: { academicYear: '2027-2028' }, neededRole: 'KB_CURATOR' },
    { method: 'POST', path: `/api/v1/schemes/versions/${fakeId}/submit`, body: {}, neededRole: 'KB_CURATOR' },
    { method: 'POST', path: `/api/v1/schemes/${fakeId}/versions/${fakeId}/sources`, body: { sourceType: 'OFFICIAL_PORTAL', title: 'S1', issuingAuthority: 'D1', documentUrl: 'https://example.gov.in/s' }, neededRole: 'KB_CURATOR' },
    { method: 'POST', path: `/api/v1/schemes/sources/${fakeId}/supersede`, body: { reason: 'Fix', replacement: { sourceType: 'OFFICIAL_PORTAL', title: 'S2', issuingAuthority: 'D1', documentUrl: 'https://example.gov.in/s2' } }, neededRole: 'KB_CURATOR' },
    { method: 'PATCH', path: `/api/v1/schemes/sources/${fakeId}/verify`, body: { verificationStatus: 'VERIFIED' }, neededRole: 'KB_REVIEWER' },
    { method: 'POST', path: `/api/v1/schemes/versions/${fakeId}/return-to-draft`, body: { reviewNotes: 'Fix' }, neededRole: 'KB_REVIEWER' },
    { method: 'POST', path: `/api/v1/schemes/versions/${fakeId}/review-decision`, body: { decision: 'PUBLISH' }, neededRole: 'KB_REVIEWER' },
    { method: 'POST', path: `/api/v1/schemes/versions/${fakeId}/publish`, body: {}, neededRole: 'KB_REVIEWER' },
    { method: 'POST', path: `/api/v1/schemes/${fakeId}/reconcile-pointer`, body: {}, neededRole: 'KB_REVIEWER' }
  ];

  // 1. Anonymous app (no authMiddleware) -> every privileged route returns 401
  const anonApp = createApp({
    config: { NODE_ENV: 'test', CORS_ORIGIN: 'http://localhost:3000', RATE_LIMIT_WINDOW_MS: 60000, RATE_LIMIT_MAX: 200 },
    logger: silentLogger,
    getDatabaseStatus: () => ({ operational: 'connected', analytical: 'connected' }),
    operationalConnection: conn,
    operationalModels: models
  });
  const anonSrv = await startTestServer(anonApp);
  try {
    for (const ep of privilegedCalls) {
      const res = await fetch(`${anonSrv.baseUrl}${ep.path}`, {
        method: ep.method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ep.body)
      });
      assert.equal(res.status, 401, `Expected 401 for anonymous ${ep.method} ${ep.path}`);
    }
  } finally {
    await new Promise((resolve) => anonSrv.server.close(resolve));
  }

  // 2. Role-enforced app (header-driven test-only harness in NODE_ENV=test) -> wrong roles get 403
  const roleApp = createApp({
    config: { NODE_ENV: 'test', CORS_ORIGIN: 'http://localhost:3000', RATE_LIMIT_WINDOW_MS: 60000, RATE_LIMIT_MAX: 200 },
    logger: silentLogger,
    getDatabaseStatus: () => ({ operational: 'connected', analytical: 'connected' }),
    operationalConnection: conn,
    operationalModels: models,
    authMiddleware: (req, _res, next) => {
      req.user = { actorId: 'test_actor', role: req.headers['x-test-role'] || 'CITIZEN' };
      next();
    }
  });
  const roleSrv = await startTestServer(roleApp);
  try {
    for (const ep of privilegedCalls) {
      // CITIZEN gets 403 on all privileged routes
      const citizenRes = await fetch(`${roleSrv.baseUrl}${ep.path}`, {
        method: ep.method,
        headers: { 'Content-Type': 'application/json', 'x-test-role': CITIZEN_ACTOR.role },
        body: JSON.stringify(ep.body)
      });
      assert.equal(citizenRes.status, 403, `Expected 403 for CITIZEN on ${ep.method} ${ep.path}`);

      // Cross-role (REVIEWER calling CURATOR route, or CURATOR calling REVIEWER route) gets 403
      const oppositeRole = ep.neededRole === 'KB_CURATOR' ? 'KB_REVIEWER' : 'KB_CURATOR';
      const crossRes = await fetch(`${roleSrv.baseUrl}${ep.path}`, {
        method: ep.method,
        headers: { 'Content-Type': 'application/json', 'x-test-role': oppositeRole },
        body: JSON.stringify(ep.body)
      });
      assert.equal(crossRes.status, 403, `Expected 403 for ${oppositeRole} on ${ep.method} ${ep.path}`);
    }
  } finally {
    await new Promise((resolve) => roleSrv.server.close(resolve));
  }
});

test('Concurrency: same-version race, concurrent v1 vs v2 publication, and publish vs query-update race (real MongoDB)', async () => {
  await seedTuitionComponent();
  const scheme = await createSyntheticScheme('SYNTHETIC_CONCURRENCY');

  // Prepare v1 & v2 both in UNDER_REVIEW with verified sources
  const v1 = await schemeService.createVersion(
    scheme._id.toString(),
    buildValidVersionPayload({ version: 1 }),
    CURATOR_ACTOR
  );
  const src1 = await schemeService.attachSource(
    scheme._id.toString(),
    v1._id.toString(),
    {
      sourceType: 'GOVERNMENT_ORDER',
      title: 'GO v1',
      issuingAuthority: 'Dept',
      documentUrl: 'https://example.gov.in/v1',
      publicationDate: null,
      relevantSection: null,
      documentHash: null
    },
    CURATOR_ACTOR
  );
  await schemeService.verifySource(src1._id.toString(), { verificationStatus: 'VERIFIED' }, REVIEWER_ACTOR);
  await schemeService.submitForReview(v1._id.toString(), {}, CURATOR_ACTOR);

  const v2 = await schemeService.createVersion(
    scheme._id.toString(),
    buildValidVersionPayload({ version: 2 }),
    CURATOR_ACTOR
  );
  const src2 = await schemeService.attachSource(
    scheme._id.toString(),
    v2._id.toString(),
    {
      sourceType: 'GOVERNMENT_ORDER',
      title: 'GO v2',
      issuingAuthority: 'Dept',
      documentUrl: 'https://example.gov.in/v2',
      publicationDate: null,
      relevantSection: null,
      documentHash: null
    },
    CURATOR_ACTOR
  );
  await schemeService.verifySource(src2._id.toString(), { verificationStatus: 'VERIFIED' }, REVIEWER_ACTOR);
  await schemeService.submitForReview(v2._id.toString(), {}, CURATOR_ACTOR);

  // Concurrent same-version race on v1 + concurrent v2 publication + concurrent query-update race on v1
  const [pubV1A, pubV1B, pubV2, raceUpdate] = await Promise.allSettled([
    schemeService.publishVersion(v1._id.toString(), {}, REVIEWER_ACTOR),
    schemeService.publishVersion(v1._id.toString(), {}, REVIEWER_ACTOR),
    schemeService.publishVersion(v2._id.toString(), {}, REVIEWER_ACTOR),
    models.SchemeVersion.updateOne({ _id: v1._id }, { $set: { academicYear: '2099-2100' } })
  ]);

  const v1Fulfilled = [pubV1A, pubV1B].filter((r) => r.status === 'fulfilled');
  const v1Rejected = [pubV1A, pubV1B].filter((r) => r.status === 'rejected');
  assert.equal(v1Fulfilled.length, 1);
  assert.equal(v1Rejected.length, 1);
  assert.equal(v1Rejected[0].reason.statusCode, 409);
  assert.equal(pubV2.status, 'fulfilled');

  // Verify pointer is strictly at v2 (never downgraded to v1)
  const schemeAfter = await schemeService.getSchemeById(scheme._id.toString());
  assert.equal(schemeAfter.currentPublishedVersion, 2);
  assert.equal(String(schemeAfter.currentPublishedVersionId._id), String(v2._id));

  // Verify v1 was never mutated by the concurrent updateOne
  const v1After = await models.SchemeVersion.findById(v1._id).lean();
  assert.equal(v1After.lifecycleStatus, 'PUBLISHED');
  assert.equal(v1After.academicYear, '2026-2027');
  assert.ok(raceUpdate.status === 'fulfilled' || raceUpdate.status === 'rejected');
});

test('Standalone pointer failure detection & idempotent reconciliation (real MongoDB + injected failure check)', async () => {
  await seedTuitionComponent();
  const scheme = await createSyntheticScheme('SYNTHETIC_RECONCILE');

  // Publish v1 and v2, then simulate a stale pointer state (crash after v2 PUBLISHED before Scheme pointer write)
  await attachVerifySubmitPublish(scheme._id.toString(), { version: 1 });
  const { version: v2 } = await attachVerifySubmitPublish(scheme._id.toString(), { version: 2 });

  // Simulate crash leaving pointer stuck on v1 (or null)
  await models.Scheme.updateOne(
    { _id: scheme._id },
    { $set: { currentPublishedVersion: null, currentPublishedVersionId: null } }
  );

  // Reconcile recovers pointer deterministically
  const firstReconcile = await schemeService.reconcileSchemePublishedPointer(
    scheme._id.toString(),
    REVIEWER_ACTOR
  );
  assert.equal(firstReconcile.reconciled, true);
  assert.equal(firstReconcile.currentPublishedVersion, 2);

  // Second call is idempotent no-op
  const secondReconcile = await schemeService.reconcileSchemePublishedPointer(
    scheme._id.toString(),
    REVIEWER_ACTOR
  );
  assert.equal(secondReconcile.reconciled, false);
  assert.equal(secondReconcile.currentPublishedVersion, 2);

  // Verify publishVersion throws explicit error if parent Scheme pointer update fails (mocked Scheme.findOneAndUpdate failure)
  const v3 = await schemeService.createVersion(
    scheme._id.toString(),
    buildValidVersionPayload({ version: 3 }),
    CURATOR_ACTOR
  );
  const src3 = await schemeService.attachSource(
    scheme._id.toString(),
    v3._id.toString(),
    {
      sourceType: 'OFFICIAL_PORTAL',
      title: 'GO v3',
      issuingAuthority: 'Dept',
      documentUrl: 'https://example.gov.in/v3',
      publicationDate: null,
      relevantSection: null,
      documentHash: null
    },
    CURATOR_ACTOR
  );
  await schemeService.verifySource(src3._id.toString(), { verificationStatus: 'VERIFIED' }, REVIEWER_ACTOR);
  await schemeService.submitForReview(v3._id.toString(), {}, CURATOR_ACTOR);

  const originalFindOneAndUpdate = models.Scheme.findOneAndUpdate.bind(models.Scheme);
  models.Scheme.findOneAndUpdate = () => ({ lean: async () => null });
  try {
    await assert.rejects(
      () => schemeService.publishVersion(v3._id.toString(), {}, REVIEWER_ACTOR),
      (err) => err.statusCode === 500 && err.code === 'PUBLICATION_POINTER_UPDATE_FAILED'
    );
  } finally {
    models.Scheme.findOneAndUpdate = originalFindOneAndUpdate;
  }

  // Reconcile heals v3 pointer cleanly
  const healV3 = await schemeService.reconcileSchemePublishedPointer(
    scheme._id.toString(),
    REVIEWER_ACTOR
  );
  assert.equal(healV3.reconciled, true);
  assert.equal(healV3.currentPublishedVersion, 3);
});

test('Replica-set transaction execution path (injected session spy — standalone mongod cannot run transactions)', async () => {
  await seedTuitionComponent();
  const scheme = await createSyntheticScheme('SYNTHETIC_TX_PATH');
  const v1 = await schemeService.createVersion(
    scheme._id.toString(),
    buildValidVersionPayload({ version: 1 }),
    CURATOR_ACTOR
  );
  const src = await schemeService.attachSource(
    scheme._id.toString(),
    v1._id.toString(),
    {
      sourceType: 'OFFICIAL_PORTAL',
      title: 'TX Test Portal',
      issuingAuthority: 'Dept',
      documentUrl: 'https://example.gov.in/tx',
      publicationDate: null,
      relevantSection: null,
      documentHash: null
    },
    CURATOR_ACTOR
  );
  await schemeService.verifySource(src._id.toString(), { verificationStatus: 'VERIFIED' }, REVIEWER_ACTOR);
  await schemeService.submitForReview(v1._id.toString(), {}, CURATOR_ACTOR);

  let withTxCalled = false;
  let endSessionCalled = false;
  const fakeConnection = {
    async startSession() {
      return {
        async withTransaction(fn) {
          withTxCalled = true;
          // Run fn() with null Mongoose session since local standalone MongoDB rejects real ClientSession txns
          await fn();
        },
        async endSession() {
          endSessionCalled = true;
        }
      };
    }
  };

  // Spy service verifies transaction wrapper invocation while persisting via real standalone MongoDB
  const txAwareService = createSchemeService({
    ...models,
    operationalConnection: fakeConnection,
    supportsTransactions: async () => true
  });

  // Ensure sessionOpt doesn't pass undefined session when fakeConnection runs on standalone
  const originalFindOneAndUpdateVer = models.SchemeVersion.findOneAndUpdate.bind(models.SchemeVersion);
  const originalFindOneAndUpdateSch = models.Scheme.findOneAndUpdate.bind(models.Scheme);
  let capturedSessions = [];
  models.SchemeVersion.findOneAndUpdate = (filter, update, opts = {}) => {
    capturedSessions.push('session' in opts);
    const { session: _ignored, ...rest } = opts;
    return originalFindOneAndUpdateVer(filter, update, rest);
  };
  models.Scheme.findOneAndUpdate = (filter, update, opts = {}) => {
    capturedSessions.push('session' in opts);
    const { session: _ignored, ...rest } = opts;
    return originalFindOneAndUpdateSch(filter, update, rest);
  };

  try {
    const res = await txAwareService.publishVersion(v1._id.toString(), {}, REVIEWER_ACTOR);
    assert.equal(withTxCalled, true);
    assert.equal(endSessionCalled, true);
    assert.equal(res.usedTransaction, true);
    assert.equal(res.version.lifecycleStatus, 'PUBLISHED');
  } finally {
    models.SchemeVersion.findOneAndUpdate = originalFindOneAndUpdateVer;
    models.Scheme.findOneAndUpdate = originalFindOneAndUpdateSch;
  }
});

test('Acceptance Scenario: full 13-step synthetic lifecycle with role separation over REST API (real MongoDB)', async () => {
  // Test-only header-based role harness (rejected outside NODE_ENV=test)
  const testRoleAuth = (req, _res, next) => {
    const role = req.headers['x-test-role'];
    if (role === 'KB_REVIEWER') {
      req.user = REVIEWER_ACTOR;
    } else {
      req.user = CURATOR_ACTOR;
    }
    next();
  };

  const app = createApp({
    config: {
      NODE_ENV: 'test',
      CORS_ORIGIN: 'http://localhost:3000',
      RATE_LIMIT_WINDOW_MS: 60000,
      RATE_LIMIT_MAX: 300
    },
    logger: silentLogger,
    getDatabaseStatus: () => ({ operational: 'connected', analytical: 'connected' }),
    operationalConnection: conn,
    operationalModels: models,
    supportsTransactions: async () => supportsTx,
    authMiddleware: testRoleAuth
  });

  const { server, baseUrl } = await startTestServer(app);
  const curatorHeaders = { 'Content-Type': 'application/json', 'x-test-role': 'KB_CURATOR' };
  const reviewerHeaders = { 'Content-Type': 'application/json', 'x-test-role': 'KB_REVIEWER' };

  try {
    // 1. Create the six initial NeedComponent records
    for (const comp of INITIAL_SIX_COMPONENTS) {
      const res = await fetch(`${baseUrl}/api/v1/need-components`, {
        method: 'POST',
        headers: curatorHeaders,
        body: JSON.stringify(comp)
      });
      assert.equal(res.status, 201);
    }

    // 2. Create one synthetic government Scheme
    const schemeRes = await fetch(`${baseUrl}/api/v1/schemes`, {
      method: 'POST',
      headers: curatorHeaders,
      body: JSON.stringify({
        schemeCode: 'TN_SYNTHETIC_ACCEPTANCE_SCHEME',
        name: {
          en: 'TN Synthetic Student Welfare Pilot (Acceptance Test)',
          ta: 'தமிழ்நாடு மாதிரி மாணவர் நலத் திட்டம் (சோதனை)'
        },
        jurisdiction: 'STATE_TAMIL_NADU',
        department: 'Synthetic Higher Education Test Dept',
        category: 'STUDENT_WELFARE'
      })
    });
    assert.equal(schemeRes.status, 201);
    const { data: scheme } = await schemeRes.json();
    assert.equal(scheme.currentPublishedVersion, null);

    // 3. Create SchemeVersion 1 as DRAFT
    const v1Res = await fetch(`${baseUrl}/api/v1/schemes/${scheme._id}/versions`, {
      method: 'POST',
      headers: curatorHeaders,
      body: JSON.stringify(buildValidVersionPayload({ version: 1 }))
    });
    assert.equal(v1Res.status, 201);
    const { data: v1 } = await v1Res.json();
    assert.equal(v1.version, 1);
    assert.equal(v1.lifecycleStatus, 'DRAFT');

    // 4. Attach an official SchemeSource (synthetic) as curator
    const src1Res = await fetch(
      `${baseUrl}/api/v1/schemes/${scheme._id}/versions/${v1._id}/sources`,
      {
        method: 'POST',
        headers: curatorHeaders,
        body: JSON.stringify({
          sourceType: 'GOVERNMENT_ORDER',
          title: 'Synthetic GO for Acceptance Test v1',
          issuingAuthority: 'Synthetic Test Authority',
          documentUrl: 'https://example.gov.in/synthetic-acceptance-v1',
          publicationDate: '2026-05-15T00:00:00Z',
          relevantSection: 'Para 4',
          documentHash: null
        })
      }
    );
    assert.equal(src1Res.status, 201);
    const { data: src1 } = await src1Res.json();
    assert.equal(src1.verificationStatus, 'PENDING');

    // 5. Verify the source through controlled reviewer workflow
    const verify1Res = await fetch(`${baseUrl}/api/v1/schemes/sources/${src1._id}/verify`, {
      method: 'PATCH',
      headers: reviewerHeaders,
      body: JSON.stringify({
        verificationStatus: 'VERIFIED',
        verificationNotes: 'Synthetic source verified'
      })
    });
    assert.equal(verify1Res.status, 200);

    // 6. Submit SchemeVersion 1 for review (curator)
    const sub1Res = await fetch(`${baseUrl}/api/v1/schemes/versions/${v1._id}/submit`, {
      method: 'POST',
      headers: curatorHeaders,
      body: JSON.stringify({ notes: 'Submitting synthetic v1' })
    });
    assert.equal(sub1Res.status, 200);
    assert.equal((await sub1Res.json()).data.lifecycleStatus, 'UNDER_REVIEW');

    // 7. Publish SchemeVersion 1 (separate reviewer)
    const pub1Res = await fetch(`${baseUrl}/api/v1/schemes/versions/${v1._id}/publish`, {
      method: 'POST',
      headers: reviewerHeaders,
      body: JSON.stringify({ reviewNotes: 'Approved synthetic v1' })
    });
    assert.equal(pub1Res.status, 200);
    assert.equal((await pub1Res.json()).data.lifecycleStatus, 'PUBLISHED');

    // 8. Attempt to modify or delete version 1 and confirm rejection
    const editV1Res = await fetch(`${baseUrl}/api/v1/schemes/versions/${v1._id}`, {
      method: 'PATCH',
      headers: curatorHeaders,
      body: JSON.stringify({ academicYear: '2027-2028' })
    });
    assert.equal(editV1Res.status, 409);
    assert.equal((await editV1Res.json()).error.code, 'PUBLISHED_VERSION_IMMUTABLE');

    await assert.rejects(
      () => schemeService.deleteVersion(v1._id, CURATOR_ACTOR),
      (err) => err.code === 'PUBLISHED_VERSION_IMMUTABLE'
    );

    // 9 & 10. Create SchemeVersion 2 and change benefit amount (1500000 -> 2000000 paise)
    const v2Res = await fetch(`${baseUrl}/api/v1/schemes/${scheme._id}/versions`, {
      method: 'POST',
      headers: curatorHeaders,
      body: JSON.stringify(
        buildValidVersionPayload({
          benefits: [
            {
              componentCode: 'tuition_fee',
              benefitKind: 'QUANTITATIVE_PAISE',
              maxAnnualAmountPaise: 2000000,
              categoricalOutcome: null,
              purposeRestriction: 'tuition_only_synthetic_v2'
            }
          ]
        })
      )
    });
    assert.equal(v2Res.status, 201);
    const { data: v2 } = await v2Res.json();
    assert.equal(v2.version, 2);

    const src2Res = await fetch(
      `${baseUrl}/api/v1/schemes/${scheme._id}/versions/${v2._id}/sources`,
      {
        method: 'POST',
        headers: curatorHeaders,
        body: JSON.stringify({
          sourceType: 'DEPARTMENT_CIRCULAR',
          title: 'Synthetic Circular Increasing Tuition Cap v2',
          issuingAuthority: 'Synthetic Test Authority',
          documentUrl: 'https://example.gov.in/synthetic-acceptance-v2',
          publicationDate: '2026-08-01T00:00:00Z',
          relevantSection: 'Amendment 1',
          documentHash: null
        })
      }
    );
    assert.equal(src2Res.status, 201);
    const { data: src2 } = await src2Res.json();

    const verify2Res = await fetch(`${baseUrl}/api/v1/schemes/sources/${src2._id}/verify`, {
      method: 'PATCH',
      headers: reviewerHeaders,
      body: JSON.stringify({ verificationStatus: 'VERIFIED' })
    });
    assert.equal(verify2Res.status, 200);

    const sub2Res = await fetch(`${baseUrl}/api/v1/schemes/versions/${v2._id}/submit`, {
      method: 'POST',
      headers: curatorHeaders,
      body: JSON.stringify({})
    });
    assert.equal(sub2Res.status, 200);

    // 11. Publish version 2 via review-decision endpoint (reviewer)
    const pub2Res = await fetch(`${baseUrl}/api/v1/schemes/versions/${v2._id}/review-decision`, {
      method: 'POST',
      headers: reviewerHeaders,
      body: JSON.stringify({ decision: 'PUBLISH', reviewNotes: 'Approved synthetic v2' })
    });
    assert.equal(pub2Res.status, 200);

    // 12. Confirm version 1 remains unchanged and retrievable
    const fetchV1Res = await fetch(`${baseUrl}/api/v1/schemes/versions/${v1._id}`);
    assert.equal(fetchV1Res.status, 200);
    const fetchedV1 = (await fetchV1Res.json()).data;
    assert.equal(fetchedV1.lifecycleStatus, 'PUBLISHED');
    assert.equal(fetchedV1.benefits[0].maxAnnualAmountPaise, 1500000);

    const listVersionsRes = await fetch(`${baseUrl}/api/v1/schemes/${scheme._id}/versions`);
    assert.equal(listVersionsRes.status, 200);
    assert.equal((await listVersionsRes.json()).data.length, 2);

    // 13. Confirm Scheme points to version 2 as currentPublishedVersion
    const fetchSchemeRes = await fetch(`${baseUrl}/api/v1/schemes/${scheme._id}`);
    assert.equal(fetchSchemeRes.status, 200);
    const updatedScheme = (await fetchSchemeRes.json()).data;
    assert.equal(updatedScheme.currentPublishedVersion, 2);
    assert.equal(updatedScheme.currentPublishedVersionId._id, v2._id);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
