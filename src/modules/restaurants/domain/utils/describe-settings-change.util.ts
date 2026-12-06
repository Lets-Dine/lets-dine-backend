import { IRestaurant } from "../interfaces/restaurant.interface";

const TRACKED_FIELDS: (keyof IRestaurant)[] = [
  "name",
  "legalName",
  "tagline",
  "description",
  "coverImageUrl",
  "logoUrl",
  "currency",
  "timezone",
  "serviceChargeRate",
  "taxRate",
  "deliveryFeeAmount",
  "deliveryEnabled",
  "pickupEnabled",
  "deliveryChannel",
  "whatsappNumber",
  "autoConsumeStock",
  "vatPanNumber",
  "vatRegistered",
  "addressName",
  "latitude",
  "longitude",
  "isActive",
  "phone",
  "instagramUrl",
  "facebookUrl",
  "tiktokUrl",
  "websiteUrl",
  "openingHours",
  "reservationsEnabled",
];

/**
 * §51 — the audit entry has to say what actually changed, so build the
 * before → after line here rather than logging "settings updated" and nothing.
 */
export function describeSettingsChange(before: IRestaurant, after: IRestaurant): string {
  // JSON compare so an object-valued field (openingHours) is not "changed" just because it is a new reference.
  return TRACKED_FIELDS.filter(field => JSON.stringify(before[field]) !== JSON.stringify(after[field]))
    .map(field => `${field}: ${format(before[field])} → ${format(after[field])}`)
    .join(", ");
}

function format(value: IRestaurant[keyof IRestaurant]): string {
  if (value === null || value === undefined || value === "") return "—";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}
