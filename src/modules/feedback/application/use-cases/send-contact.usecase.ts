import { FeedbackType } from "@prisma/client";
import { Injectable } from "@nestjs/common";
import { IFeedback } from "../../domain/interfaces/feedback.interface";
import { FeedbackRepository } from "../../domain/repositories/feedback.repository";
import { CreateContactInput } from "../../interfaces/http/validations/feedback.validation";

/** A website visitor writing to the product team; it lands in the same inbox as restaurant feedback, with no restaurant. */
@Injectable()
export class SendContactUsecase {
  constructor(private readonly feedbackRepository: FeedbackRepository) {}

  async execute(dto: CreateContactInput): Promise<IFeedback> {
    return this.feedbackRepository.create({
      restaurantId: null,
      branchId: null,
      senderId: null,
      senderName: dto.name,
      senderEmail: dto.email,
      senderRole: null,
      type: FeedbackType.QUESTION,
      message: dto.message,
      screenshotUrl: null,
      pagePath: "/contact",
    });
  }
}
