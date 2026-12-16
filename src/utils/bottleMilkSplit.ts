import { convertVolume } from './unit-conversion';

/** Minimal shape of a bottle feed needed to split breast milk from formula. */
export interface BottleFeedLike {
  type?: string;
  bottleType?: string | null;
  amount?: number | null;
  breastMilkAmount?: number | null;
  unitAbbr?: string | null;
}

export interface BottleMilkSplit {
  breastMilk: number;
  formula: number;
  unit: string;
}

/**
 * Bottled breast milk and formula totals (#302). A "Formula/Breast" bottle adds
 * its breastMilkAmount to breast milk and the rest of its amount to formula; one
 * without breastMilkAmount can't be split and is left out. Amounts convert to
 * the unit of the first counted bottle (default OZ).
 */
export function splitBottleMilk(feeds: unknown[]): BottleMilkSplit {
  const result: BottleMilkSplit = { breastMilk: 0, formula: 0, unit: '' };
  for (const raw of feeds) {
    const feed = raw as BottleFeedLike;
    if (feed?.type !== 'BOTTLE') continue;
    const amount = feed.amount || 0;
    let breastMilk = 0;
    let formula = 0;
    if (feed.bottleType === 'Breast Milk') breastMilk = amount;
    else if (feed.bottleType === 'Formula') formula = amount;
    else if (feed.bottleType === 'Formula/Breast' && feed.breastMilkAmount != null) {
      breastMilk = feed.breastMilkAmount;
      formula = Math.max(0, amount - breastMilk);
    } else continue;
    const unit = feed.unitAbbr || 'OZ';
    result.unit ||= unit;
    result.breastMilk += convertVolume(breastMilk, unit, result.unit);
    result.formula += convertVolume(formula, unit, result.unit);
  }
  result.unit ||= 'OZ';
  return result;
}
