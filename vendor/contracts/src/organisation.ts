import { z } from "zod";

export const exactOrganisationQuantitySchema = z.string().regex(/^(0|[1-9][0-9]{0,39})$/);
export const organisationLimitSchema = exactOrganisationQuantitySchema.nullable();
export const organisationTimeZoneSchema = z.string().max(100).refine(value => {
  try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; }
}, "Choose an IANA time zone");
