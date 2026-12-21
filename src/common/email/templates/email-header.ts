import { BRAND, COLOUR, FONT } from "./brand";

/** The top of every email: the transparent mark beside the wordmark, centred over the card. */
export function renderEmailHeader(): string {
  return `<table role="presentation" cellspacing="0" cellpadding="0" align="center">
  <tr>
    <td style="padding-right:0;"><a href="${BRAND.url}" style="text-decoration:none;"><img src="${BRAND.logoUrl}" width="64" height="64" alt="" style="display:block;width:64px;height:64px;border:0;"></a></td>
    <td style="font-family:${FONT.sans};font-size:29px;font-weight:700;letter-spacing:-0.7px;color:${COLOUR.ink};"><a href="${BRAND.url}" style="color:${COLOUR.ink};text-decoration:none;">Feasto<span style="color:${COLOUR.flame};">X</span></a></td>
  </tr>
</table>`;
}
