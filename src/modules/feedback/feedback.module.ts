import { Module } from "@nestjs/common";
import { ThrottlerModule } from "@nestjs/throttler";
import { UploadsModule } from "../uploads/uploads.module";
import { SendContactUsecase } from "./application/use-cases/send-contact.usecase";
import { SendFeedbackUsecase } from "./application/use-cases/send-feedback.usecase";
import { UpdateFeedbackStatusUsecase } from "./application/use-cases/update-feedback-status.usecase";
import { FeedbackRepository } from "./domain/repositories/feedback.repository";
import FeedbackRepositoryImpl from "./infrastructure/repositories/feedback.repository.impl";
import { FeedbackController, PlatformFeedbackController, PublicContactController } from "./interfaces/http/feedback.controller";

@Module({
  imports: [UploadsModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }])],
  controllers: [FeedbackController, PublicContactController, PlatformFeedbackController],
  providers: [
    SendFeedbackUsecase,
    SendContactUsecase,
    UpdateFeedbackStatusUsecase,
    FeedbackRepositoryImpl,
    { provide: FeedbackRepository, useExisting: FeedbackRepositoryImpl },
  ],
})
export class FeedbackModule {}
