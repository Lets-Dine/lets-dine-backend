import { Global, Logger, Module } from "@nestjs/common";
import { BrevoEmailService } from "./brevo-email.service";
import { EmailService, MockEmailService } from "./email.service";
import { ResendEmailService } from "./resend-email.service";

/**
 * Picks the provider from what is configured, all of them needing EMAIL_FROM_ADDRESS: Resend if RESEND_API_KEY is set, else Brevo
 * if BREVO_API_KEY is set, else the mock, so local dev needs no account.
 */
@Global()
@Module({
  providers: [
    {
      provide: EmailService,
      useFactory: (): EmailService => {
        if (process.env.EMAIL_FROM_ADDRESS) {
          if (process.env.RESEND_API_KEY) return new ResendEmailService();
          if (process.env.BREVO_API_KEY) return new BrevoEmailService();
        }
        if (process.env.NODE_ENV === "production")
          new Logger("Email").error(
            "No email provider configured (RESEND_API_KEY or BREVO_API_KEY, plus EMAIL_FROM_ADDRESS): no email will be delivered"
          );
        return new MockEmailService();
      },
    },
  ],
  exports: [EmailService],
})
export class EmailModule {}
