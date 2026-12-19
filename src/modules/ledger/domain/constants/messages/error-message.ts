export const LEDGER_ERROR_MESSAGES = {
  EXPENSE_NOT_FOUND: { key: "LEDGER_EXPENSE_NOT_FOUND", message: "This expense no longer exists" },
  EXPENSE_ALREADY_CLOSED: { key: "LEDGER_EXPENSE_ALREADY_CLOSED", message: "This expense belongs to a closed period and can't be removed" },
  EXPENSE_FROM_REFUND: {
    key: "LEDGER_EXPENSE_FROM_REFUND",
    message: "This money went back to a customer as a refund, so it can only be changed from that sale",
  },
  EXPENSE_FROM_SUPPLIER_PAYMENT: {
    key: "LEDGER_EXPENSE_FROM_SUPPLIER_PAYMENT",
    message: "This entry is a payment to a supplier and can't be removed from the daybook",
  },
  EXPENSE_FROM_DELIVERY: {
    key: "LEDGER_EXPENSE_FROM_DELIVERY",
    message: "This entry was posted by a delivery settlement and can't be removed from the daybook",
  },
  EXPENSE_FROM_RECURRING: {
    key: "LEDGER_EXPENSE_FROM_RECURRING",
    message: "This entry was posted from a recurring expense and can't be removed from the daybook",
  },
  EXPENSE_STOCK_USED: {
    key: "LEDGER_EXPENSE_STOCK_USED",
    message: "Some of this purchase has already been used or adjusted, so it can't be removed from the daybook",
  },
  ALREADY_CLOSED_TODAY: {
    key: "LEDGER_ALREADY_CLOSED_TODAY",
    message: "Today's books are already closed. Reopen the last close to add to it.",
  },
  NOTHING_TO_REOPEN: { key: "LEDGER_NOTHING_TO_REOPEN", message: "There is no closed period to reopen" },
  RECURRING_NOT_FOUND: { key: "LEDGER_RECURRING_NOT_FOUND", message: "This recurring expense no longer exists" },
  RECURRING_NOT_DUE: {
    key: "LEDGER_RECURRING_NOT_DUE",
    message: "That date is not the next one waiting. Handle the earliest due date first — it may already have been handled.",
  },
  RECURRING_BAD_DAY: { key: "LEDGER_RECURRING_BAD_DAY", message: "A monthly cost is due on day 1–31, a weekly one on a weekday 0–6" },
  ACCOUNT_NOT_FOUND: { key: "LEDGER_ACCOUNT_NOT_FOUND", message: "That account isn't available at this branch" },
  ACCOUNT_NOT_COUNTABLE: {
    key: "LEDGER_ACCOUNT_NOT_COUNTABLE",
    message: "An archived account can't be counted. Restore it first.",
  },
  ACCOUNT_ARCHIVED: { key: "LEDGER_ACCOUNT_ARCHIVED", message: "An archived account can't take new money. Restore it first." },
  TRANSFER_NEEDS_BOTH_ACCOUNTS: {
    key: "LEDGER_TRANSFER_NEEDS_BOTH_ACCOUNTS",
    message: "A transfer names both accounts, or neither to use the defaults",
  },
  TRANSFER_SAME_ACCOUNT: { key: "LEDGER_TRANSFER_SAME_ACCOUNT", message: "A transfer must move money between two different accounts" },
  TRANSFER_WRONG_SIDES: {
    key: "LEDGER_TRANSFER_WRONG_SIDES",
    message: "A deposit goes from the drawer to a bank or wallet; a withdrawal goes the other way",
  },
  TO_ACCOUNT_ONLY_FOR_TRANSFERS: {
    key: "LEDGER_TO_ACCOUNT_ONLY_FOR_TRANSFERS",
    message: "Only a deposit or withdrawal can name a second account",
  },
};
