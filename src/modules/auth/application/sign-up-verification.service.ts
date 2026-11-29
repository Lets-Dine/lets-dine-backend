import { Injectable } from "@nestjs/common";
import { randomInt } from "node:crypto";
import { AUTH_ERROR_MESSAGES } from "../../../common/constants";
import { EmailService, verificationCodeEmail } from "../../../common/email";
import { BadRequestException, ConflictException } from "../../../common/exceptions";
import { PrismaService } from "../../../common/prisma";
import { RESTAURANT_ERROR_MESSAGES } from "../../restaurants/domain/constants";
import { UserRepository } from "../../users/domain/repositories/user.repository";
import { hashPin, verifyPin } from "../../users/domain/utils/pin.util";

const CODE_TTL_MS = 10 * 60_000;
const RESEND_AFTER_MS = 60_000;
const MAX_ATTEMPTS = 5;

const normalise = (email: string) => email.trim().toLowerCase();

/** Proves a sign-up email is the person's own: mail a 6 digit code, then check it before the restaurant is created. */
@Injectable()
export class SignUpVerificationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
    private readonly userRepository: UserRepository
  ) {}

  async sendCode(rawEmail: string): Promise<void> {
    const email = normalise(rawEmail);
    if (await this.userRepository.findByEmail(email)) throw new ConflictException(RESTAURANT_ERROR_MESSAGES.OWNER_EMAIL_ALREADY_EXISTS);

    const now = new Date();
    const previous = await this.prisma.emailVerification.findUnique({ where: { email } });
    if (previous && now.getTime() - previous.lastSentAt.getTime() < RESEND_AFTER_MS)
      throw new BadRequestException(AUTH_ERROR_MESSAGES.EMAIL_CODE_TOO_SOON);

    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const data = { codeHash: await hashPin(code), expiresAt: new Date(now.getTime() + CODE_TTL_MS), attempts: 0, lastSentAt: now };
    await this.prisma.emailVerification.upsert({ where: { email }, create: { email, ...data }, update: data });

    try {
      await this.emailService.send({ to: email, ...verificationCodeEmail(email, code, CODE_TTL_MS / 60_000) });
    } catch (error) {
      // A code nobody received must not hold the resend cooldown.
      await this.prisma.emailVerification.deleteMany({ where: { email } });
      throw error;
    }
  }

  /** Throws unless `code` is the live code for this email. Does not spend it: call `consume` once the restaurant exists. */
  async verify(rawEmail: string, code: string): Promise<void> {
    const email = normalise(rawEmail);
    const row = await this.prisma.emailVerification.findUnique({ where: { email } });
    if (!row || row.expiresAt < new Date() || row.attempts >= MAX_ATTEMPTS)
      throw new BadRequestException(AUTH_ERROR_MESSAGES.EMAIL_CODE_INVALID);

    if (!(await verifyPin(code, row.codeHash))) {
      await this.prisma.emailVerification.update({ where: { email }, data: { attempts: { increment: 1 } } });
      throw new BadRequestException(AUTH_ERROR_MESSAGES.EMAIL_CODE_INVALID);
    }
  }

  async consume(rawEmail: string): Promise<void> {
    await this.prisma.emailVerification.deleteMany({ where: { email: normalise(rawEmail) } });
  }
}
