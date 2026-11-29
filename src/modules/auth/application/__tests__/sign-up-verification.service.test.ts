import { BadRequestException, ConflictException } from "../../../../common/exceptions";
import { hashPin } from "../../../users/domain/utils/pin.util";
import { SignUpVerificationService } from "../sign-up-verification.service";

describe("SignUpVerificationService", () => {
  const rows = new Map<string, { codeHash: string; expiresAt: Date; attempts: number; lastSentAt: Date }>();
  const prisma = {
    emailVerification: {
      findUnique: jest.fn(async ({ where }) => (rows.has(where.email) ? { email: where.email, ...rows.get(where.email) } : null)),
      upsert: jest.fn(async ({ where, create }) => void rows.set(where.email, create)),
      update: jest.fn(async ({ where }) => {
        rows.get(where.email)!.attempts++;
      }),
      deleteMany: jest.fn(async ({ where }) => void rows.delete(where.email)),
    },
  };
  const emailService = { send: jest.fn() };
  const userRepository = { findByEmail: jest.fn() };
  const service = new SignUpVerificationService(prisma as any, emailService as any, userRepository as any);
  const sentCode = () => /code is (\d{6})/.exec(emailService.send.mock.calls.at(-1)[0].text)![1];

  beforeEach(() => {
    rows.clear();
    jest.clearAllMocks();
    userRepository.findByEmail.mockResolvedValue(null);
  });

  it("mails a code that verifies, and burns it on consume", async () => {
    await service.sendCode(" Owner@Test.com ");
    expect(emailService.send).toHaveBeenCalledWith(expect.objectContaining({ to: "owner@test.com" }));
    const code = sentCode();
    await expect(service.verify("owner@test.com", code)).resolves.toBeUndefined();
    await service.consume("owner@test.com");
    await expect(service.verify("owner@test.com", code)).rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects a wrong code, and locks the code after 5 wrong guesses", async () => {
    await service.sendCode("owner@test.com");
    const code = sentCode();
    const wrong = code === "000000" ? "000001" : "000000";
    for (let i = 0; i < 5; i++) await expect(service.verify("owner@test.com", wrong)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.verify("owner@test.com", code)).rejects.toBeInstanceOf(BadRequestException);
  });

  it("rejects an expired code", async () => {
    rows.set("owner@test.com", {
      codeHash: await hashPin("123456"),
      expiresAt: new Date(Date.now() - 1),
      attempts: 0,
      lastSentAt: new Date(0),
    });
    await expect(service.verify("owner@test.com", "123456")).rejects.toBeInstanceOf(BadRequestException);
  });

  it("refuses a resend within a minute and an email that already has an account", async () => {
    await service.sendCode("owner@test.com");
    await expect(service.sendCode("owner@test.com")).rejects.toBeInstanceOf(BadRequestException);
    userRepository.findByEmail.mockResolvedValue({ id: "u" });
    await expect(service.sendCode("taken@test.com")).rejects.toBeInstanceOf(ConflictException);
  });

  it("frees the cooldown when the mail cannot be sent", async () => {
    emailService.send.mockRejectedValueOnce(new Error("down"));
    await expect(service.sendCode("owner@test.com")).rejects.toThrow("down");
    await expect(service.sendCode("owner@test.com")).resolves.toBeUndefined();
  });
});
