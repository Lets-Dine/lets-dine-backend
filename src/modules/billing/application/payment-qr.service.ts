import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../common/prisma";

const KEY = "billing.payment_qr_url";

/** The eSewa QR restaurants scan to pay FeastoX by hand. One platform-wide image, set by the operator. */
@Injectable()
export class PaymentQrService {
  constructor(private readonly prisma: PrismaService) {}

  async get(): Promise<{ url: string | null }> {
    const row = await this.prisma.platformSetting.findUnique({ where: { key: KEY } });
    return { url: row?.value ?? null };
  }

  /** `null` removes it. */
  async set(url: string | null): Promise<{ url: string | null }> {
    if (url === null) await this.prisma.platformSetting.deleteMany({ where: { key: KEY } });
    else await this.prisma.platformSetting.upsert({ where: { key: KEY }, create: { key: KEY, value: url }, update: { value: url } });
    return { url };
  }
}
