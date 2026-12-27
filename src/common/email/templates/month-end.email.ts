import { formatMinor } from "../../utils/money.util";
import { IEmail } from "../email.service";
import { BRAND, COLOUR, FONT } from "./brand";
import { renderEmailLayout } from "./branded-layout";
import { button, heading, IRow, logoTile, note, paragraph, rows, section } from "./email-blocks";
import { escapeHtml } from "./html";

/** One finding from the insights page, trimmed for an email: what is wrong, and the first few things it is about. */
export interface IMonthEndFinding {
  severity: "high" | "medium" | "low";
  message: string;
  names: string[];
  /** How many more there were than `names` shows. */
  more: number;
}

export interface IMonthEndEmail {
  restaurantName: string;
  restaurantLogoUrl?: string | null;
  branchName: string;
  /** "December 2026". */
  monthLabel: string;
  currency: string;
  /** Completed orders and their value for the month, against the month before. Left out when the figures could not be read. */
  month?: { orders: number; revenue: number; ordersChange: number | null; revenueChange: number | null };
  setupScore: number;
  /** Setup gaps and demand signals, most severe first. */
  gaps: IMonthEndFinding[];
  signals: IMonthEndFinding[];
  /** False when the month is too young for the demand checks that compare dishes with last month. */
  demandReady: boolean;
}

const SEVERITY_LABEL = { high: "Fix first", medium: "Worth fixing", low: "When you can" } as const;
const SEVERITY_COLOUR = { high: COLOUR.bad, medium: COLOUR.ink, low: COLOUR.inkFaint } as const;

const change = (pct: number | null) =>
  pct === null ? "" : pct === 0 ? "same as last month" : `${pct > 0 ? "+" : "-"}${Math.abs(pct)}% vs last month`;
const tone = (pct: number | null) => (pct === null || pct === 0 ? undefined : pct > 0 ? ("good" as const) : ("bad" as const));
const names = (f: IMonthEndFinding) => (f.names.length ? f.names.join(", ") + (f.more > 0 ? ` and ${f.more} more` : "") : "");

/** A finding as a short block: severity, the message, then the names it is about in a quieter line. */
const finding = (f: IMonthEndFinding) =>
  `<p style="margin:0 0 14px;font-family:${FONT.sans};font-size:15px;line-height:1.5;color:${COLOUR.ink};"><span style="font-size:12px;font-weight:700;color:${SEVERITY_COLOUR[f.severity]};">${SEVERITY_LABEL[f.severity]}</span><br>${escapeHtml(f.message)}${
    names(f) ? `<br><span style="font-size:13px;color:${COLOUR.inkFaint};">${escapeHtml(names(f))}</span>` : ""
  }</p>`;

const lines = (xs: IMonthEndFinding[]) =>
  xs.flatMap(f => [`- ${SEVERITY_LABEL[f.severity]}: ${f.message}`, ...(names(f) ? [`  ${names(f)}`] : [])]);

/** The month-end review an owner gets when a branch closes its books on the last day of the month. */
export function monthEndEmail(d: IMonthEndEmail): Omit<IEmail, "to"> {
  const money = (minor: number) => `${d.currency} ${formatMinor(minor)}`;
  const subject = `${d.restaurantName} - ${d.monthLabel} in review - setup ${d.setupScore}% complete`;
  const figures: IRow[] = d.month
    ? [
        { cells: ["Orders completed", String(d.month.orders), change(d.month.ordersChange)], tone: tone(d.month.ordersChange) },
        { cells: ["Sales", money(d.month.revenue), change(d.month.revenueChange)], tone: tone(d.month.revenueChange) },
      ]
    : [];
  const url = `${BRAND.url}/admin/insights`;
  const nothing = d.gaps.length === 0 && d.signals.length === 0;

  const text = [
    d.restaurantName,
    `${d.branchName} - ${d.monthLabel} in review`,
    "",
    ...(figures.length ? [...figures.map(r => r.cells.filter(Boolean).join(" - ")), ""] : []),
    `Setup is ${d.setupScore}% complete.`,
    ...(d.gaps.length ? ["", "To fix:", ...lines(d.gaps)] : []),
    ...(d.signals.length ? ["", "To watch:", ...lines(d.signals)] : []),
    ...(!d.demandReady ? ["", "Checks that compare dishes with last month need the month to be a week old."] : []),
    ...(nothing ? ["", "Nothing needs your attention."] : []),
    "",
    `See the full breakdown: ${url}`,
    "",
    "FeastoX - support@feastox.com",
  ].join("\n");

  return {
    subject,
    text,
    html: renderEmailLayout({
      title: subject,
      preheader: nothing
        ? `${d.monthLabel}: nothing needs your attention.`
        : `${d.gaps.length + d.signals.length} things to look at for next month.`,
      footerReason: "You are receiving this because you are an owner of this restaurant on FeastoX.",
      body: [
        logoTile(d.restaurantLogoUrl, d.restaurantName),
        heading(`${d.monthLabel} in review`),
        paragraph(`${d.restaurantName} · ${d.branchName}`),
        ...(figures.length ? [section("The month", rows(figures))] : []),
        section(
          "Setup",
          paragraph(`Setup is ${d.setupScore}% complete.${d.gaps.length ? "" : " Nothing is missing that would cost you sales."}`)
        ),
        ...(d.gaps.length ? [d.gaps.map(finding).join("")] : []),
        ...(d.signals.length ? [section("What to watch next month", d.signals.map(finding).join(""))] : []),
        ...(d.demandReady ? [] : [note("Checks that compare dishes with last month need the month to be a week old.")]),
        button("See the full breakdown", url),
      ],
    }),
  };
}
