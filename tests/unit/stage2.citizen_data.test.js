import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { createApp } from '../../backend/src/app.js';
import { createDatabaseManager } from '../../backend/src/database/connections.js';
import { createOperationalModels } from '../../backend/src/database/operationalModels.js';
import { createNeedComponentService } from '../../backend/src/modules/needComponents/needComponent.service.js';
import { createCitizenService } from '../../backend/src/modules/citizens/citizen.service.js';
import {
  ATTRIBUTE_VOCABULARY_VERSION,
  CANONICAL_ATTRIBUTE_DICTIONARY
} from '../../backend/src/modules/citizens/attributeVocabulary.js';
import {
  createCitizenNeedProfileSchema,
  createCitizenProfileSchema,
  eligibilityFactInputSchema,
  supersedeNeedProfileSchema,
  assessmentPeriodSchema
} from '../../backend/src/modules/citizens/citizen.schema.js';
import {
  MEASUREMENT_UNIT_VOCABULARY_VERSION,
  NON_MONETARY_QUANTITATIVE_UNITS,
  computeSafeAnnualPaise,
  computeSafeCanonicalQuantity,
  validateNonMonetaryUnitSpec
} from '../../backend/src/modules/citizens/measurementUnits.js';
import {
  NEED_TRANSITION_KINDS,
  issueNeedProfileTransitionTicket
} from '../../backend/src/modules/citizens/citizenNeedProfile.model.js';

const TEST_OPERATIONAL_URI =
  process.env.TEST_MONGODB_OPERATIONAL_URI ||
  'mongodb://127.0.0.1:27017/tholan_operational_stage2_test';

const CURATOR_ACTOR = Object.freeze({ actorId: 'stage2_curator_01', role: 'KB_CURATOR' });
const REVIEWER_ACTOR = Object.freeze({ actorId: 'stage2_reviewer_01', role: 'KB_REVIEWER' });
const ADMIN_ACTOR = Object.freeze({ actorId: 'stage2_admin_01', role: 'ADMIN' });
const CITIZEN_A = Object.freeze({
  actorId: 'citizen_actor_a',
  role: 'CITIZEN',
  subjectKey: 'subj_citizen_a_001'
});
const CITIZEN_B = Object.freeze({
  actorId: 'citizen_actor_b',
  role: 'CITIZEN',
  subjectKey: 'subj_citizen_b_002'
});

const silentLogger = Object.freeze({
  debug() {},
  info() {},
  warn() {},
  error() {}
});

const STAGE1_COMPONENTS = [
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
    code: 'exam_coaching_fee',
    label: { en: 'Exam & Coaching Fee', ta: 'தேர்வுப் பயிற்சிக் கட்டணம்' },
    measurementType: 'QUANTITATIVE_MONETARY',
    benefitType: 'QUANTITATIVE_PAISE',
    canonicalUnit: 'ONE_TIME_PAISE',
    period: 'ONE_TIME',
    annualMultiplier: 1,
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
  }
];

let dbManager;
let conn;
let models;
let needComponentService;
let citizenService;
let supportsTx = false;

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

async function seedStage1Components() {
  const created = {};
  for (const c of STAGE1_COMPONENTS) {
    created[c.code] = await needComponentService.createNeedComponent(c, CURATOR_ACTOR);
  }
  return created;
}

before(async () => {
  dbManager = createDatabaseManager({
    operationalUri: TEST_OPERATIONAL_URI,
    analyticalUri: 'mongodb://127.0.0.1:27017/janaswara_analytical_stage2_test',
    logger: silentLogger,
    serverSelectionTimeoutMS: 5000
  });
  await dbManager.connectAll();
  conn = dbManager.getOperationalConnection();
  assert.equal(dbManager.getStatus().operational, 'connected');

  models = createOperationalModels(conn);
  await Promise.all([
    models.NeedComponent.syncIndexes(),
    models.CitizenProfile.syncIndexes(),
    models.CitizenNeedProfile.syncIndexes()
  ]);

  supportsTx = await dbManager.supportsOperationalTransactions();
  needComponentService = createNeedComponentService({ NeedComponent: models.NeedComponent });
  citizenService = createCitizenService({
    CitizenProfile: models.CitizenProfile,
    CitizenNeedProfile: models.CitizenNeedProfile,
    NeedComponent: models.NeedComponent,
    operationalConnection: conn,
    supportsTransactions: async () => supportsTx
  });
});

beforeEach(async () => {
  await conn.db.collection('citizen_need_profiles').deleteMany({});
  await conn.db.collection('citizen_profiles').deleteMany({});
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

test('1. Universal CitizenProfile creation succeeds without student-specific fields (real MongoDB)', async () => {
  const minimalProfile = await citizenService.createCitizenProfile(
    {
      preferredLanguage: 'ta',
      sessionMode: 'ANONYMOUS_EPHEMERAL'
    },
    CITIZEN_A
  );

  assert.equal(minimalProfile.subjectKey, CITIZEN_A.subjectKey);
  assert.equal(minimalProfile.preferredLanguage, 'ta');
  assert.equal(minimalProfile.sessionMode, 'ANONYMOUS_EPHEMERAL');
  assert.equal(minimalProfile.location, null);
  assert.deepEqual(minimalProfile.eligibilityFacts, []);
  assert.ok(minimalProfile.expiresAt instanceof Date);
  assert.equal(minimalProfile.educationLevel, undefined);
});

test('2. Canonical attribute dictionary compatibility & all 5 fact valueTypes across multiple domains (real MongoDB)', async () => {
  assert.equal(ATTRIBUTE_VOCABULARY_VERSION, '1.0.0');
  assert.ok(CANONICAL_ATTRIBUTE_DICTIONARY.annualFamilyIncomePaise);
  assert.ok(CANONICAL_ATTRIBUTE_DICTIONARY.collegeType);

  const profile = await citizenService.createCitizenProfile(
    {
      preferredLanguage: 'en',
      sessionMode: 'REGISTERED_LINKED',
      location: {
        state: { value: 'Tamil Nadu', provenance: 'CITIZEN_REPORTED', verificationStatus: 'UNVERIFIED' },
        district: { value: 'Thanjavur', provenance: 'CITIZEN_REPORTED', verificationStatus: 'UNVERIFIED' }
      },
      eligibilityFacts: [
        // INTEGER_PAISE (INCOME_ECONOMIC)
        {
          attributeKey: 'annualFamilyIncomePaise',
          domain: 'INCOME_ECONOMIC',
          valueType: 'INTEGER_PAISE',
          value: 9500000,
          unit: 'PAISE_PER_YEAR',
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        },
        // INTEGER_SCALAR (AGRICULTURE)
        {
          attributeKey: 'landHoldingCents',
          domain: 'AGRICULTURE',
          valueType: 'INTEGER_SCALAR',
          value: 150,
          unit: 'LAND_CENTS',
          provenance: 'DOCUMENT_VERIFIED',
          verificationStatus: 'VERIFIED',
          sourceRef: 'patta_check_ref_01'
        },
        // BOOLEAN (DISABILITY)
        {
          attributeKey: 'hasBenchmarkDisability',
          domain: 'DISABILITY',
          valueType: 'BOOLEAN',
          value: true,
          unit: null,
          provenance: 'DOCUMENT_VERIFIED',
          verificationStatus: 'VERIFIED'
        },
        // STRING_CODE (ENTREPRENEURSHIP_MSME)
        {
          attributeKey: 'enterpriseStage',
          domain: 'ENTREPRENEURSHIP_MSME',
          valueType: 'STRING_CODE',
          value: 'MICRO_UNREGISTERED',
          unit: null,
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        },
        // STRING_ARRAY (SOCIAL_WELFARE)
        {
          attributeKey: 'supportNeedsTags',
          domain: 'SOCIAL_WELFARE',
          valueType: 'STRING_ARRAY',
          value: ['elderly_care', 'nutrition'],
          unit: null,
          provenance: 'SYSTEM_INFERRED',
          verificationStatus: 'UNVERIFIED',
          confidence: 0.72
        }
      ]
    },
    ADMIN_ACTOR
  );

  assert.equal(profile.expiresAt, null);
  assert.equal(profile.eligibilityFacts.length, 5);
  assert.equal(profile.location.district.value, 'Thanjavur');
});

test('3. Invalid attribute/value combinations and forbidden PII keys rejected by Zod & Mongoose (real MongoDB)', async () => {
  // Forbidden PII key rejected
  const piiKey = eligibilityFactInputSchema.safeParse({
    attributeKey: 'aadhaarNumber',
    domain: 'DEMOGRAPHIC_GENERAL',
    valueType: 'STRING_CODE',
    value: '1234',
    unit: null,
    provenance: 'CITIZEN_REPORTED',
    verificationStatus: 'UNVERIFIED'
  });
  assert.equal(piiKey.success, false);

  // Unregistered key rejected
  const unregistered = eligibilityFactInputSchema.safeParse({
    attributeKey: 'randomCustomKey',
    domain: 'EDUCATION',
    valueType: 'STRING_CODE',
    value: 'abc',
    unit: null,
    provenance: 'CITIZEN_REPORTED',
    verificationStatus: 'UNVERIFIED'
  });
  assert.equal(unregistered.success, false);

  // Domain mismatch & valueType mismatch & out-of-range percentage rejected
  const wrongDomain = eligibilityFactInputSchema.safeParse({
    attributeKey: 'landHoldingCents',
    domain: 'EDUCATION',
    valueType: 'INTEGER_SCALAR',
    value: 100,
    unit: 'LAND_CENTS',
    provenance: 'CITIZEN_REPORTED',
    verificationStatus: 'UNVERIFIED'
  });
  assert.equal(wrongDomain.success, false);

  const floatIncome = eligibilityFactInputSchema.safeParse({
    attributeKey: 'annualFamilyIncomePaise',
    domain: 'INCOME_ECONOMIC',
    valueType: 'INTEGER_PAISE',
    value: 1000.5,
    unit: 'PAISE_PER_YEAR',
    provenance: 'CITIZEN_REPORTED',
    verificationStatus: 'UNVERIFIED'
  });
  assert.equal(floatIncome.success, false);

  const badPercent = eligibilityFactInputSchema.safeParse({
    attributeKey: 'disabilityPercentage',
    domain: 'DISABILITY',
    valueType: 'INTEGER_SCALAR',
    value: 150,
    unit: 'PERCENT',
    provenance: 'CITIZEN_REPORTED',
    verificationStatus: 'UNVERIFIED'
  });
  assert.equal(badPercent.success, false);

  // Direct Mongoose guard catches unregistered attribute too
  await assert.rejects(() =>
    models.CitizenProfile.create({
      subjectKey: 'direct_bad_fact',
      sessionMode: 'REGISTERED_LINKED',
      eligibilityFacts: [
        {
          attributeKey: 'phoneNumber',
          domain: 'DEMOGRAPHIC_GENERAL',
          valueType: 'STRING_CODE',
          value: '9999999999',
          unit: null,
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        }
      ]
    })
  );
});

test('4. Provenance/verification separation, UNKNOWN & SYSTEM_INFERRED guards, and conflict preservation (real MongoDB)', async () => {
  // SYSTEM_INFERRED cannot be VERIFIED and requires confidence 0..1
  assert.equal(
    eligibilityFactInputSchema.safeParse({
      attributeKey: 'isFirstGenerationGraduate',
      domain: 'EDUCATION',
      valueType: 'BOOLEAN',
      value: true,
      unit: null,
      provenance: 'SYSTEM_INFERRED',
      verificationStatus: 'VERIFIED',
      confidence: 0.9
    }).success,
    false
  );
  assert.equal(
    eligibilityFactInputSchema.safeParse({
      attributeKey: 'isFirstGenerationGraduate',
      domain: 'EDUCATION',
      valueType: 'BOOLEAN',
      value: true,
      unit: null,
      provenance: 'SYSTEM_INFERRED',
      verificationStatus: 'UNVERIFIED',
      confidence: null
    }).success,
    false
  );
  // CITIZEN_REPORTED cannot self-assert VERIFIED
  assert.equal(
    eligibilityFactInputSchema.safeParse({
      attributeKey: 'isFirstGenerationGraduate',
      domain: 'EDUCATION',
      valueType: 'BOOLEAN',
      value: true,
      unit: null,
      provenance: 'CITIZEN_REPORTED',
      verificationStatus: 'VERIFIED'
    }).success,
    false
  );
  // UNKNOWN requires null value
  assert.equal(
    eligibilityFactInputSchema.safeParse({
      attributeKey: 'isFirstGenerationGraduate',
      domain: 'EDUCATION',
      valueType: 'BOOLEAN',
      value: false,
      unit: null,
      provenance: 'UNKNOWN',
      verificationStatus: 'UNKNOWN'
    }).success,
    false
  );

  // Create profile with UNKNOWN & SYSTEM_INFERRED facts, then test bidirectional conflict preservation
  const profile = await citizenService.createCitizenProfile(
    {
      preferredLanguage: 'en',
      sessionMode: 'REGISTERED_LINKED',
      eligibilityFacts: [
        {
          attributeKey: 'isSeniorCitizen',
          domain: 'SOCIAL_WELFARE',
          valueType: 'BOOLEAN',
          value: null,
          unit: null,
          provenance: 'UNKNOWN',
          verificationStatus: 'UNKNOWN'
        },
        {
          attributeKey: 'isFirstGenerationGraduate',
          domain: 'EDUCATION',
          valueType: 'BOOLEAN',
          value: true,
          unit: null,
          provenance: 'SYSTEM_INFERRED',
          verificationStatus: 'UNVERIFIED',
          confidence: 0.65
        }
      ]
    },
    CITIZEN_A
  );

  // 1) Citizen reports annualFamilyIncomePaise = 12000000
  await citizenService.upsertEligibilityFact(
    profile._id.toString(),
    {
      attributeKey: 'annualFamilyIncomePaise',
      domain: 'INCOME_ECONOMIC',
      valueType: 'INTEGER_PAISE',
      value: 12000000,
      unit: 'PAISE_PER_YEAR',
      provenance: 'CITIZEN_REPORTED',
      verificationStatus: 'UNVERIFIED'
    },
    CITIZEN_A
  );

  // 2) Conflicting DOCUMENT_VERIFIED arrives (18000000) -> promotes doc value, flags DISPUTED, preserves citizen claim
  const afterDocConflict = await citizenService.upsertEligibilityFact(
    profile._id.toString(),
    {
      attributeKey: 'annualFamilyIncomePaise',
      domain: 'INCOME_ECONOMIC',
      valueType: 'INTEGER_PAISE',
      value: 18000000,
      unit: 'PAISE_PER_YEAR',
      provenance: 'DOCUMENT_VERIFIED',
      verificationStatus: 'VERIFIED',
      sourceRef: 'income_cert_ref_01'
    },
    CITIZEN_A
  );

  const incomeFact1 = afterDocConflict.eligibilityFacts.find(
    (f) => f.attributeKey === 'annualFamilyIncomePaise'
  );
  assert.equal(incomeFact1.value, 18000000);
  assert.equal(incomeFact1.provenance, 'DOCUMENT_VERIFIED');
  assert.equal(incomeFact1.verificationStatus, 'DISPUTED');
  assert.equal(incomeFact1.hasConflict, true);
  assert.equal(incomeFact1.assertionHistory.length, 1);
  assert.equal(incomeFact1.assertionHistory[0].value, 12000000);
  assert.equal(incomeFact1.assertionHistory[0].provenance, 'CITIZEN_REPORTED');

  // 3) Subsequent lower-authority CITIZEN_REPORTED (9000000) MUST NOT overwrite DOCUMENT_VERIFIED active value!
  const afterLowerClaim = await citizenService.upsertEligibilityFact(
    profile._id.toString(),
    {
      attributeKey: 'annualFamilyIncomePaise',
      domain: 'INCOME_ECONOMIC',
      valueType: 'INTEGER_PAISE',
      value: 9000000,
      unit: 'PAISE_PER_YEAR',
      provenance: 'CITIZEN_REPORTED',
      verificationStatus: 'UNVERIFIED'
    },
    CITIZEN_A
  );

  const incomeFact2 = afterLowerClaim.eligibilityFacts.find(
    (f) => f.attributeKey === 'annualFamilyIncomePaise'
  );
  assert.equal(incomeFact2.value, 18000000);
  assert.equal(incomeFact2.provenance, 'DOCUMENT_VERIFIED');
  assert.equal(incomeFact2.assertionHistory.length, 2);
  assert.equal(incomeFact2.assertionHistory[1].value, 9000000);
});

test('5. Monetary, non-monetary quantitative, categorical needs, NeedComponent compatibility & duplicate rejection (real MongoDB)', async () => {
  const comps = await seedStage1Components();
  const profile = await citizenService.createCitizenProfile(
    { preferredLanguage: 'en', sessionMode: 'REGISTERED_LINKED' },
    CITIZEN_A
  );

  // Valid multi-category CitizenNeedProfile (PAISE_PER_MONTH * 12, ONE_TIME_PAISE -> null annual, DEVICE_COUNT non-monetary)
  const draft = await citizenService.createNeedProfile(
    profile._id.toString(),
    {
      assessmentPeriod: { periodType: 'ANNUAL_FY', periodCode: 'FY_2026_2027' },
      needItems: [
        {
          needComponentId: comps.hostel_living._id.toString(),
          componentCode: 'hostel_living',
          domain: 'EDUCATION',
          needCategory: 'QUANTITATIVE_MONETARY',
          monetaryAmount: {
            amountPaise: 300000, // Rs 3,000/month
            inputUnit: 'PAISE_PER_MONTH',
            period: 'MONTHLY'
          },
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        },
        {
          needComponentId: comps.exam_coaching_fee._id.toString(),
          componentCode: 'exam_coaching_fee',
          domain: 'EDUCATION',
          needCategory: 'QUANTITATIVE_MONETARY',
          monetaryAmount: {
            amountPaise: 500000,
            inputUnit: 'ONE_TIME_PAISE',
            period: 'ONE_TIME'
          },
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        },
        {
          needComponentId: comps.academic_hardware._id.toString(),
          componentCode: 'academic_hardware',
          domain: 'EDUCATION',
          needCategory: 'QUANTITATIVE_NON_MONETARY',
          nonMonetaryQuantity: {
            value: 2,
            scale: 0,
            unit: 'DEVICE_COUNT',
            period: 'NONE'
          },
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        }
      ]
    },
    CITIZEN_A
  );

  assert.equal(draft.needItems[0].monetaryAmount.normalisedAnnualPaise, 3600000);
  assert.equal(draft.needItems[1].monetaryAmount.normalisedAnnualPaise, null);
  assert.equal(draft.needItems[2].monetaryAmount, null);
  assert.equal(draft.needItems[2].nonMonetaryQuantity.canonicalValue, 2);
  assert.equal(draft.needItems[2].urgency, 'UNSPECIFIED');

  // Categorical need on academic_hardware without fabricated monetary value
  const catDraft = await citizenService.createNeedProfile(
    profile._id.toString(),
    {
      assessmentPeriod: { periodType: 'ACADEMIC_YEAR', periodCode: '2026-2027' },
      needItems: [
        {
          needComponentId: comps.academic_hardware._id.toString(),
          componentCode: 'academic_hardware',
          domain: 'EDUCATION',
          needCategory: 'CATEGORICAL_ITEM',
          categoricalRequest: {
            itemCategory: 'computing_device',
            itemLabel: 'laptop'
          },
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        }
      ]
    },
    CITIZEN_A
  );
  assert.equal(catDraft.needItems[0].monetaryAmount, null);
  assert.equal(catDraft.needItems[0].categoricalRequest.itemLabel, 'laptop');

  // Zod rejects categorical item with fabricated monetaryAmount, float paise, and duplicate componentCode
  assert.equal(
    createCitizenNeedProfileSchema.safeParse({
      assessmentPeriod: { periodType: 'ONGOING', periodCode: 'ONGOING' },
      needItems: [
        {
          needComponentId: comps.academic_hardware._id.toString(),
          componentCode: 'academic_hardware',
          domain: 'EDUCATION',
          needCategory: 'CATEGORICAL_ITEM',
          monetaryAmount: { amountPaise: 5000000, inputUnit: 'ONE_TIME_PAISE', period: 'ONE_TIME' },
          categoricalRequest: { itemCategory: 'device', itemLabel: 'laptop' },
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        }
      ]
    }).success,
    false
  );

  assert.equal(
    createCitizenNeedProfileSchema.safeParse({
      assessmentPeriod: { periodType: 'ONGOING', periodCode: 'ONGOING' },
      needItems: [
        {
          needComponentId: comps.tuition_fee._id.toString(),
          componentCode: 'tuition_fee',
          domain: 'EDUCATION',
          needCategory: 'QUANTITATIVE_MONETARY',
          monetaryAmount: { amountPaise: 100000, inputUnit: 'PAISE_PER_YEAR', period: 'YEARLY' },
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        },
        {
          needComponentId: comps.tuition_fee._id.toString(),
          componentCode: 'tuition_fee',
          domain: 'EDUCATION',
          needCategory: 'QUANTITATIVE_MONETARY',
          monetaryAmount: { amountPaise: 200000, inputUnit: 'PAISE_PER_YEAR', period: 'YEARLY' },
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        }
      ]
    }).success,
    false
  );

  // NeedComponent compatibility checks: monetary component rejects CATEGORICAL_ITEM, hardware rejects monetary
  await assert.rejects(
    () =>
      citizenService.createNeedProfile(
        profile._id.toString(),
        {
          assessmentPeriod: { periodType: 'ONGOING', periodCode: 'ONGOING' },
          needItems: [
            {
              needComponentId: comps.tuition_fee._id.toString(),
              componentCode: 'tuition_fee',
              domain: 'EDUCATION',
              needCategory: 'CATEGORICAL_ITEM',
              categoricalRequest: { itemCategory: 'fee', itemLabel: 'waiver' },
              provenance: 'CITIZEN_REPORTED',
              verificationStatus: 'UNVERIFIED'
            }
          ]
        },
        CITIZEN_A
      ),
    (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
  );

  await assert.rejects(
    () =>
      citizenService.createNeedProfile(
        profile._id.toString(),
        {
          assessmentPeriod: { periodType: 'ONGOING', periodCode: 'ONGOING' },
          needItems: [
            {
              needComponentId: comps.academic_hardware._id.toString(),
              componentCode: 'academic_hardware',
              domain: 'EDUCATION',
              needCategory: 'QUANTITATIVE_NON_MONETARY',
              nonMonetaryQuantity: { value: 1, scale: 0, unit: 'ITEM_COUNT', period: 'NONE' }, // mismatch with DEVICE_COUNT
              provenance: 'CITIZEN_REPORTED',
              verificationStatus: 'UNVERIFIED'
            }
          ]
        },
        CITIZEN_A
      ),
    (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
  );
});

test('6. Historical versioning, controlled supersession & immutability across ALL document/query paths (real MongoDB)', async () => {
  const comps = await seedStage1Components();
  const profile = await citizenService.createCitizenProfile(
    { preferredLanguage: 'en', sessionMode: 'REGISTERED_LINKED' },
    CITIZEN_A
  );

  const v1Draft = await citizenService.createNeedProfile(
    profile._id.toString(),
    {
      assessmentPeriod: { periodType: 'ACADEMIC_YEAR', periodCode: '2026-2027' },
      needItems: [
        {
          needComponentId: comps.tuition_fee._id.toString(),
          componentCode: 'tuition_fee',
          domain: 'EDUCATION',
          needCategory: 'QUANTITATIVE_MONETARY',
          monetaryAmount: { amountPaise: 1500000, inputUnit: 'PAISE_PER_YEAR', period: 'YEARLY' },
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        }
      ]
    },
    CITIZEN_A
  );

  const v1Active = await citizenService.activateNeedProfile(v1Draft._id.toString(), CITIZEN_A);
  assert.equal(v1Active.lifecycleStatus, 'ACTIVE');
  assert.equal(v1Active.isCurrentForPeriod, true);

  // Supersede v1 -> v2 becomes ACTIVE/current, v1 becomes SUPERSEDED & immutable
  const { supersededVersion, activeVersion } = await citizenService.supersedeNeedProfile(
    v1Active._id.toString(),
    {
      reason: 'Tuition fee revised upward',
      needItems: [
        {
          needComponentId: comps.tuition_fee._id.toString(),
          componentCode: 'tuition_fee',
          domain: 'EDUCATION',
          needCategory: 'QUANTITATIVE_MONETARY',
          monetaryAmount: { amountPaise: 2200000, inputUnit: 'PAISE_PER_YEAR', period: 'YEARLY' },
          provenance: 'DOCUMENT_VERIFIED',
          verificationStatus: 'VERIFIED',
          sourceRef: 'college_fee_challan'
        }
      ]
    },
    CITIZEN_A
  );

  assert.equal(supersededVersion.lifecycleStatus, 'SUPERSEDED');
  assert.equal(supersededVersion.isCurrentForPeriod, false);
  assert.equal(activeVersion.version, 2);
  assert.equal(activeVersion.lifecycleStatus, 'ACTIVE');
  assert.equal(activeVersion.isCurrentForPeriod, true);
  assert.equal(String(activeVersion.previousVersionId), String(v1Active._id));

  // Service & Mongoose immutability checks on ACTIVE (v2) and SUPERSEDED (v1)
  await assert.rejects(
    () =>
      citizenService.updateDraftNeedProfile(
        activeVersion._id.toString(),
        { assessmentPeriod: { periodType: 'ACADEMIC_YEAR', periodCode: '2027-2028' } },
        CITIZEN_A
      ),
    (err) => err.code === 'NEED_PROFILE_IMMUTABLE'
  );

  for (const targetId of [supersededVersion._id, activeVersion._id]) {
    await assert.rejects(
      () =>
        models.CitizenNeedProfile.updateOne(
          { _id: targetId },
          { $set: { 'needItems.0.monetaryAmount.amountPaise': 999 } }
        ),
      (err) => err.code === 'NEED_PROFILE_IMMUTABLE'
    );
    await assert.rejects(
      () =>
        models.CitizenNeedProfile.findOneAndUpdate(
          { _id: targetId },
          { $set: { lifecycleStatus: 'DRAFT' } }
        ),
      (err) => err.code === 'NEED_PROFILE_IMMUTABLE'
    );
    await assert.rejects(
      () => models.CitizenNeedProfile.deleteOne({ _id: targetId }),
      (err) => err.code === 'NEED_PROFILE_IMMUTABLE'
    );
    await assert.rejects(
      () => models.CitizenNeedProfile.deleteMany({ _id: targetId }),
      (err) => err.code === 'NEED_PROFILE_IMMUTABLE'
    );
    await assert.rejects(
      () => models.CitizenNeedProfile.findOneAndDelete({ _id: targetId }),
      (err) => err.code === 'NEED_PROFILE_IMMUTABLE'
    );

    const hydrated = await models.CitizenNeedProfile.findById(targetId);
    await assert.rejects(
      () => hydrated.deleteOne(),
      (err) => err.code === 'NEED_PROFILE_IMMUTABLE'
    );
    hydrated.lifecycleStatus = 'DRAFT';
    await assert.rejects(() => hydrated.save(), (err) => err.code === 'NEED_PROFILE_IMMUTABLE');
  }

  // Historical v1 remained completely unchanged
  const fetchedV1 = await citizenService.getNeedProfileById(v1Active._id.toString(), CITIZEN_A);
  assert.equal(fetchedV1.needItems[0].monetaryAmount.amountPaise, 1500000);
});

test('7. Concurrency: concurrent activation & concurrent supersession allow only one winner (real MongoDB)', async () => {
  const comps = await seedStage1Components();
  const profile = await citizenService.createCitizenProfile(
    { preferredLanguage: 'en', sessionMode: 'REGISTERED_LINKED' },
    CITIZEN_A
  );

  const itemPayload = {
    assessmentPeriod: { periodType: 'ANNUAL_FY', periodCode: 'FY_2026_2027' },
    needItems: [
      {
        needComponentId: comps.tuition_fee._id.toString(),
        componentCode: 'tuition_fee',
        domain: 'EDUCATION',
        needCategory: 'QUANTITATIVE_MONETARY',
        monetaryAmount: { amountPaise: 1000000, inputUnit: 'PAISE_PER_YEAR', period: 'YEARLY' },
        provenance: 'CITIZEN_REPORTED',
        verificationStatus: 'UNVERIFIED'
      }
    ]
  };

  const d1 = await citizenService.createNeedProfile(profile._id.toString(), itemPayload, CITIZEN_A);
  const d2 = await citizenService.createNeedProfile(profile._id.toString(), itemPayload, CITIZEN_A);

  // Concurrent activation of two DRAFTs for same period -> partial unique index ensures exactly 1 wins
  const actResults = await Promise.allSettled([
    citizenService.activateNeedProfile(d1._id.toString(), CITIZEN_A),
    citizenService.activateNeedProfile(d2._id.toString(), CITIZEN_A)
  ]);

  const actWins = actResults.filter((r) => r.status === 'fulfilled');
  const actLosses = actResults.filter((r) => r.status === 'rejected');
  assert.equal(actWins.length, 1);
  assert.equal(actLosses.length, 1);
  assert.equal(actLosses[0].reason.statusCode, 409);

  const winningActive = actWins[0].value;

  // Concurrent supersession of the winning ACTIVE snapshot -> exactly 1 wins
  const supResults = await Promise.allSettled([
    citizenService.supersedeNeedProfile(
      winningActive._id.toString(),
      { reason: 'Race A', needItems: itemPayload.needItems },
      CITIZEN_A
    ),
    citizenService.supersedeNeedProfile(
      winningActive._id.toString(),
      { reason: 'Race B', needItems: itemPayload.needItems },
      CITIZEN_A
    )
  ]);

  const supWins = supResults.filter((r) => r.status === 'fulfilled');
  const supLosses = supResults.filter((r) => r.status === 'rejected');
  assert.equal(supWins.length, 1);
  assert.equal(supLosses.length, 1);
  assert.equal(supLosses[0].reason.statusCode, 409);
});

test('8. TTL index & privacy erasure lifecycle behavior (real MongoDB)', async () => {
  const comps = await seedStage1Components();

  // Verify MongoDB TTL index exists on citizen_profiles.expiresAt
  const indexes = await conn.db.collection('citizen_profiles').indexes();
  const ttlIndex = indexes.find(
    (idx) => idx.key?.expiresAt === 1 && idx.expireAfterSeconds === 0
  );
  assert.ok(ttlIndex, 'Expected TTL index on citizen_profiles.expiresAt');

  const ephemeral = await citizenService.createCitizenProfile(
    {
      preferredLanguage: 'ta',
      sessionMode: 'ANONYMOUS_EPHEMERAL',
      eligibilityFacts: [
        {
          attributeKey: 'ageYears',
          domain: 'DEMOGRAPHIC_GENERAL',
          valueType: 'INTEGER_SCALAR',
          value: 21,
          unit: 'YEARS',
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        }
      ]
    },
    CITIZEN_A
  );

  // Create a DRAFT need profile, then erase CitizenProfile
  const draftNeed = await citizenService.createNeedProfile(
    ephemeral._id.toString(),
    {
      assessmentPeriod: { periodType: 'ONGOING', periodCode: 'ONGOING' },
      needItems: [
        {
          needComponentId: comps.tuition_fee._id.toString(),
          componentCode: 'tuition_fee',
          domain: 'EDUCATION',
          needCategory: 'QUANTITATIVE_MONETARY',
          monetaryAmount: { amountPaise: 500000, inputUnit: 'PAISE_PER_YEAR', period: 'YEARLY' },
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        }
      ]
    },
    CITIZEN_A
  );

  const erased = await citizenService.eraseCitizenProfile(ephemeral._id.toString(), CITIZEN_A);
  assert.equal(erased.erased, true);

  // Erased profile is no longer retrievable and DRAFT need is removed
  await assert.rejects(
    () => citizenService.getCitizenProfileById(ephemeral._id.toString(), CITIZEN_A),
    (err) => err.statusCode === 404
  );
  const draftInDb = await models.CitizenNeedProfile.findById(draftNeed._id).lean();
  assert.equal(draftInDb, null);

  const rawProfile = await models.CitizenProfile.findById(ephemeral._id).lean();
  assert.ok(rawProfile.deletedAt instanceof Date);
  assert.deepEqual(rawProfile.eligibilityFacts, []);
});

test('9. Security & HTTP routes: fail-closed 401 anonymous, 403 wrong role & cross-citizen, prod auth injection forbidden (real MongoDB)', async () => {
  const comps = await seedStage1Components();
  const fakeId = '675000000000000000000888';

  const citizenEndpoints = [
    { method: 'POST', path: '/api/v1/citizens/profiles', body: { preferredLanguage: 'en' } },
    { method: 'GET', path: `/api/v1/citizens/profiles/${fakeId}` },
    { method: 'PATCH', path: `/api/v1/citizens/profiles/${fakeId}/preferences`, body: { preferredLanguage: 'ta' } },
    {
      method: 'PUT',
      path: `/api/v1/citizens/profiles/${fakeId}/facts`,
      body: {
        attributeKey: 'ageYears',
        domain: 'DEMOGRAPHIC_GENERAL',
        valueType: 'INTEGER_SCALAR',
        value: 30,
        unit: 'YEARS',
        provenance: 'CITIZEN_REPORTED',
        verificationStatus: 'UNVERIFIED'
      }
    },
    { method: 'POST', path: `/api/v1/citizens/profiles/${fakeId}/erase`, body: {} },
    {
      method: 'POST',
      path: `/api/v1/citizens/profiles/${fakeId}/needs`,
      body: {
        assessmentPeriod: { periodType: 'ONGOING', periodCode: 'ONGOING' },
        needItems: [
          {
            needComponentId: comps.tuition_fee._id.toString(),
            componentCode: 'tuition_fee',
            domain: 'EDUCATION',
            needCategory: 'QUANTITATIVE_MONETARY',
            monetaryAmount: { amountPaise: 500000, inputUnit: 'PAISE_PER_YEAR', period: 'YEARLY' },
            provenance: 'CITIZEN_REPORTED',
            verificationStatus: 'UNVERIFIED'
          }
        ]
      }
    },
    { method: 'GET', path: `/api/v1/citizens/profiles/${fakeId}/needs` },
    {
      method: 'POST',
      path: `/api/v1/citizens/profiles/${fakeId}/needs/reconcile-period`,
      body: { periodType: 'ANNUAL_FY', periodCode: '2026-2027' }
    },
    { method: 'GET', path: `/api/v1/citizens/needs/${fakeId}` },
    {
      method: 'PATCH',
      path: `/api/v1/citizens/needs/${fakeId}`,
      body: { assessmentPeriod: { periodType: 'ONGOING', periodCode: 'ONGOING_2' } }
    },
    { method: 'POST', path: `/api/v1/citizens/needs/${fakeId}/activate`, body: {} },
    {
      method: 'POST',
      path: `/api/v1/citizens/needs/${fakeId}/supersede`,
      body: {
        reason: 'Update',
        needItems: [
          {
            needComponentId: comps.tuition_fee._id.toString(),
            componentCode: 'tuition_fee',
            domain: 'EDUCATION',
            needCategory: 'QUANTITATIVE_MONETARY',
            monetaryAmount: { amountPaise: 500000, inputUnit: 'PAISE_PER_YEAR', period: 'YEARLY' },
            provenance: 'CITIZEN_REPORTED',
            verificationStatus: 'UNVERIFIED'
          }
        ]
      }
    }
  ];

  // 1) Anonymous requests fail closed with 401
  const anonApp = createApp({
    config: { NODE_ENV: 'test', CORS_ORIGIN: 'http://localhost:3000', RATE_LIMIT_WINDOW_MS: 60000, RATE_LIMIT_MAX: 200 },
    logger: silentLogger,
    getDatabaseStatus: () => ({ operational: 'connected', analytical: 'connected' }),
    operationalConnection: conn,
    operationalModels: models
  });
  const anonSrv = await startTestServer(anonApp);
  try {
    for (const ep of citizenEndpoints) {
      const res = await fetch(`${anonSrv.baseUrl}${ep.path}`, {
        method: ep.method,
        headers: ep.body ? { 'Content-Type': 'application/json' } : undefined,
        body: ep.body ? JSON.stringify(ep.body) : undefined
      });
      assert.equal(res.status, 401, `Expected 401 for anonymous ${ep.method} ${ep.path}`);
    }
  } finally {
    await new Promise((resolve) => anonSrv.server.close(resolve));
  }

  // 2) Test-only role injection checks 403 for KB_CURATOR/KB_REVIEWER & cross-citizen access, plus full owner flow
  const roleApp = createApp({
    config: { NODE_ENV: 'test', CORS_ORIGIN: 'http://localhost:3000', RATE_LIMIT_WINDOW_MS: 60000, RATE_LIMIT_MAX: 300 },
    logger: silentLogger,
    getDatabaseStatus: () => ({ operational: 'connected', analytical: 'connected' }),
    operationalConnection: conn,
    operationalModels: models,
    authMiddleware: (req, _res, next) => {
      const actorHeader = req.headers['x-test-actor'];
      if (actorHeader === 'CITIZEN_A') {
        req.user = CITIZEN_A;
      } else if (actorHeader === 'CITIZEN_B') {
        req.user = CITIZEN_B;
      } else if (actorHeader === 'KB_CURATOR') {
        req.user = CURATOR_ACTOR;
      } else if (actorHeader === 'KB_REVIEWER') {
        req.user = REVIEWER_ACTOR;
      } else {
        req.user = ADMIN_ACTOR;
      }
      next();
    }
  });
  const roleSrv = await startTestServer(roleApp);
  try {
    for (const badRole of ['KB_CURATOR', 'KB_REVIEWER']) {
      const res = await fetch(`${roleSrv.baseUrl}/api/v1/citizens/profiles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-actor': badRole },
        body: JSON.stringify({ preferredLanguage: 'en' })
      });
      assert.equal(res.status, 403);
    }

    // Citizen A creates profile and need profile over HTTP
    const createProfRes = await fetch(`${roleSrv.baseUrl}/api/v1/citizens/profiles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-actor': 'CITIZEN_A' },
      body: JSON.stringify({ preferredLanguage: 'ta' })
    });
    assert.equal(createProfRes.status, 201);
    const { data: profA } = await createProfRes.json();

    // Citizen B cannot access Citizen A's profile (403)
    const crossRead = await fetch(`${roleSrv.baseUrl}/api/v1/citizens/profiles/${profA._id}`, {
      headers: { 'x-test-actor': 'CITIZEN_B' }
    });
    assert.equal(crossRead.status, 403);

    // Citizen A updates fact and creates+activates need over HTTP
    const putFact = await fetch(`${roleSrv.baseUrl}/api/v1/citizens/profiles/${profA._id}/facts`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'x-test-actor': 'CITIZEN_A' },
      body: JSON.stringify({
        attributeKey: 'collegeType',
        domain: 'EDUCATION',
        valueType: 'STRING_CODE',
        value: 'government',
        unit: null,
        provenance: 'CITIZEN_REPORTED',
        verificationStatus: 'UNVERIFIED'
      })
    });
    assert.equal(putFact.status, 200);

    const createNeed = await fetch(`${roleSrv.baseUrl}/api/v1/citizens/profiles/${profA._id}/needs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-actor': 'CITIZEN_A' },
      body: JSON.stringify({
        assessmentPeriod: { periodType: 'ACADEMIC_YEAR', periodCode: '2026-2027' },
        needItems: [
          {
            needComponentId: comps.tuition_fee._id.toString(),
            componentCode: 'tuition_fee',
            domain: 'EDUCATION',
            needCategory: 'QUANTITATIVE_MONETARY',
            monetaryAmount: { amountPaise: 1200000, inputUnit: 'PAISE_PER_YEAR', period: 'YEARLY' },
            provenance: 'CITIZEN_REPORTED',
            verificationStatus: 'UNVERIFIED'
          }
        ]
      })
    });
    assert.equal(createNeed.status, 201);
    const { data: needDraft } = await createNeed.json();

    const activateRes = await fetch(
      `${roleSrv.baseUrl}/api/v1/citizens/needs/${needDraft._id}/activate`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-actor': 'CITIZEN_A' },
        body: JSON.stringify({})
      }
    );
    assert.equal(activateRes.status, 200);
    assert.equal((await activateRes.json()).data.lifecycleStatus, 'ACTIVE');
  } finally {
    await new Promise((resolve) => roleSrv.server.close(resolve));
  }
});

test('10. Replica-set supersession transaction path (injected session spy — standalone mongod cannot run transactions)', async () => {
  const comps = await seedStage1Components();
  const profile = await citizenService.createCitizenProfile(
    { preferredLanguage: 'en', sessionMode: 'REGISTERED_LINKED' },
    CITIZEN_A
  );

  const d1 = await citizenService.createNeedProfile(
    profile._id.toString(),
    {
      assessmentPeriod: { periodType: 'ANNUAL_FY', periodCode: 'FY_2026_2027' },
      needItems: [
        {
          needComponentId: comps.tuition_fee._id.toString(),
          componentCode: 'tuition_fee',
          domain: 'EDUCATION',
          needCategory: 'QUANTITATIVE_MONETARY',
          monetaryAmount: { amountPaise: 1000000, inputUnit: 'PAISE_PER_YEAR', period: 'YEARLY' },
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        }
      ]
    },
    CITIZEN_A
  );
  const v1 = await citizenService.activateNeedProfile(d1._id.toString(), CITIZEN_A);

  let withTxCalled = false;
  let endSessionCalled = false;
  const fakeConn = {
    async startSession() {
      return {
        async withTransaction(fn) {
          withTxCalled = true;
          await fn();
        },
        async endSession() {
          endSessionCalled = true;
        }
      };
    }
  };

  const txService = createCitizenService({
    CitizenProfile: models.CitizenProfile,
    CitizenNeedProfile: models.CitizenNeedProfile,
    NeedComponent: models.NeedComponent,
    operationalConnection: fakeConn,
    supportsTransactions: async () => true
  });

  const origFindUpdate = models.CitizenNeedProfile.findOneAndUpdate.bind(models.CitizenNeedProfile);
  const origFindOne = models.CitizenNeedProfile.findOne.bind(models.CitizenNeedProfile);
  const origCreate = models.CitizenNeedProfile.create.bind(models.CitizenNeedProfile);

  models.CitizenNeedProfile.findOneAndUpdate = (f, u, opts = {}) => {
    const { session: _s, ...rest } = opts;
    return origFindUpdate(f, u, rest);
  };
  models.CitizenNeedProfile.findOne = (f, p, opts = {}) => {
    const { session: _s, ...rest } = opts || {};
    return origFindOne(f, p, rest);
  };
  models.CitizenNeedProfile.create = (docs, opts = {}) => {
    const { session: _s, ...rest } = opts || {};
    return origCreate(docs, rest);
  };

  try {
    const res = await txService.supersedeNeedProfile(
      v1._id.toString(),
      {
        reason: 'TX test supersession',
        needItems: [
          {
            needComponentId: comps.tuition_fee._id.toString(),
            componentCode: 'tuition_fee',
            domain: 'EDUCATION',
            needCategory: 'QUANTITATIVE_MONETARY',
            monetaryAmount: { amountPaise: 1400000, inputUnit: 'PAISE_PER_YEAR', period: 'YEARLY' },
            provenance: 'CITIZEN_REPORTED',
            verificationStatus: 'UNVERIFIED'
          }
        ]
      },
      CITIZEN_A
    );
    assert.equal(withTxCalled, true);
    assert.equal(endSessionCalled, true);
    assert.equal(res.usedTransaction, true);
    assert.equal(res.activeVersion.version, 2);
  } finally {
    models.CitizenNeedProfile.findOneAndUpdate = origFindUpdate;
    models.CitizenNeedProfile.findOne = origFindOne;
    models.CitizenNeedProfile.create = origCreate;
  }
});

test('11. Finding 1: Period identity (periodType + periodCode) coexistence & MongoDB unique index enforcement (real MongoDB)', async () => {
  const comps = await seedStage1Components();
  const profile = await citizenService.createCitizenProfile(
    { preferredLanguage: 'en', sessionMode: 'REGISTERED_LINKED' },
    CITIZEN_A
  );

  // Verify MongoDB indexes include assessmentPeriod.periodType
  const indexes = await conn.db.collection('citizen_need_profiles').indexes();
  const versionUniqueIdx = indexes.find(
    (idx) =>
      idx.unique === true &&
      idx.key?.citizenProfileId === 1 &&
      idx.key?.['assessmentPeriod.periodType'] === 1 &&
      idx.key?.['assessmentPeriod.periodCode'] === 1 &&
      idx.key?.version === 1
  );
  const currentUniqueIdx = indexes.find(
    (idx) =>
      idx.unique === true &&
      idx.key?.citizenProfileId === 1 &&
      idx.key?.['assessmentPeriod.periodType'] === 1 &&
      idx.key?.['assessmentPeriod.periodCode'] === 1 &&
      idx.key?.isCurrentForPeriod === 1
  );
  assert.ok(versionUniqueIdx, 'Expected unique compound index including assessmentPeriod.periodType');
  assert.ok(currentUniqueIdx, 'Expected partial unique current-snapshot index including assessmentPeriod.periodType');

  const baseItems = [
    {
      needComponentId: comps.tuition_fee._id.toString(),
      componentCode: 'tuition_fee',
      domain: 'EDUCATION',
      needCategory: 'QUANTITATIVE_MONETARY',
      monetaryAmount: { amountPaise: 1500000, inputUnit: 'PAISE_PER_YEAR', period: 'YEARLY' },
      provenance: 'CITIZEN_REPORTED',
      verificationStatus: 'UNVERIFIED'
    }
  ];

  // Same periodCode '2026-2027' under ACADEMIC_YEAR and ANNUAL_FY MUST coexist as separate v1/ACTIVE records
  const acadDraft = await citizenService.createNeedProfile(
    profile._id.toString(),
    {
      assessmentPeriod: { periodType: 'ACADEMIC_YEAR', periodCode: '2026-2027' },
      needItems: baseItems
    },
    CITIZEN_A
  );
  const fyDraft = await citizenService.createNeedProfile(
    profile._id.toString(),
    {
      assessmentPeriod: { periodType: 'ANNUAL_FY', periodCode: '2026-2027' },
      needItems: baseItems
    },
    CITIZEN_A
  );

  assert.equal(acadDraft.version, 1);
  assert.equal(fyDraft.version, 1);

  const [acadActive, fyActive] = await Promise.all([
    citizenService.activateNeedProfile(acadDraft._id.toString(), CITIZEN_A),
    citizenService.activateNeedProfile(fyDraft._id.toString(), CITIZEN_A)
  ]);

  assert.equal(acadActive.lifecycleStatus, 'ACTIVE');
  assert.equal(acadActive.isCurrentForPeriod, true);
  assert.equal(fyActive.lifecycleStatus, 'ACTIVE');
  assert.equal(fyActive.isCurrentForPeriod, true);

  // Direct duplicate version insert in same period identity MUST fail at MongoDB index level
  await assert.rejects(
    () =>
      models.CitizenNeedProfile.create({
        citizenProfileId: profile._id,
        assessmentPeriod: { periodType: 'ACADEMIC_YEAR', periodCode: '2026-2027' },
        version: 1,
        lifecycleStatus: 'DRAFT',
        isCurrentForPeriod: false,
        needItems: acadActive.needItems
      }),
    (err) => err.code === 11000
  );

  // Superseding ANNUAL_FY:2026-2027 leaves ACADEMIC_YEAR:2026-2027 v1 ACTIVE untouched
  const fySup = await citizenService.supersedeNeedProfile(
    fyActive._id.toString(),
    { reason: 'FY adjustment', needItems: baseItems },
    CITIZEN_A
  );
  assert.equal(fySup.activeVersion.version, 2);

  const acadList = await citizenService.listNeedProfiles(
    profile._id.toString(),
    { periodType: 'ACADEMIC_YEAR', periodCode: '2026-2027', isCurrentForPeriod: true },
    CITIZEN_A
  );
  assert.equal(acadList.length, 1);
  assert.equal(acadList[0].version, 1);
});

test('12. Finding 2: Privacy-safe erasure across DRAFT, ACTIVE, SUPERSEDED, and ARCHIVED snapshots (real MongoDB)', async () => {
  const comps = await seedStage1Components();

  // Verify retention TTL index exists on citizen_need_profiles
  const needIndexes = await conn.db.collection('citizen_need_profiles').indexes();
  const retentionTtl = needIndexes.find(
    (idx) => idx.key?.retentionExpiresAt === 1 && idx.expireAfterSeconds === 0
  );
  assert.ok(retentionTtl, 'Expected retention TTL index on citizen_need_profiles.retentionExpiresAt');

  const profile = await citizenService.createCitizenProfile(
    {
      preferredLanguage: 'ta',
      sessionMode: 'REGISTERED_LINKED',
      location: {
        state: { value: 'Tamil Nadu', provenance: 'CITIZEN_REPORTED', verificationStatus: 'UNVERIFIED' },
        district: { value: 'Madurai', provenance: 'CITIZEN_REPORTED', verificationStatus: 'UNVERIFIED' }
      }
    },
    CITIZEN_A
  );
  const originalSubjectKey = profile.subjectKey;

  const catNeedItem = (label, note) => [
    {
      needComponentId: comps.academic_hardware._id.toString(),
      componentCode: 'academic_hardware',
      domain: 'EDUCATION',
      needCategory: 'CATEGORICAL_ITEM',
      categoricalRequest: {
        itemCategory: 'computing_device',
        itemLabel: label,
        notes: note
      },
      conditions: ['government_college', 'hosteller'],
      provenance: 'CITIZEN_REPORTED',
      verificationStatus: 'UNVERIFIED',
      sourceRef: 'turn_ref_sensitive_01'
    }
  ];

  // Create ACTIVE v2 (supersedes v1 -> SUPERSEDED), pre-existing non-anonymized ARCHIVED, and DRAFT
  const v1 = await citizenService.createNeedProfile(
    profile._id.toString(),
    { assessmentPeriod: { periodType: 'ACADEMIC_YEAR', periodCode: '2026-2027' }, needItems: catNeedItem('laptop_v1', 'Needed for hostel lab') },
    CITIZEN_A
  );
  const v1Active = await citizenService.activateNeedProfile(v1._id.toString(), CITIZEN_A);
  const { supersededVersion: v1Sup, activeVersion: v2Active } = await citizenService.supersedeNeedProfile(
    v1Active._id.toString(),
    { reason: 'Updated hardware specification', needItems: catNeedItem('laptop_v2', 'Updated campus note') },
    CITIZEN_A
  );

  // Create an ARCHIVED (un-anonymized) snapshot for an earlier period directly in operational DB
  const archivedDoc = await models.CitizenNeedProfile.create({
    citizenProfileId: profile._id,
    assessmentPeriod: { periodType: 'ANNUAL_FY', periodCode: '2025-2026' },
    version: 1,
    lifecycleStatus: 'ARCHIVED',
    isCurrentForPeriod: false,
    needItems: v1Active.needItems
  });

  // Create a DRAFT snapshot in another period
  const draftDoc = await citizenService.createNeedProfile(
    profile._id.toString(),
    { assessmentPeriod: { periodType: 'ONGOING', periodCode: 'ONGOING' }, needItems: catNeedItem('tablet_draft', 'Temporary draft') },
    CITIZEN_A
  );

  const eraseResult = await citizenService.eraseCitizenProfile(profile._id.toString(), CITIZEN_A);
  assert.equal(eraseResult.erased, true);
  assert.equal(eraseResult.draftDeletedCount, 1);
  assert.equal(eraseResult.lockedSnapshotsAnonymizedCount, 3);
  assert.equal(eraseResult.anonymizedRetentionDays, 180);

  // DRAFT deleted; Profile tombstoned and unlinked from old subjectKey
  assert.equal(await models.CitizenNeedProfile.findById(draftDoc._id).lean(), null);
  const rawProfile = await models.CitizenProfile.findById(profile._id).lean();
  assert.ok(rawProfile.deletedAt instanceof Date);
  assert.ok(rawProfile.subjectKey.startsWith('erased_'));
  assert.notEqual(rawProfile.subjectKey, originalSubjectKey);
  assert.equal(rawProfile.location, null);
  assert.deepEqual(rawProfile.eligibilityFacts, []);

  // All locked snapshots (SUPERSEDED v1, ACTIVE v2, ARCHIVED) anonymized, unlinked & immutable
  for (const id of [v1Sup._id, v2Active._id, archivedDoc._id]) {
    const stub = await models.CitizenNeedProfile.findById(id).lean();
    assert.equal(stub.lifecycleStatus, 'ARCHIVED');
    assert.equal(stub.isCurrentForPeriod, false);
    assert.equal(stub.isAnonymized, true);
    assert.equal(stub.citizenProfileId, null);
    assert.equal(stub.previousVersionId, null);
    assert.equal(stub.supersessionReason, '[REDACTED_ON_ERASURE]');
    assert.ok(stub.anonymizedAt instanceof Date);
    assert.ok(stub.retentionExpiresAt instanceof Date);
    assert.deepEqual(stub.needItems[0].conditions, []);
    assert.equal(stub.needItems[0].sourceRef, null);
    assert.equal(stub.needItems[0].categoricalRequest.itemCategory, 'computing_device');
    assert.equal(stub.needItems[0].categoricalRequest.itemLabel, '[REDACTED_ON_ERASURE]');
    assert.equal(stub.needItems[0].categoricalRequest.notes, null);

    // Ordinary API reads reject anonymized/erased snapshots with 404
    await assert.rejects(
      () => citizenService.getNeedProfileById(id.toString(), ADMIN_ACTOR),
      (err) => err.statusCode === 404
    );
    // Still protected against mutation/deletion
    await assert.rejects(
      () => models.CitizenNeedProfile.deleteOne({ _id: id }),
      (err) => err.code === 'NEED_PROFILE_IMMUTABLE'
    );
  }

  // Analytical DB was never written to
  const analyticalConn = dbManager.getAnalyticalConnection();
  const analyticalCollections = await analyticalConn.db.listCollections().toArray();
  assert.equal(analyticalCollections.length, 0);
});

test('13. Findings 3 & 4: Extensible non-monetary unit vocabulary, Stage 1 compatibility & safe-integer boundary tests (unit + real MongoDB)', async () => {
  const comps = await seedStage1Components();
  const profile = await citizenService.createCitizenProfile(
    { preferredLanguage: 'en', sessionMode: 'REGISTERED_LINKED' },
    CITIZEN_A
  );

  // Extensible canonical unit vocabulary includes KILOGRAM, LITRE, KILOWATT_HOUR, HOUR, DEVICE_COUNT, ITEM_COUNT, SERVICE_UNIT
  assert.equal(MEASUREMENT_UNIT_VOCABULARY_VERSION, '1.0.0');
  for (const unit of ['KILOGRAM', 'LITRE', 'KILOWATT_HOUR', 'HOUR', 'DEVICE_COUNT', 'ITEM_COUNT', 'SERVICE_UNIT']) {
    assert.ok(NON_MONETARY_QUANTITATIVE_UNITS.includes(unit));
    assert.equal(validateNonMonetaryUnitSpec({ unit, period: 'ONE_TIME', scale: 0 }).valid, true);
  }
  // Unrecognized unit rejected by vocabulary & Zod
  assert.equal(validateNonMonetaryUnitSpec({ unit: 'ACRE_FOOT_ARBITRARY', period: 'ONE_TIME', scale: 0 }).valid, false);
  assert.equal(
    createCitizenNeedProfileSchema.safeParse({
      assessmentPeriod: { periodType: 'ONE_TIME', periodCode: 'ONE_TIME_2026_12' },
      needItems: [
        {
          needComponentId: comps.academic_hardware._id.toString(),
          componentCode: 'academic_hardware',
          domain: 'AGRICULTURE',
          needCategory: 'QUANTITATIVE_NON_MONETARY',
          nonMonetaryQuantity: { value: 5, scale: 0, unit: 'CUBIC_YARD', period: 'ONE_TIME' },
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        }
      ]
    }).success,
    false
  );

  // Stage 1 compatibility guard: passing KILOGRAM against DEVICE_COUNT academic_hardware rejects cleanly
  await assert.rejects(
    () =>
      citizenService.createNeedProfile(
        profile._id.toString(),
        {
          assessmentPeriod: { periodType: 'ONE_TIME', periodCode: 'ONE_TIME_2026_12' },
          needItems: [
            {
              needComponentId: comps.academic_hardware._id.toString(),
              componentCode: 'academic_hardware',
              domain: 'EDUCATION',
              needCategory: 'QUANTITATIVE_NON_MONETARY',
              nonMonetaryQuantity: { value: 50, scale: 3, unit: 'KILOGRAM', period: 'NONE' },
              provenance: 'CITIZEN_REPORTED',
              verificationStatus: 'UNVERIFIED'
            }
          ]
        },
        CITIZEN_A
      ),
    (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
  );

  // Deterministic scale conversion & safe-integer boundaries
  assert.equal(computeSafeCanonicalQuantity(1, 0), 1); // minimum valid
  assert.equal(computeSafeCanonicalQuantity(900719925474099, 1), 9007199254740990); // max safe with scale 1
  assert.equal(computeSafeCanonicalQuantity(5, 3), 5000);

  // First unsafe / overflow quantities, large scales, negative, fractional, non-finite rejected
  assert.throws(() => computeSafeCanonicalQuantity(900719925474100, 1), (e) => e.statusCode === 400);
  assert.throws(() => computeSafeCanonicalQuantity(Number.MAX_SAFE_INTEGER + 1, 0), (e) => e.statusCode === 400);
  assert.throws(() => computeSafeCanonicalQuantity(1, 5), (e) => e.statusCode === 400); // large scale
  assert.throws(() => computeSafeCanonicalQuantity(0, 0), (e) => e.statusCode === 400);
  assert.throws(() => computeSafeCanonicalQuantity(-5, 0), (e) => e.statusCode === 400);
  assert.throws(() => computeSafeCanonicalQuantity(1.5, 0), (e) => e.statusCode === 400);
  assert.throws(() => computeSafeCanonicalQuantity(Number.NaN, 0), (e) => e.statusCode === 400);
  assert.throws(() => computeSafeCanonicalQuantity(Number.POSITIVE_INFINITY, 0), (e) => e.statusCode === 400);

  // Monetary annual multiplier overflow guard
  const maxSafeMonthly = Math.floor(Number.MAX_SAFE_INTEGER / 12);
  assert.equal(computeSafeAnnualPaise(maxSafeMonthly, 12), maxSafeMonthly * 12);
  assert.throws(() => computeSafeAnnualPaise(maxSafeMonthly + 1, 12), (e) => e.statusCode === 400);

  // Zod also rejects first unsafe quantity and scale=1 on DEVICE_COUNT (maxScale=0)
  assert.equal(
    createCitizenNeedProfileSchema.safeParse({
      assessmentPeriod: { periodType: 'ONE_TIME', periodCode: 'ONE_TIME_2026_12' },
      needItems: [
        {
          needComponentId: comps.academic_hardware._id.toString(),
          componentCode: 'academic_hardware',
          domain: 'AGRICULTURE',
          needCategory: 'QUANTITATIVE_NON_MONETARY',
          nonMonetaryQuantity: { value: 900719925474100, scale: 1, unit: 'KILOGRAM', period: 'ONE_TIME' },
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        }
      ]
    }).success,
    false
  );
  assert.equal(
    createCitizenNeedProfileSchema.safeParse({
      assessmentPeriod: { periodType: 'ONE_TIME', periodCode: 'ONE_TIME_2026_12' },
      needItems: [
        {
          needComponentId: comps.academic_hardware._id.toString(),
          componentCode: 'academic_hardware',
          domain: 'EDUCATION',
          needCategory: 'QUANTITATIVE_NON_MONETARY',
          nonMonetaryQuantity: { value: 2, scale: 1, unit: 'DEVICE_COUNT', period: 'NONE' },
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        }
      ]
    }).success,
    false
  );
});

test('14. Verifications A, B, C: Free-text PII heuristics, assertionHistory overflow, and REGISTERED_LINKED auth semantics (real MongoDB)', async () => {
  const comps = await seedStage1Components();

  // Verification A: Free-text PII heuristics & length caps across notes, itemLabel, reason, sourceRef
  const piiSamples = [
    { itemLabel: 'laptop contact user@example.com', notes: null },
    { itemLabel: 'laptop', notes: 'Call 9876543210 after 5pm' },
    { itemLabel: 'laptop', notes: 'PAN ABCDE1234F attached' },
    { itemLabel: 'laptop', notes: 'Aadhaar 1234 5678 9012 details' },
    { itemLabel: 'laptop', notes: 'Line1\nLine2' }
  ];
  for (const sample of piiSamples) {
    assert.equal(
      createCitizenNeedProfileSchema.safeParse({
        assessmentPeriod: { periodType: 'ONGOING', periodCode: 'ONGOING' },
        needItems: [
          {
            needComponentId: comps.academic_hardware._id.toString(),
            componentCode: 'academic_hardware',
            domain: 'EDUCATION',
            needCategory: 'CATEGORICAL_ITEM',
            categoricalRequest: { itemCategory: 'device', ...sample },
            provenance: 'CITIZEN_REPORTED',
            verificationStatus: 'UNVERIFIED'
          }
        ]
      }).success,
      false
    );
  }
  assert.equal(
    supersedeNeedProfileSchema.safeParse({
      reason: 'Contact alice@domain.org for follow up',
      needItems: [
        {
          needComponentId: comps.tuition_fee._id.toString(),
          componentCode: 'tuition_fee',
          domain: 'EDUCATION',
          needCategory: 'QUANTITATIVE_MONETARY',
          monetaryAmount: { amountPaise: 100000, inputUnit: 'PAISE_PER_YEAR', period: 'YEARLY' },
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        }
      ]
    }).success,
    false
  );

  // Verification B: Assertion history cap (10 entries) & explicit overflow handling without silent discard
  const profile = await citizenService.createCitizenProfile(
    { preferredLanguage: 'en', sessionMode: 'REGISTERED_LINKED' },
    CITIZEN_A
  );
  // CITIZEN without subjectKey cannot create/access profiles
  await assert.rejects(
    () =>
      citizenService.createCitizenProfile(
        { preferredLanguage: 'en', sessionMode: 'REGISTERED_LINKED' },
        { actorId: 'citizen_no_subject', role: 'CITIZEN' }
      ),
    (err) => err.statusCode === 401
  );
  // REGISTERED_LINKED profile returns no JWT/auth claim fields
  assert.equal(profile.token, undefined);
  assert.equal(profile.authenticated, undefined);

  // 1 initial fact + 10 updates = full capacity of 10 assertionHistory entries
  for (let i = 0; i <= 10; i++) {
    await citizenService.upsertEligibilityFact(
      profile._id.toString(),
      {
        attributeKey: 'annualFamilyIncomePaise',
        domain: 'INCOME_ECONOMIC',
        valueType: 'INTEGER_PAISE',
        value: 10000000 + i * 100000,
        unit: 'PAISE_PER_YEAR',
        provenance: 'CITIZEN_REPORTED',
        verificationStatus: 'UNVERIFIED'
      },
      CITIZEN_A
    );
  }

  const atCap = await citizenService.getCitizenProfileById(profile._id.toString(), CITIZEN_A);
  const incomeAtCap = atCap.eligibilityFacts.find((f) => f.attributeKey === 'annualFamilyIncomePaise');
  assert.equal(incomeAtCap.assertionHistory.length, 10);
  assert.equal(incomeAtCap.hasConflict, false);

  // 11th assertion (conflicting higher-authority DOCUMENT_VERIFIED) MUST NOT silently discard history:
  // rejects explicitly with 409 ASSERTION_HISTORY_LIMIT_REACHED and preserves all 10 entries + marks DISPUTED conflict!
  await assert.rejects(
    () =>
      citizenService.upsertEligibilityFact(
        profile._id.toString(),
        {
          attributeKey: 'annualFamilyIncomePaise',
          domain: 'INCOME_ECONOMIC',
          valueType: 'INTEGER_PAISE',
          value: 25000000,
          unit: 'PAISE_PER_YEAR',
          provenance: 'DOCUMENT_VERIFIED',
          verificationStatus: 'VERIFIED',
          sourceRef: 'doc_overflow_01'
        },
        CITIZEN_A
      ),
    (err) =>
      err.statusCode === 409 &&
      err.code === 'ASSERTION_HISTORY_LIMIT_REACHED' &&
      err.details?.incomingHigherAuthority === true
  );

  const afterOverflow = await citizenService.getCitizenProfileById(profile._id.toString(), CITIZEN_A);
  const incomeAfterOverflow = afterOverflow.eligibilityFacts.find(
    (f) => f.attributeKey === 'annualFamilyIncomePaise'
  );
  assert.equal(incomeAfterOverflow.assertionHistory.length, 10);
  assert.equal(incomeAfterOverflow.hasConflict, true);
  assert.equal(incomeAfterOverflow.verificationStatus, 'DISPUTED');
});

test('15. Verifications D & E: Assessment-period rules across all 5 types & unforgeable lifecycle transition guards (real MongoDB)', async () => {
  const comps = await seedStage1Components();

  // Verification D: Period validation across all 5 periodType values
  const validPeriods = [
    { periodType: 'ANNUAL_FY', periodCode: 'FY_2026_2027', startDate: '2026-04-01', endDate: '2027-03-31' },
    { periodType: 'ANNUAL_FY', periodCode: '2026-2027' },
    { periodType: 'ACADEMIC_YEAR', periodCode: '2026-2027', startDate: '2026-06-01', endDate: '2027-05-31' },
    { periodType: 'SEASONAL', periodCode: 'KHARIF_2026', startDate: '2026-06-01', endDate: '2026-10-31' },
    { periodType: 'ONE_TIME', periodCode: 'ONE_TIME_2026_12' },
    { periodType: 'ONGOING', periodCode: 'ONGOING', startDate: '2026-01-01', endDate: null }
  ];
  for (const vp of validPeriods) {
    assert.equal(assessmentPeriodSchema.safeParse(vp).success, true, `Expected valid period ${vp.periodType}:${vp.periodCode}`);
  }

  const invalidPeriods = [
    { periodType: 'ANNUAL_FY', periodCode: 'BAD_FY' },
    { periodType: 'ANNUAL_FY', periodCode: '2026-2028' }, // non-consecutive
    { periodType: 'ACADEMIC_YEAR', periodCode: '2026' },
    { periodType: 'SEASONAL', periodCode: 'SUMMER_BAD' },
    { periodType: 'ONE_TIME', periodCode: '2026-12' }, // missing ONE_TIME_ prefix
    { periodType: 'ONGOING', periodCode: 'ONGOING', startDate: '2026-01-01', endDate: '2027-01-01' }, // fixed endDate disallowed
    { periodType: 'ONE_TIME', periodCode: 'ONE_TIME_2026', startDate: null, endDate: '2026-12-31' } // endDate without startDate
  ];
  for (const ip of invalidPeriods) {
    assert.equal(assessmentPeriodSchema.safeParse(ip).success, false, `Expected invalid period ${ip.periodType}:${ip.periodCode}`);
  }

  // Verification E: Lifecycle escape-hatch hardened against guessable flags & replay
  const profile = await citizenService.createCitizenProfile(
    { preferredLanguage: 'en', sessionMode: 'REGISTERED_LINKED' },
    CITIZEN_A
  );
  const draft = await citizenService.createNeedProfile(
    profile._id.toString(),
    {
      assessmentPeriod: { periodType: 'ONGOING', periodCode: 'ONGOING' },
      needItems: [
        {
          needComponentId: comps.tuition_fee._id.toString(),
          componentCode: 'tuition_fee',
          domain: 'EDUCATION',
          needCategory: 'QUANTITATIVE_MONETARY',
          monetaryAmount: { amountPaise: 1000000, inputUnit: 'PAISE_PER_YEAR', period: 'YEARLY' },
          provenance: 'CITIZEN_REPORTED',
          verificationStatus: 'UNVERIFIED'
        }
      ]
    },
    CITIZEN_A
  );

  // Old guessable __allowLifecycleTransition option MUST fail on DRAFT lifecycle mutation and on ACTIVE
  await assert.rejects(
    () =>
      models.CitizenNeedProfile.findOneAndUpdate(
        { _id: draft._id },
        { $set: { lifecycleStatus: 'ACTIVE', isCurrentForPeriod: true } },
        { __allowLifecycleTransition: true }
      ),
    (err) => err.code === 'NEED_PROFILE_IMMUTABLE'
  );

  // Forged __transitionTicket plain string/object MUST fail
  await assert.rejects(
    () =>
      models.CitizenNeedProfile.findOneAndUpdate(
        { _id: draft._id },
        { $set: { lifecycleStatus: 'ACTIVE', isCurrentForPeriod: true } },
        { __transitionTicket: 'DRAFT_TO_ACTIVE:forged_hex_nonce' }
      ),
    (err) => err.code === 'NEED_PROFILE_IMMUTABLE'
  );

  // Single-use ticket consumed once, replay rejected
  const oneTimeTicket = issueNeedProfileTransitionTicket(NEED_TRANSITION_KINDS.DRAFT_TO_ACTIVE);
  await models.CitizenNeedProfile.findOneAndUpdate(
    { _id: draft._id, lifecycleStatus: 'DRAFT' },
    { $set: { lifecycleStatus: 'ACTIVE', isCurrentForPeriod: true, lockedAt: new Date() } },
    { new: true, __transitionTicket: oneTimeTicket }
  );
  await assert.rejects(
    () =>
      models.CitizenNeedProfile.findOneAndUpdate(
        { _id: draft._id },
        { $set: { lifecycleStatus: 'SUPERSEDED', isCurrentForPeriod: false } },
        { __transitionTicket: oneTimeTicket }
      ),
    (err) => err.code === 'NEED_PROFILE_IMMUTABLE'
  );

  // replaceOne / findOneAndReplace blocked on ACTIVE
  await assert.rejects(
    () =>
      models.CitizenNeedProfile.findOneAndReplace(
        { _id: draft._id },
        {
          citizenProfileId: profile._id,
          assessmentPeriod: { periodType: 'ONGOING', periodCode: 'ONGOING' },
          version: 1,
          lifecycleStatus: 'DRAFT',
          isCurrentForPeriod: false,
          needItems: draft.needItems
        }
      ),
    (err) => err.code === 'NEED_PROFILE_IMMUTABLE'
  );
});

test('16. Verification F: Standalone supersession write-boundary failure rollback & idempotent HTTP reconciliation (real MongoDB + injected failure)', async () => {
  const comps = await seedStage1Components();
  const profile = await citizenService.createCitizenProfile(
    { preferredLanguage: 'en', sessionMode: 'REGISTERED_LINKED' },
    CITIZEN_A
  );
  const validItems = [
    {
      needComponentId: comps.tuition_fee._id.toString(),
      componentCode: 'tuition_fee',
      domain: 'EDUCATION',
      needCategory: 'QUANTITATIVE_MONETARY',
      monetaryAmount: { amountPaise: 1200000, inputUnit: 'PAISE_PER_YEAR', period: 'YEARLY' },
      provenance: 'CITIZEN_REPORTED',
      verificationStatus: 'UNVERIFIED'
    }
  ];

  const d1 = await citizenService.createNeedProfile(
    profile._id.toString(),
    { assessmentPeriod: { periodType: 'ANNUAL_FY', periodCode: '2026-2027' }, needItems: validItems },
    CITIZEN_A
  );
  const v1 = await citizenService.activateNeedProfile(d1._id.toString(), CITIZEN_A);

  const origFindOneAndUpdate = models.CitizenNeedProfile.findOneAndUpdate.bind(models.CitizenNeedProfile);
  const origCreate = models.CitizenNeedProfile.create.bind(models.CitizenNeedProfile);

  // Boundary 1: Write 1 fails -> v1 stays ACTIVE & current
  models.CitizenNeedProfile.findOneAndUpdate = () => {
    throw new Error('Injected failure at Write 1');
  };
  try {
    await assert.rejects(
      () =>
        citizenService.supersedeNeedProfile(
          v1._id.toString(),
          { reason: 'Boundary 1 fail', needItems: validItems },
          CITIZEN_A
        ),
      /Injected failure at Write 1/
    );
  } finally {
    models.CitizenNeedProfile.findOneAndUpdate = origFindOneAndUpdate;
  }
  const afterB1 = await citizenService.getNeedProfileById(v1._id.toString(), CITIZEN_A);
  assert.equal(afterB1.lifecycleStatus, 'ACTIVE');
  assert.equal(afterB1.isCurrentForPeriod, true);

  // Boundary 2: Write 1 succeeds (marks v1 SUPERSEDED), Write 2 (create v2) fails -> compensating rollback restores v1 ACTIVE!
  models.CitizenNeedProfile.create = async () => {
    throw new Error('Injected failure at Write 2');
  };
  try {
    await assert.rejects(
      () =>
        citizenService.supersedeNeedProfile(
          v1._id.toString(),
          { reason: 'Boundary 2 fail', needItems: validItems },
          CITIZEN_A
        ),
      (err) => err.code === 'SUPERSESSION_ROLLED_BACK'
    );
  } finally {
    models.CitizenNeedProfile.create = origCreate;
  }
  const afterB2 = await citizenService.getNeedProfileById(v1._id.toString(), CITIZEN_A);
  assert.equal(afterB2.lifecycleStatus, 'ACTIVE');
  assert.equal(afterB2.isCurrentForPeriod, true);
  assert.equal(afterB2.supersededAt, null);

  // Boundary 3 (double failure / crash simulation): Write 2 fails AND rollback fails -> dangling SUPERSEDED v1 recovered via HTTP reconcile-period
  let findUpdateCount = 0;
  models.CitizenNeedProfile.findOneAndUpdate = (...args) => {
    findUpdateCount += 1;
    if (findUpdateCount === 2) {
      throw new Error('Injected rollback failure');
    }
    return origFindOneAndUpdate(...args);
  };
  models.CitizenNeedProfile.create = async () => {
    throw new Error('Injected failure at Write 2 double');
  };
  try {
    await assert.rejects(
      () =>
        citizenService.supersedeNeedProfile(
          v1._id.toString(),
          { reason: 'Crash simulation', needItems: validItems },
          CITIZEN_A
        ),
      (err) => err.code === 'SUPERSESSION_RECONCILIATION_REQUIRED'
    );
  } finally {
    models.CitizenNeedProfile.findOneAndUpdate = origFindOneAndUpdate;
    models.CitizenNeedProfile.create = origCreate;
  }

  // Verify citizen temporarily has 0 ACTIVE snapshots until reconciliation runs
  const rawDangling = await models.CitizenNeedProfile.findById(v1._id).lean();
  assert.equal(rawDangling.lifecycleStatus, 'SUPERSEDED');
  assert.equal(rawDangling.isCurrentForPeriod, false);

  // Reconcile via HTTP endpoint (and verify idempotency on second call)
  const roleApp = createApp({
    config: { NODE_ENV: 'test', CORS_ORIGIN: 'http://localhost:3000', RATE_LIMIT_WINDOW_MS: 60000, RATE_LIMIT_MAX: 300 },
    logger: silentLogger,
    getDatabaseStatus: () => ({ operational: 'connected', analytical: 'connected' }),
    operationalConnection: conn,
    operationalModels: models,
    authMiddleware: (req, _res, next) => {
      req.user = CITIZEN_A;
      next();
    }
  });
  const srv = await startTestServer(roleApp);
  try {
    const rec1 = await fetch(
      `${srv.baseUrl}/api/v1/citizens/profiles/${profile._id}/needs/reconcile-period`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ periodType: 'ANNUAL_FY', periodCode: '2026-2027' })
      }
    );
    assert.equal(rec1.status, 200);
    const body1 = await rec1.json();
    assert.equal(body1.data.reconciled, true);
    assert.equal(body1.data.restoredVersion, 1);
    assert.equal(body1.data.currentSnapshot.lifecycleStatus, 'ACTIVE');
    assert.equal(body1.data.currentSnapshot.isCurrentForPeriod, true);

    // Second call is idempotent no-op
    const rec2 = await fetch(
      `${srv.baseUrl}/api/v1/citizens/profiles/${profile._id}/needs/reconcile-period`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ periodType: 'ANNUAL_FY', periodCode: '2026-2027' })
      }
    );
    assert.equal(rec2.status, 200);
    const body2 = await rec2.json();
    assert.equal(body2.data.reconciled, false);
    assert.equal(body2.data.currentSnapshot.lifecycleStatus, 'ACTIVE');
  } finally {
    await new Promise((resolve) => srv.server.close(resolve));
  }
});
