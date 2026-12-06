/** How far ahead a diner may book, and how much notice the restaurant gets. */
export const RESERVATION_RULES = {
  MIN_NOTICE_MINUTES: 30,
  MAX_DAYS_AHEAD: 60,
  MAX_PARTY_SIZE: 20,
} as const;
