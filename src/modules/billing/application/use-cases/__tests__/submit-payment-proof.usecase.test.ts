import { EmailService } from "../../../../../common/email";
import { BadRequestException } from "../../../../../common/exceptions";
import { PrismaService } from "../../../../../common/prisma";
import { buildAuthEntity } from "../../../../../common/testing";
import { InvoiceRepository } from "../../../domain/repositories/invoice.repository";
import { SubscriptionRepository } from "../../../domain/repositories/subscription.repository";
import { buildInvoice, buildSubscription } from "../../__tests__/billing.fixtures";
import { SubmitPaymentProofUsecase } from "../submit-payment-proof.usecase";

const auth = buildAuthEntity({ restaurantId: "restaurant-1" });
const URL = "https://res.cloudinary.com/x/proof.jpg";

describe("SubmitPaymentProofUsecase", () => {
  const invoices = { findById: jest.fn(), attachPaymentProofIfOpen: jest.fn() };
  const subscriptions = { findDetailById: jest.fn() };
  const prisma = { restaurant: { findUnique: jest.fn() } };
  const email = { send: jest.fn() };
  const usecase = new SubmitPaymentProofUsecase(
    invoices as unknown as InvoiceRepository,
    subscriptions as unknown as SubscriptionRepository,
    prisma as unknown as PrismaService,
    email as unknown as EmailService
  );

  beforeEach(() => {
    jest.resetAllMocks();
    invoices.findById.mockResolvedValue(buildInvoice());
    invoices.attachPaymentProofIfOpen.mockResolvedValue(true);
    subscriptions.findDetailById.mockResolvedValue(buildSubscription());
    prisma.restaurant.findUnique.mockResolvedValue({ name: "Lakeside", slug: "lakeside" });
    process.env.SALES_EMAIL = "a@x.com, b@x.com";
  });
  afterAll(() => delete process.env.SALES_EMAIL);

  it("emails every sales address with the screenshot link", async () => {
    await usecase.execute("invoice-1", URL, auth);
    expect(email.send).toHaveBeenCalledTimes(2);
    expect(email.send.mock.calls.map(c => c[0].to)).toEqual(["a@x.com", "b@x.com"]);
    expect(email.send.mock.calls[0][0].text).toContain(URL);
  });

  it("still succeeds when the mail fails or no address is set", async () => {
    email.send.mockRejectedValue(new Error("down"));
    await expect(usecase.execute("invoice-1", URL, auth)).resolves.toMatchObject({ paymentProofUrl: URL });
    delete process.env.SALES_EMAIL;
    await expect(usecase.execute("invoice-1", URL, auth)).resolves.toBeDefined();
  });

  it("sends nothing when the invoice is no longer open", async () => {
    invoices.attachPaymentProofIfOpen.mockResolvedValue(false);
    await expect(usecase.execute("invoice-1", URL, auth)).rejects.toThrow(BadRequestException);
    expect(email.send).not.toHaveBeenCalled();
  });
});
