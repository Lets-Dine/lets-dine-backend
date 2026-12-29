import { COLOUR, FONT } from "./brand";
import { escapeHtml } from "./html";

/** Content building blocks for the body of an email. Each returns an HTML string, and every value passed in is escaped. */

/** The email's title, set in a serif so it reads as a name on a menu rather than a system notice. */
export const heading = (text: string) =>
  `<h1 style="margin:0 0 12px;font-family:${FONT.serif};font-size:30px;line-height:1.2;font-weight:400;letter-spacing:-0.4px;color:${COLOUR.ink};">${escapeHtml(text)}</h1>`;

export const paragraph = (text: string) =>
  `<p style="margin:0 0 24px;font-family:${FONT.sans};font-size:15px;line-height:1.6;color:${COLOUR.inkSoft};">${escapeHtml(text)}</p>`;

/** Small print under the main content. */
export const note = (text: string) =>
  `<p style="margin:24px 0 0;font-family:${FONT.sans};font-size:13px;line-height:1.6;color:${COLOUR.inkFaint};">${escapeHtml(text)}</p>`;

/** A short plain-words explanation right under a table, where a page would put a "?" tooltip. */
export const hint = (text: string) =>
  `<p style="margin:8px 0 0;font-family:${FONT.sans};font-size:13px;line-height:1.5;color:${COLOUR.inkFaint};">${escapeHtml(text)}</p>`;

/** A one-time code in a quiet panel. Monospace is for the code itself: the digits line up and read unambiguously. */
export const codeBlock = (code: string) =>
  `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">
  <tr><td align="center" style="background:${COLOUR.panel};border:1px solid ${COLOUR.hairline};border-radius:12px;padding:22px 12px;">
    <span style="padding-left:12px;font-family:${FONT.mono};font-size:34px;line-height:1;font-weight:700;letter-spacing:12px;color:${COLOUR.ink};">${escapeHtml(code)}</span>
  </td></tr>
</table>`;

/** A small rounded status label, green for good news and red for bad. */
export const pill = (text: string, tone: "good" | "bad") =>
  `<span style="display:inline-block;padding:6px 14px;border-radius:999px;background:${tone === "good" ? COLOUR.goodTint : COLOUR.badTint};font-family:${FONT.sans};font-size:13px;font-weight:600;color:${tone === "good" ? COLOUR.good : COLOUR.bad};">${escapeHtml(text)}</span>`;

/** A titled section: the title, then its content, with room above to separate it from the one before. */
export const section = (title: string, content: string) =>
  `<p style="margin:32px 0 10px;font-family:${FONT.sans};font-size:13px;font-weight:700;letter-spacing:0.2px;color:${COLOUR.ink};">${escapeHtml(title)}</p>
${content}`;

export interface IRow {
  cells: string[];
  /** `strong` for a total, `quiet` for a breakdown line under one. */
  emphasis?: "strong" | "quiet";
  /** Colours the last cell, for amounts that carry good or bad news. */
  tone?: "good" | "bad";
}

/** A table of rows with a hairline under each. The first column is left-aligned and the rest right-aligned, as figures should be. */
export const rows = (items: IRow[], header?: string[]) => {
  const cell = (text: string, i: number, last: boolean, r: IRow) => {
    const quiet = r.emphasis === "quiet";
    const colour = r.tone && last ? COLOUR[r.tone] : quiet ? COLOUR.inkFaint : COLOUR.ink;
    const pad = quiet ? 4 : 11;
    return `<td align="${i === 0 ? "left" : "right"}" style="padding:${pad}px 0 ${pad}px ${i === 0 ? (quiet ? 14 : 0) : 12}px;border-bottom:${quiet ? "0" : `1px solid ${COLOUR.hairline}`};font-family:${FONT.sans};font-size:${quiet ? 13 : 15}px;font-weight:${r.emphasis === "strong" ? 700 : 400};color:${colour};">${escapeHtml(text)}</td>`;
  };
  const head = header
    ? `<tr>${header.map((h, i) => `<td align="${i === 0 ? "left" : "right"}" style="padding:0 0 6px ${i === 0 ? 0 : 12}px;font-family:${FONT.sans};font-size:12px;color:${COLOUR.inkFaint};">${escapeHtml(h)}</td>`).join("")}</tr>`
    : "";
  const body = items.map(r => `<tr>${r.cells.map((c, i) => cell(c, i, i === r.cells.length - 1, r)).join("")}</tr>`).join("");
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${head}${body}</table>`;
};

/** A quiet panel for a person's own words. */
export const quote = (label: string, text: string) =>
  `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:28px;">
  <tr><td style="background:${COLOUR.panel};border:1px solid ${COLOUR.hairline};border-radius:12px;padding:16px 18px;font-family:${FONT.sans};font-size:14px;line-height:1.6;color:${COLOUR.inkSoft};">
    <span style="font-size:12px;color:${COLOUR.inkFaint};">${escapeHtml(label)}</span><br>${escapeHtml(text)}
  </td></tr>
</table>`;

/** The one action of an email: a dark button. */
export const button = (label: string, href: string) =>
  `<table role="presentation" cellspacing="0" cellpadding="0" style="margin-top:32px;">
  <tr><td style="border-radius:12px;background:${COLOUR.ink};"><a href="${escapeHtml(href)}" style="display:inline-block;padding:13px 24px;font-family:${FONT.sans};font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;">${escapeHtml(label)}</a></td></tr>
</table>`;

/** A restaurant's own logo as a small rounded tile. Anything that is not a plain http(s) address renders nothing. */
export const logoTile = (url: string | null | undefined, alt: string) =>
  url && /^https?:\/\//i.test(url)
    ? `<img src="${escapeHtml(url)}" width="56" height="56" alt="${escapeHtml(alt)}" style="display:block;width:56px;height:56px;margin:0 0 18px;border:1px solid ${COLOUR.hairline};border-radius:14px;object-fit:cover;background:${COLOUR.card};">`
    : "";
