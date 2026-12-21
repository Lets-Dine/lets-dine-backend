import { BRAND } from "../brand";
import { renderEmailLayout } from "../branded-layout";
import { heading } from "../email-blocks";
import { escapeHtml } from "../html";
import { verificationCodeEmail } from "../verification-code.email";

describe("verificationCodeEmail", () => {
  const mail = verificationCodeEmail("owner@test.com", "428193", 10);

  it("puts the code, address and expiry in both the HTML and the plain-text part", () => {
    for (const body of [mail.html, mail.text]) {
      expect(body).toContain("428193");
      expect(body).toContain("owner@test.com");
      expect(body).toContain("10 minutes");
    }
    expect(mail.subject).toContain("428193");
  });

  it("carries the product logo and a support address from the shared header and footer", () => {
    expect(mail.html).toContain(`src="${BRAND.logoUrl}"`);
    expect(mail.html).toContain(`mailto:${BRAND.supportEmail}`);
  });
});

describe("renderEmailLayout", () => {
  it("wraps any body in the same header and footer", () => {
    const html = renderEmailLayout({ title: "T", preheader: "P", body: [heading("Hello")], footerReason: "Because." });
    expect(html).toContain(BRAND.logoUrl);
    expect(html).toContain("Hello");
    expect(html).toContain("Because.");
    expect(html).toContain(`&copy; ${new Date().getFullYear()}`);
  });

  it("escapes text so nothing supplied can inject markup", () => {
    const html = renderEmailLayout({
      title: "<script>",
      preheader: "<b>x</b>",
      body: [heading("<img src=x onerror=alert(1)>")],
      footerReason: 'Tom & "Jerry"',
    });
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<script>");
    expect(html).toContain("Tom &amp; &quot;Jerry&quot;");
  });

  it("escapeHtml covers the five special characters", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });
});

describe("logoTile", () => {
  const { logoTile } = jest.requireActual("../email-blocks");

  it("renders only for a plain http(s) address", () => {
    expect(logoTile("https://cdn.test/a.png", "Momo")).toContain('src="https://cdn.test/a.png"');
    expect(logoTile("javascript:alert(1)", "Momo")).toBe("");
    expect(logoTile(null, "Momo")).toBe("");
  });
});
