import { COLOUR, FONT } from "./brand";
import { escapeHtml } from "./html";

/** Content building blocks for the body of an email. Each returns an HTML string, and every value passed in is escaped. */

export const heading = (text: string) =>
  `<h1 style="margin:0 0 12px;font-family:${FONT.sans};font-size:26px;line-height:1.25;font-weight:700;letter-spacing:-0.5px;color:${COLOUR.ink};">${escapeHtml(text)}</h1>`;

export const paragraph = (text: string) =>
  `<p style="margin:0 0 24px;font-family:${FONT.sans};font-size:15px;line-height:1.6;color:${COLOUR.inkSoft};">${escapeHtml(text)}</p>`;

/** Small print under the main content. */
export const note = (text: string) =>
  `<p style="margin:24px 0 0;font-family:${FONT.sans};font-size:13px;line-height:1.6;color:${COLOUR.inkFaint};">${escapeHtml(text)}</p>`;

/** A one-time code in a quiet panel. Monospace is for the code itself: the digits line up and read unambiguously. */
export const codeBlock = (code: string) =>
  `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">
  <tr><td align="center" style="background:${COLOUR.panel};border:1px solid ${COLOUR.hairline};border-radius:12px;padding:22px 12px;">
    <span style="padding-left:12px;font-family:${FONT.mono};font-size:34px;line-height:1;font-weight:700;letter-spacing:12px;color:${COLOUR.ink};">${escapeHtml(code)}</span>
  </td></tr>
</table>`;
