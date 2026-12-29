import { AuditAction } from "@prisma/client";
import { z } from "zod";
import { paginationSchema } from "../../../../../common/dto";

export const fetchAuditLogsSchema = z.object({
  ...paginationSchema,
  action: z.nativeEnum(AuditAction).optional(),
  actorId: z.string().uuid().optional(),
  /** Repeatable exact match, e.g. ?subject=Order%20%231023&subject=Payment%20<id> for one order's history. */
  subject: z
    .union([z.string().max(200), z.array(z.string().max(200)).max(20)])
    .optional()
    .transform(value => (value === undefined ? undefined : Array.isArray(value) ? value : [value])),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export type FetchAuditLogsQuery = z.infer<typeof fetchAuditLogsSchema>;
