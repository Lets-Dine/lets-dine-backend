import { Injectable, Logger } from "@nestjs/common";

export interface IEmail {
  to: string;
  subject: string;
  /** Plain-text part. Always set, so clients that do not render HTML still show the message. */
  text: string;
  html: string;
}

/** The one door out for transactional email. Swap the provider by changing what `EmailModule` provides for this token. */
export abstract class EmailService {
  abstract send(email: IEmail): Promise<void>;
}

/**
 * Stand-in used when no provider is configured: sends nothing, and outside production logs the message so the
 * code can be read from the console. The recipient is masked; production logs only that a mail would have gone out.
 */
@Injectable()
export class MockEmailService extends EmailService {
  private readonly logger = new Logger("Email");

  async send({ to, subject, text }: IEmail): Promise<void> {
    const masked = to.replace(/^(.).*(@.*)$/, "$1***$2");
    this.logger.warn(`[mock] "${subject}" to ${masked}${process.env.NODE_ENV === "production" ? "" : `\n${text}`}`);
  }
}
