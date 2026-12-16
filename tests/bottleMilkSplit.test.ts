import { describe, it, expect } from 'vitest';
import { splitBottleMilk } from '@/src/utils/bottleMilkSplit';

// Issue #302: "Formula/Breast" bottles store breastMilkAmount next to the
// total amount; reports split them into the breast milk and formula totals.
describe('splitBottleMilk', () => {
  it('returns zeros for no feeds', () => {
    expect(splitBottleMilk([])).toEqual({ breastMilk: 0, formula: 0, unit: 'OZ' });
  });

  it('sums plain breast milk and formula bottles', () => {
    const feeds = [
      { type: 'BOTTLE', bottleType: 'Breast Milk', amount: 3, unitAbbr: 'OZ' },
      { type: 'BOTTLE', bottleType: 'Formula', amount: 4, unitAbbr: 'OZ' },
      { type: 'BOTTLE', bottleType: 'Formula', amount: 2, unitAbbr: 'OZ' },
    ];
    expect(splitBottleMilk(feeds)).toEqual({ breastMilk: 3, formula: 6, unit: 'OZ' });
  });

  it('splits a mixed bottle into breast milk and formula', () => {
    const feeds = [{ type: 'BOTTLE', bottleType: 'Formula/Breast', amount: 120, breastMilkAmount: 50, unitAbbr: 'ML' }];
    expect(splitBottleMilk(feeds)).toEqual({ breastMilk: 50, formula: 70, unit: 'ML' });
  });

  it('leaves a mixed bottle without breastMilkAmount out of both totals', () => {
    const feeds = [
      { type: 'BOTTLE', bottleType: 'Formula/Breast', amount: 120, breastMilkAmount: null, unitAbbr: 'ML' },
      { type: 'BOTTLE', bottleType: 'Formula', amount: 60, unitAbbr: 'ML' },
    ];
    expect(splitBottleMilk(feeds)).toEqual({ breastMilk: 0, formula: 60, unit: 'ML' });
  });

  it('counts only the breast milk of a mixed bottle without a total amount', () => {
    const feeds = [{ type: 'BOTTLE', bottleType: 'Formula/Breast', amount: null, breastMilkAmount: 40, unitAbbr: 'ML' }];
    expect(splitBottleMilk(feeds)).toEqual({ breastMilk: 40, formula: 0, unit: 'ML' });
  });

  it('never reports negative formula when breastMilkAmount exceeds the total', () => {
    const feeds = [{ type: 'BOTTLE', bottleType: 'Formula/Breast', amount: 30, breastMilkAmount: 40, unitAbbr: 'ML' }];
    expect(splitBottleMilk(feeds)).toEqual({ breastMilk: 40, formula: 0, unit: 'ML' });
  });

  it('converts other units into the first bottle unit', () => {
    const feeds = [
      { type: 'BOTTLE', bottleType: 'Formula', amount: 100, unitAbbr: 'ML' },
      { type: 'BOTTLE', bottleType: 'Breast Milk', amount: 1, unitAbbr: 'OZ' },
    ];
    const result = splitBottleMilk(feeds);
    expect(result.unit).toBe('ML');
    expect(result.formula).toBe(100);
    expect(result.breastMilk).toBeCloseTo(29.5735, 3);
  });

  it('defaults a missing unit to OZ', () => {
    const feeds = [{ type: 'BOTTLE', bottleType: 'Formula', amount: 4 }];
    expect(splitBottleMilk(feeds)).toEqual({ breastMilk: 0, formula: 4, unit: 'OZ' });
  });

  it('ignores milk, other, uncategorized and non-bottle feeds', () => {
    const feeds = [
      { type: 'BOTTLE', bottleType: 'Milk', amount: 5, unitAbbr: 'OZ' },
      { type: 'BOTTLE', bottleType: 'Other', amount: 5, unitAbbr: 'OZ' },
      { type: 'BOTTLE', amount: 5, unitAbbr: 'OZ' },
      { type: 'BREAST', amount: 10 },
      { type: 'SOLIDS', bottleType: 'Formula', amount: 2, unitAbbr: 'TBSP' },
      { duration: 30 },
    ];
    expect(splitBottleMilk(feeds)).toEqual({ breastMilk: 0, formula: 0, unit: 'OZ' });
  });
});
