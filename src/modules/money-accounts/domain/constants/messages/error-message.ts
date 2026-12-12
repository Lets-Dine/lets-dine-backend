export const MONEY_ACCOUNT_ERROR_MESSAGES = {
  NOT_FOUND: { key: "MONEY_ACCOUNT_NOT_FOUND", message: "That account could not be found" },
  NAME_TAKEN: { key: "MONEY_ACCOUNT_NAME_TAKEN", message: "An account or payment method with this name already exists" },
  BRANCH_NOT_FOUND: { key: "MONEY_ACCOUNT_BRANCH_NOT_FOUND", message: "That branch could not be found" },
  DEFAULT_ARCHIVE: { key: "MONEY_ACCOUNT_DEFAULT_ARCHIVE", message: "Make another account the default before archiving this one" },
  DEFAULT_DELETE: { key: "MONEY_ACCOUNT_DEFAULT_DELETE", message: "Make another account the default before deleting this one" },
  ACCOUNT_HAS_HISTORY: { key: "MONEY_ACCOUNT_HAS_HISTORY", message: "Money has moved through this account, so it can only be archived" },
  METHOD_IN_USE_BY_DELIVERY: {
    key: "PAYMENT_METHOD_IN_USE_BY_DELIVERY",
    message: "A delivered order still to be settled was paid with this method. Settle it first, or archive the method instead.",
  },
  IN_USE: { key: "MONEY_ACCOUNT_IN_USE", message: "Payment methods still pay into this account. Move them to another account first." },
  TYPE_MISMATCH: { key: "MONEY_ACCOUNT_TYPE_MISMATCH", message: "That account cannot take this kind of payment" },
  METHOD_NOT_FOUND: { key: "PAYMENT_METHOD_NOT_FOUND", message: "That payment method is not set up for this restaurant" },
  METHOD_DISABLED: { key: "PAYMENT_METHOD_DISABLED", message: "That payment method is switched off" },
  METHOD_NAME_TAKEN: { key: "PAYMENT_METHOD_NAME_TAKEN", message: "A payment method with this name already exists" },
  OVERRIDE_NOT_ALLOWED: { key: "PAYMENT_METHOD_OVERRIDE_NOT_ALLOWED", message: "This payment method always pays into its own account" },
  ACCOUNT_NOT_AT_BRANCH: { key: "MONEY_ACCOUNT_NOT_AT_BRANCH", message: "That account is not used at this branch" },
  DEFAULT_UNSET: { key: "MONEY_ACCOUNT_DEFAULT_UNSET", message: "Make another account the default instead, so every type keeps one" },
  NO_DEFAULT_ACCOUNT: {
    key: "MONEY_ACCOUNT_NO_DEFAULT",
    message: "There is no account to take this payment into. Set one up in Settings.",
  },
};
