import { Injectable } from "@nestjs/common";
import { AuthEntity } from "../../../../common/interfaces";
import { ICustomRole } from "../../domain/interfaces/custom-role.interface";
import { CustomRoleRepository } from "../../domain/repositories/custom-role.repository";

@Injectable()
class FetchCustomRolesUsecase {
  constructor(private readonly customRoleRepository: CustomRoleRepository) {}

  execute(authEntity: AuthEntity): Promise<ICustomRole[]> {
    return this.customRoleRepository.findByRestaurant(authEntity.restaurantId);
  }
}

export default FetchCustomRolesUsecase;
