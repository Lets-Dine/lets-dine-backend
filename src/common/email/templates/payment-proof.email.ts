import { formatMinor } from "../../utils/money.util";
import { IEmail } from "../email.service";
import { renderEmailLayout } from "./branded-layout";
import { button, heading, note, paragraph, rows, section } from "./email-blocks";

export interface IPaymentProofEmail {
  restaurantName: string;
  restaurantSlug: string;
  /** The person who submitted it. */
  submittedBy: { name: string; email: string };
  invoiceNumber: string;
  /** What the invoice is for, e.g. "Renewal" or "Upgrade". */
  kind: string;
  planName: string;
  amount: number;
  currency: string;
  periodStart: Date;
  periodEnd: Date;
  proofUrl: string;
  submittedAt: Date;
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/** Tells the sales team a restaurant says it paid by eSewa QR, with the screenshot to check against the statement. */
export function paymentProofEmail(d: IPaymentProofEmail): Omit<IEmail, "to"> {
  const money = `${d.currency} ${formatMinor(d.amount)}`;
  const subject = `eSewa payment to confirm: ${d.restaurantName}, ${money}`;
  const lines: [string, string][] = [
    ["Restaurant", `${d.restaurantName} (${d.restaurantSlug})`],
    ["Submitted by", `${d.submittedBy.name} <${d.submittedBy.email}>`],
    ["Invoice", d.invoiceNumber],
    ["For", `${d.kind}, ${d.planName}`],
    ["Amount", money],
    ["Period", `${day(d.periodStart)} to ${day(d.periodEnd)}`],
    ["Sent at", d.submittedAt.toISOString()],
  ];
  const text = [
    `${d.restaurantName} says it paid ${money} by eSewa QR.`,
    ...lines.map(([k, v]) => `${k}: ${v}`),
    `Screenshot: ${d.proofUrl}`,
    "Check it against the eSewa statement, then mark the invoice paid.",
  ].join("\n");

  return {
    subject,
    text,
    html: renderEmailLayout({
      title: subject,
      preheader: `${d.restaurantName} sent a screenshot for invoice ${d.invoiceNumber}.`,
      footerReason: "You are receiving this because you are on the FeastoX sales team.",
      body: [
        heading("eSewa payment to confirm"),
        paragraph(`${d.restaurantName} says it paid by scanning the eSewa QR. The invoice stays open until you confirm the money arrived.`),
        section("Details", rows(lines.map(([k, v]) => ({ cells: [k, v] })))),
        button("Open the screenshot", d.proofUrl),
        note("Check the amount and transaction against the eSewa statement, then mark the invoice paid in the platform console."),
      ],
    }),
  };
}
