import {
  createSyntheticCancellationScenarios,
  validateCancellationRequest,
} from './cfdi-cancellation.mjs';

describe('Block 15 — Cancelación y sustitución CFDI (cfdi-cancellation)', () => {
  const [active, pending, rejected, accepted] = createSyntheticCancellationScenarios();

  test('enforces substitution UUID on SAT reason 01, blocks same UUID, blocks reason 02 with substitution UUID, and never releases customs balances from frontend', () => {
    // Reason 01 without substitution UUID -> rejected
    const missingSub = validateCancellationRequest({ cfdi: active, reason: '01', substitutionUuid: '' });
    expect(missingSub.valid).toBe(false);
    expect(missingSub.errors[0]).toMatch(/motivo 01 exige/i);
    expect(missingSub.releasesCustomsBalance).toBe(false);
    expect(missingSub.enablesRebillingFromFrontend).toBe(false);

    // Reason 01 with same UUID as original -> rejected
    const sameUuid = validateCancellationRequest({ cfdi: active, reason: '01', substitutionUuid: active.uuid });
    expect(sameUuid.valid).toBe(false);
    expect(sameUuid.errors[0]).toMatch(/distinto/i);

    // Reason 01 with valid distinct UUID -> valid draft payload, still zero frontend customs release
    const valid01 = validateCancellationRequest({
      cfdi: active,
      reason: '01',
      substitutionUuid: '99999999-9999-4999-8999-999999999999',
    });
    expect(valid01.valid).toBe(true);
    expect(valid01.releasesCustomsBalance).toBe(false);
    expect(valid01.enablesRebillingFromFrontend).toBe(false);
    expect(valid01.payload).toMatchObject({
      action: 'request',
      reason: '01',
      substitution_uuid: '99999999-9999-4999-8999-999999999999',
    });

    // Reason 02 with extraneous substitution UUID -> rejected
    const bad02 = validateCancellationRequest({
      cfdi: active,
      reason: '02',
      substitutionUuid: '99999999-9999-4999-8999-999999999999',
    });
    expect(bad02.valid).toBe(false);
  });

  test('blocks re-sending when pending_acceptance or already accepted, and allows new request after rejected', () => {
    expect(validateCancellationRequest({ cfdi: pending, reason: '02' }).valid).toBe(false);
    expect(validateCancellationRequest({ cfdi: accepted, reason: '02' }).valid).toBe(false);
    expect(validateCancellationRequest({ cfdi: rejected, reason: '02' }).valid).toBe(true);
  });
});
