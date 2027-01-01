/** What a supplier is still owed: credit deliveries less payments, never below zero. */
/** Signed: positive is what we owe the supplier (to pay), negative is what the supplier owes us (to collect). */
export const balanceOf = (credit: number, paid: number): number => credit - paid;

export const owedOf = (credit: number, paid: number): number => Math.max(0, credit - paid);
