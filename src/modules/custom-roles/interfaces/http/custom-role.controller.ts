import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { AbilityGuard, AuthGuard, AuthUser, CheckPolicies, checkPermissionRules } from "../../../../common/auth";
import { type AuthEntity, IHttpResponse } from "../../../../common/interfaces";
import { ParseUuidPipe } from "../../../../common/pipes";
import { buildHttpResponse } from "../../../../common/utils";
import { CreateCustomRoleDto, UpdateCustomRoleDto } from "../../application/dto/custom-role.dto";
import CreateCustomRoleUsecase from "../../application/use-cases/create-custom-role.usecase";
import DeleteCustomRoleUsecase from "../../application/use-cases/delete-custom-role.usecase";
import FetchCustomRolesUsecase from "../../application/use-cases/fetch-custom-roles.usecase";
import UpdateCustomRoleUsecase from "../../application/use-cases/update-custom-role.usecase";
import { CUSTOM_ROLE_SUCCESS_MESSAGES } from "../../domain/constants";
import { ICustomRole } from "../../domain/interfaces/custom-role.interface";

@Controller("restaurant/roles")
@UseGuards(AuthGuard, AbilityGuard)
export class CustomRoleController {
  constructor(
    private readonly fetchCustomRolesUsecase: FetchCustomRolesUsecase,
    private readonly createCustomRoleUsecase: CreateCustomRoleUsecase,
    private readonly updateCustomRoleUsecase: UpdateCustomRoleUsecase,
    private readonly deleteCustomRoleUsecase: DeleteCustomRoleUsecase
  ) {}

  @Get()
  @CheckPolicies(checkPermissionRules([["settings:view"]]))
  async fetchAll(@AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<ICustomRole[]>> {
    return buildHttpResponse(await this.fetchCustomRolesUsecase.execute(authEntity), CUSTOM_ROLE_SUCCESS_MESSAGES.FETCHED);
  }

  @Post()
  @CheckPolicies(checkPermissionRules([["settings:edit"]]))
  async create(@Body() dto: CreateCustomRoleDto, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<ICustomRole>> {
    return buildHttpResponse(await this.createCustomRoleUsecase.execute(dto, authEntity), CUSTOM_ROLE_SUCCESS_MESSAGES.CREATED);
  }

  @Patch("/:id")
  @CheckPolicies(checkPermissionRules([["settings:edit"]]))
  async update(
    @Param("id", ParseUuidPipe) id: string,
    @Body() dto: UpdateCustomRoleDto,
    @AuthUser() authEntity: AuthEntity
  ): Promise<IHttpResponse<ICustomRole>> {
    return buildHttpResponse(await this.updateCustomRoleUsecase.execute(id, dto, authEntity), CUSTOM_ROLE_SUCCESS_MESSAGES.UPDATED);
  }

  @Delete("/:id")
  @CheckPolicies(checkPermissionRules([["settings:edit"]]))
  async remove(@Param("id", ParseUuidPipe) id: string, @AuthUser() authEntity: AuthEntity): Promise<IHttpResponse<null>> {
    await this.deleteCustomRoleUsecase.execute(id, authEntity);
    return buildHttpResponse(null, CUSTOM_ROLE_SUCCESS_MESSAGES.DELETED);
  }
}
