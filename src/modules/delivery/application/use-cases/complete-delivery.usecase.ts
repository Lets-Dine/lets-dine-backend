import { Injectable } from "@nestjs/common";
import { ConflictException } from "../../../../common/exceptions";
import { DELIVERY_ERROR_MESSAGES } from "../../domain/constants";
import { AuthEntity } from "../../../../common/interfaces";
import { IDeliveryAssignment } from "../../domain/interfaces/delivery.interface";
import { DeliveryRepository } from "../../domain/repositories/delivery.repository";
import { CompleteDeliveryInput } from "../../interfaces/http/validations/complete-delivery.validation";

/**
 * Closes the open run for an order with what actually came back. An order sent out with no courier
 * recorded has no run, and that is fine — there is simply nothing to close, so the answer is null.
 */
@Injectable()
export class CompleteDeliveryUsecase {
  constructor(private readonly deliveryRepository: DeliveryRepository) {}

  async execute(orderId: string, dto: CompleteDeliveryInput, authEntity: AuthEntity): Promise<IDeliveryAssignment | null> {
    const open = await this.deliveryRepository.findOpenAssignment(
      { restaurantId: authEntity.restaurantId, branchId: authEntity.branchId },
      orderId
    );
    if (!open) return null;
    // Cash the courier took plus what was paid the restaurant directly can never be more than was due at the door.
    const direct = (dto.tenders ?? []).reduce((sum, part) => sum + part.amount, 0);
    if (open.cashToCollect > 0 && Math.min(dto.cashCollected, open.cashToCollect) + direct > open.cashToCollect)
      throw new ConflictException(DELIVERY_ERROR_MESSAGES.PAID_MORE_THAN_DUE);
    return this.deliveryRepository.completeAssignment(
      open.id,
      dto.cashCollected,
      authEntity.sub,
      dto.paymentMethodConfigId,
      dto.paymentAccountId,
      dto.tenders
    );
  }
}
