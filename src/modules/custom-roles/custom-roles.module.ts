import { Module } from "@nestjs/common";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import CreateCustomRoleUsecase from "./application/use-cases/create-custom-role.usecase";
import DeleteCustomRoleUsecase from "./application/use-cases/delete-custom-role.usecase";
import FetchCustomRolesUsecase from "./application/use-cases/fetch-custom-roles.usecase";
import UpdateCustomRoleUsecase from "./application/use-cases/update-custom-role.usecase";
import { CustomRoleRepository } from "./domain/repositories/custom-role.repository";
import CustomRoleRepositoryImpl from "./infrastructure/repositories/custom-role.repository.impl";
import { CustomRoleController } from "./interfaces/http/custom-role.controller";

@Module({
  imports: [AuditLogsModule],
  controllers: [CustomRoleController],
  providers: [
    FetchCustomRolesUsecase,
    CreateCustomRoleUsecase,
    UpdateCustomRoleUsecase,
    DeleteCustomRoleUsecase,
    CustomRoleRepositoryImpl,
    { provide: CustomRoleRepository, useExisting: CustomRoleRepositoryImpl },
  ],
  exports: [{ provide: CustomRoleRepository, useExisting: CustomRoleRepositoryImpl }],
})
export class CustomRolesModule {}
