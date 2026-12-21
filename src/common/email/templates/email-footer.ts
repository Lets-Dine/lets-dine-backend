import { BRAND, COLOUR, FONT } from "./brand";
import { escapeHtml } from "./html";

/** The foot of every email: why the person got it, who to write to, the copyright line. */
export function renderEmailFooter(reason: string, now: Date = new Date()): string {
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">
  <tr><td align="center" style="padding:28px 12px 0;font-family:${FONT.sans};font-size:12px;line-height:1.7;color:${COLOUR.inkFaint};">
    ${escapeHtml(reason)}<br>
    <a href="mailto:${BRAND.supportEmail}" style="color:${COLOUR.inkFaint};text-decoration:underline;">${BRAND.supportEmail}</a> &nbsp;&middot;&nbsp; &copy; ${now.getFullYear()} <a href="${BRAND.url}" style="color:${COLOUR.inkFaint};text-decoration:none;">${BRAND.name}</a>
  </td></tr>
</table>`;
}
