import { COLOUR } from "./brand";
import { renderEmailFooter } from "./email-footer";
import { renderEmailHeader } from "./email-header";
import { escapeHtml } from "./html";

export { escapeHtml };

export interface IEmailLayout {
  /** The document title, and what a screen reader announces. */
  title: string;
  /** Shown in the inbox preview line, hidden in the body. */
  preheader: string;
  /** Body content: `email-blocks` joined together. */
  body: string[];
  /** Why this person is getting the email, for the footer. */
  footerReason: string;
}

/**
 * The FeastoX email frame: a warm paper page, the centred header, one softly bordered rounded card holding the body, and the footer.
 * Table layout and inline styles only, which is what Gmail, Outlook and the phone mail apps render reliably.
 * Any new email supplies a body and reuses the rest.
 */
export function renderEmailLayout({ title, preheader, body, footerReason }: IEmailLayout): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${escapeHtml(title)}</title>
  <style>
    @media only screen and (max-width: 520px) {
      .card { padding: 28px 20px !important; }
      .gutter { padding: 24px 10px 32px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:${COLOUR.page};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${COLOUR.page};">
    <tr><td class="gutter" align="center" style="padding:40px 16px 48px;">
      <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="width:100%;max-width:560px;">
        <tr><td align="center" style="padding:0 0 24px;">${renderEmailHeader()}</td></tr>
        <tr><td class="card" style="background:${COLOUR.card};border:1px solid ${COLOUR.hairline};border-radius:20px;padding:40px 40px 36px;">
          ${body.join("\n          ")}
        </td></tr>
        <tr><td>${renderEmailFooter(footerReason)}</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
