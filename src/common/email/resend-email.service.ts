import { Injectable, Logger } from "@nestjs/common";
import { EmailService, IEmail } from "./email.service";

const RESEND_URL = "https://api.resend.com/emails";

/**
 * Sends through Resend (https://resend.com/docs/api-reference/emails/send-email).
 * Needs RESEND_API_KEY and EMAIL_FROM_ADDRESS, which must be on a domain verified in Resend; EMAIL_FROM_NAME is optional.
 */
@Injectable()
export class ResendEmailService extends EmailService {
  private readonly logger = new Logger("Email");

  async send({ to, subject, text, html }: IEmail): Promise<void> {
    const response = await fetch(RESEND_URL, {
      method: "POST",
      headers: { authorization: `Bearer ${process.env.RESEND_API_KEY ?? ""}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: `${process.env.EMAIL_FROM_NAME ?? "FeastoX"} <${process.env.EMAIL_FROM_ADDRESS}>`,
        to: [to],
        subject,
        html,
        text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      // Resend's error body names the problem (bad key, unverified domain) and never echoes the message, so it is safe to log.
      this.logger.error(`Resend rejected the email (${response.status}): ${await response.text()}`);
      throw new Error("Could not send email");
    }
  }
}
