import { describe, expect, it } from 'vitest';
import { buildCaretakerTokenClaims, resolveCaretakerAuthType } from '../app/api/utils/caretaker-session';

describe('buildCaretakerTokenClaims', () => {
  const caretaker = { id: 'c', name: 'Jan', type: 'parent', role: 'USER', familyId: 'f', family: { slug: 's' } };

  it('builds the PIN-login claims', () => {
    expect(buildCaretakerTokenClaims(caretaker, 'CARETAKER')).toEqual({
      id: 'c', name: 'Jan', type: 'parent', role: 'USER', familyId: 'f', familySlug: 's',
      authType: 'CARETAKER', isAccountAuth: false,
    });
  });

  it('defaults a missing role to USER', () => {
    expect(buildCaretakerTokenClaims({ ...caretaker, role: null }, 'CARETAKER').role).toBe('USER');
  });

  it('adds subscription data when the family has an account', () => {
    const claims = buildCaretakerTokenClaims(caretaker, 'SYSTEM', {
      betaparticipant: true, trialEnds: new Date('2030-01-01T00:00:00Z'), planExpires: null, planType: 'full',
    });
    expect(claims).toMatchObject({
      authType: 'SYSTEM', betaparticipant: true, trialEnds: '2030-01-01T00:00:00.000Z', planExpires: undefined, planType: 'full',
    });
  });
});

describe('resolveCaretakerAuthType', () => {
  it('uses the stored setting, else auto-detects from the caretaker count', () => {
    expect(resolveCaretakerAuthType('SYSTEM', 5)).toBe('SYSTEM');
    expect(resolveCaretakerAuthType(null, 2)).toBe('CARETAKER');
    expect(resolveCaretakerAuthType(null, 1)).toBe('SYSTEM');
  });
});
