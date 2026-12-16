import { describe, expect, it } from 'vitest';
import { bottlePrefill, lastMedicineDose, lastMedicineId, pumpPrefill } from '@/src/utils/lastEntryPrefill';

describe('bottlePrefill', () => {
  it('copies amount, unit and bottle type', () => {
    expect(bottlePrefill(false, { amount: 4, unitAbbr: 'OZ', bottleType: 'Formula' }))
      .toEqual({ amount: '4', unit: 'OZ', bottleType: 'Formula' });
  });

  it('splits a Formula/Breast bottle', () => {
    expect(bottlePrefill(false, { amount: 120, unitAbbr: 'ML', bottleType: 'Formula/Breast', breastMilkAmount: 50 }))
      .toEqual({ amount: '120', unit: 'ML', bottleType: 'Formula/Breast', breastMilkAmount: '50', formulaAmount: '70' });
  });

  it('keeps the current unit and clears bottle type when the last feed lacks them', () => {
    expect(bottlePrefill(false, { amount: 3, unitAbbr: null, bottleType: null }))
      .toEqual({ amount: '3', bottleType: '' });
  });

  it('skips a Formula/Breast split without a breast milk amount', () => {
    expect(bottlePrefill(false, { amount: 100, bottleType: 'Formula/Breast' }))
      .toEqual({ amount: '100', bottleType: 'Formula/Breast' });
  });

  it('returns null with no previous feed, no amount, or when editing', () => {
    expect(bottlePrefill(false, null)).toBeNull();
    expect(bottlePrefill(false, undefined)).toBeNull();
    expect(bottlePrefill(false, { amount: 0, bottleType: 'Formula' })).toBeNull();
    expect(bottlePrefill(false, { amount: null })).toBeNull();
    expect(bottlePrefill(true, { amount: 4, unitAbbr: 'OZ' })).toBeNull();
  });
});

describe('pumpPrefill', () => {
  it('copies both sides, total and unit', () => {
    expect(pumpPrefill(false, { leftAmount: 2, rightAmount: 1.5, totalAmount: 3.5, unitAbbr: 'OZ' }))
      .toEqual({ leftAmount: '2', rightAmount: '1.5', totalAmount: '3.5', unitAbbr: 'OZ' });
  });

  it('leaves a missing side empty and keeps the current unit', () => {
    expect(pumpPrefill(false, { leftAmount: 60, rightAmount: null, totalAmount: 60, unitAbbr: null }))
      .toEqual({ leftAmount: '60', rightAmount: '', totalAmount: '60' });
  });

  it('returns null with no previous pump, no amounts, or when editing', () => {
    expect(pumpPrefill(false, null)).toBeNull();
    expect(pumpPrefill(false, undefined)).toBeNull();
    expect(pumpPrefill(false, { leftAmount: null, rightAmount: null, totalAmount: null, unitAbbr: 'ML' })).toBeNull();
    expect(pumpPrefill(true, { leftAmount: 2, totalAmount: 2 })).toBeNull();
  });
});

describe('medicine prefill', () => {
  const logs = [
    { medicineId: 'vitd', doseAmount: 1, unitAbbr: 'DROP' },
    { medicineId: 'para', doseAmount: 2.5, unitAbbr: 'ML' },
    { medicineId: 'para', doseAmount: 5, unitAbbr: 'ML' },
    { medicineId: 'ibu', doseAmount: null, unitAbbr: null },
  ];

  it('picks the newest log the form offers', () => {
    expect(lastMedicineId(false, logs, ['para', 'ibu'])).toBe('para');
    expect(lastMedicineId(false, logs, ['vitd'])).toBe('vitd');
  });

  it('returns null with no logs, no offered medicine, or when editing', () => {
    expect(lastMedicineId(false, [], ['para'])).toBeNull();
    expect(lastMedicineId(false, logs, ['other'])).toBeNull();
    expect(lastMedicineId(false, logs, [])).toBeNull();
    expect(lastMedicineId(true, logs, ['para'])).toBeNull();
  });

  it('uses the newest dose of that medicine', () => {
    expect(lastMedicineDose(false, logs, 'para')).toEqual({ doseAmount: 2.5, unitAbbr: 'ML' });
  });

  it('returns null without a dose, without a log, or when editing', () => {
    expect(lastMedicineDose(false, logs, 'ibu')).toBeNull();
    expect(lastMedicineDose(false, logs, 'other')).toBeNull();
    expect(lastMedicineDose(true, logs, 'para')).toBeNull();
  });

  it('defaults a missing unit to empty', () => {
    expect(lastMedicineDose(false, [{ medicineId: 'x', doseAmount: 1 }], 'x')).toEqual({ doseAmount: 1, unitAbbr: '' });
  });
});
