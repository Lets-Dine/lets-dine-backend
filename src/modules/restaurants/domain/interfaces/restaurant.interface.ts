import { DeliveryChannel } from "@prisma/client";
import { WeeklyHours } from "../utils/opening-hours.util";

export interface IRestaurant {
  id: string;
  name: string;
  /** Registered business name printed on receipts. */
  legalName: string;
  slug: string;
  tagline: string;
  description: string;
  coverImageUrl: string | null;
  logoUrl: string | null;
  currency: string;
  timezone: string;
  /** Ratios (0..1) the order total is built from — §41, never hardcoded. */
  serviceChargeRate: number;
  taxRate: number;
  /** Flat minor-unit delivery charge; null/0 = no fee. */
  deliveryFeeAmount: number | null;
  /** Off = no delivery orders; the menu stays visible. */
  deliveryEnabled: boolean;
  /** Off = diners cannot order for pick-up; staff still can. */
  pickupEnabled: boolean;
  /** APP = orders placed in the app; WHATSAPP = the diner messages `whatsappNumber` instead. */
  deliveryChannel: DeliveryChannel;
  whatsappNumber: string | null;
  /** Whether starting a dish takes its recipe off stock; a branch or dish may override it. */
  autoConsumeStock: boolean;
  /** VAT/PAN registration number printed on receipts. */
  vatPanNumber: string | null;
  /** Registered for VAT: only then are bills tax invoices. */
  vatRegistered: boolean;
  /** Pinned restaurant location — the start of every delivery route. Coordinates are both set or both null. */
  addressName: string | null;
  latitude: number | null;
  longitude: number | null;
  googleUrl: string | null;
  /** Display number for diners; `whatsappNumber` is the separate wa.me number. */
  phone: string | null;
  instagramUrl: string | null;
  facebookUrl: string | null;
  tiktokUrl: string | null;
  websiteUrl: string | null;
  /** Null = hours not set. An empty array for a day means closed. */
  openingHours: WeeklyHours | null;
  /** Off = diners cannot request a table. */
  reservationsEnabled: boolean;
  /** Null = set up by us, not yet claimed by its owner. */
  claimedAt: Date | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}
