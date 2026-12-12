/** Prisma's code for a foreign-key refusal: a row was linked to the one being deleted after the check ran. */
export const isForeignKeyViolation = (error: unknown): boolean =>
  typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2003";
