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
 * The FeastoX email frame: a white page, the header, one softly bordered rounded card holding the body, and the footer.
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
</head>
<body style="margin:0;padding:0;background:${COLOUR.page};">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${COLOUR.page};">
    <tr><td align="center" style="padding:32px 16px 40px;">
      <table role="presentation" width="520" cellspacing="0" cellpadding="0" style="width:100%;max-width:520px;">
        <tr><td style="padding:0 4px 20px;">${renderEmailHeader()}</td></tr>
        <tr><td style="background:${COLOUR.page};border:1px solid ${COLOUR.hairline};border-radius:16px;padding:36px 32px;">
          ${body.join("\n          ")}
        </td></tr>
        <tr><td>${renderEmailFooter(footerReason)}</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
