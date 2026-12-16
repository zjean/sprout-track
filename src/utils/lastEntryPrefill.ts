/**
 * Map a baby's last entry of a kind to initial values for a NEW entry form
 * (upstream #294). Every function returns null when editing or when there is
 * nothing usable to copy, so callers can simply skip the prefill.
 */

interface LastBottleFeed {
  amount?: number | null;
  unitAbbr?: string | null;
  bottleType?: string | null;
  breastMilkAmount?: number | null;
}

export function bottlePrefill(editing: boolean, last: LastBottleFeed | null | undefined) {
  if (editing || !last?.amount) return null;
  const bottleType = last.bottleType || '';
  return {
    amount: last.amount.toString(),
    ...(last.unitAbbr && { unit: last.unitAbbr }),
    bottleType,
    ...(bottleType === 'Formula/Breast' && last.breastMilkAmount != null && {
      breastMilkAmount: last.breastMilkAmount.toString(),
      formulaAmount: (last.amount - last.breastMilkAmount).toString(),
    }),
  };
}

interface LastPump {
  leftAmount?: number | null;
  rightAmount?: number | null;
  totalAmount?: number | null;
  unitAbbr?: string | null;
}

export function pumpPrefill(editing: boolean, last: LastPump | null | undefined) {
  if (editing || !last) return null;
  if (last.leftAmount == null && last.rightAmount == null && last.totalAmount == null) return null;
  return {
    leftAmount: last.leftAmount?.toString() || '',
    rightAmount: last.rightAmount?.toString() || '',
    totalAmount: last.totalAmount?.toString() || '',
    ...(last.unitAbbr && { unitAbbr: last.unitAbbr }),
  };
}

interface LastMedicineLog {
  medicineId: string;
  doseAmount?: number | null;
  unitAbbr?: string | null;
}

/** Dose + unit of the most recent log of `medicineId` (logs newest first). */
export function lastMedicineDose(editing: boolean, logs: LastMedicineLog[], medicineId: string) {
  if (editing) return null;
  const log = logs.find(l => l.medicineId === medicineId);
  if (!log?.doseAmount) return null;
  return { doseAmount: log.doseAmount, unitAbbr: log.unitAbbr || '' };
}

/**
 * Medicine of the most recent log the form offers (`medicineIds`: the active
 * medicines, or supplements, it lists). Its dose comes from lastMedicineDose.
 */
export function lastMedicineId(editing: boolean, logs: LastMedicineLog[], medicineIds: string[]) {
  if (editing) return null;
  return logs.find(l => medicineIds.includes(l.medicineId))?.medicineId ?? null;
}
