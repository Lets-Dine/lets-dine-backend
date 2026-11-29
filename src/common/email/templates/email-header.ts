import { BRAND, COLOUR, FONT } from "./brand";

/** The top of every email: the logo and the wordmark. */
export function renderEmailHeader(): string {
  return `<table role="presentation" cellspacing="0" cellpadding="0">
  <tr>
    <td style="padding-right:10px;"><a href="${BRAND.url}" style="text-decoration:none;"><img src="${BRAND.logoUrl}" width="36" height="36" alt="${BRAND.name}" style="display:block;width:36px;height:36px;border:0;border-radius:9px;"></a></td>
    <td style="font-family:${FONT.sans};font-size:20px;font-weight:700;letter-spacing:-0.3px;color:${COLOUR.ink};"><a href="${BRAND.url}" style="color:${COLOUR.ink};text-decoration:none;">Feasto<span style="color:${COLOUR.flame};">X</span></a></td>
  </tr>
</table>`;
}
