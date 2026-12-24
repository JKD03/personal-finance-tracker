// Core domain types for finance_tracker.
// Dates are always ISO calendar dates (YYYY-MM-DD) in local time.

export type Currency = 'INR' | 'USD';
export type UnitType = 'currency' | 'grams' | 'units';
export type CategoryKind = 'market' | 'fixed';
export type TxnType = 'invest' | 'withdraw' | 'income';

export interface Category {
  id: number;
  name: string;
  color: string;
  kind: CategoryKind;
  sortOrder: number;
  archived: boolean;
}

export interface Investment {
  id: number;
  name: string;
  categoryId: number;
  currency: Currency;
  unitType: UnitType;
  archived: boolean;
  sortOrder: number;
  notes: string | null;
  /** Optional estimated date the first money went in. Used only for "since inception" estimated XIRR. */
  inceptionDate: string | null;
}

export interface Snapshot {
  id: number;
  date: string;
  /** USD → INR rate used to value USD holdings on this date. Never invented: null when unknown. */
  usdInr: number | null;
  /** INR market price per gram of gold on this date. Optional. */
  goldPerGram: number | null;
  notes: string | null;
  source: 'manual' | 'import';
}

export interface SnapshotValue {
  snapshotId: number;
  investmentId: number;
  /** INR invested (cost basis). For USD assets this is an optional explicit INR override. */
  invested: number | null;
  /** INR market value. For USD assets an optional explicit INR override; for grams the INR valuation. */
  current: number | null;
  /** USD invested, for USD assets. */
  investedNative: number | null;
  /** USD market value, for USD assets. */
  currentNative: number | null;
  /** Quantity (grams / units) for quantity-based assets. */
  quantity: number | null;
  note: string | null;
}

export interface Transaction {
  id: number;
  investmentId: number;
  date: string;
  type: TxnType;
  amount: number;
  note: string | null;
}

export interface Dataset {
  categories: Category[];
  investments: Investment[];
  snapshots: Snapshot[];
  values: SnapshotValue[];
  transactions: Transaction[];
}

export const emptyDataset = (): Dataset => ({
  categories: [],
  investments: [],
  snapshots: [],
  values: [],
  transactions: [],
});
