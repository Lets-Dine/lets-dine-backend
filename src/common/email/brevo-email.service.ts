import { Injectable, Logger } from "@nestjs/common";
import { EmailService, IEmail } from "./email.service";

const BREVO_URL = "https://api.brevo.com/v3/smtp/email";

/**
 * Sends through Brevo's transactional API (https://developers.brevo.com/reference/sendtransacemail).
 * Needs BREVO_API_KEY and EMAIL_FROM_ADDRESS, which must be a sender verified in Brevo; EMAIL_FROM_NAME is optional.
 */
@Injectable()
export class BrevoEmailService extends EmailService {
  private readonly logger = new Logger("Email");

  async send({ to, subject, text, html }: IEmail): Promise<void> {
    const response = await fetch(BREVO_URL, {
      method: "POST",
      headers: { "api-key": process.env.BREVO_API_KEY ?? "", "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { email: process.env.EMAIL_FROM_ADDRESS, name: process.env.EMAIL_FROM_NAME ?? "FeastoX" },
        to: [{ email: to }],
        subject,
        htmlContent: html,
        textContent: text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      // Brevo's error body names the problem (bad key, unverified sender) and never echoes the message, so it is safe to log.
      this.logger.error(`Brevo rejected the email (${response.status}): ${await response.text()}`);
      throw new Error("Could not send email");
    }
  }
}
