import { Injectable } from "@nestjs/common";
import { RegisterRestaurantUsecase } from "../../../restaurants/application/use-cases/register-restaurant.usecase";
import { SignUpRestaurantInput } from "../../../restaurants/interfaces/http/validations/register-restaurant.validation";
import { IAuthSession } from "../../domain/interfaces/auth-session.interface";
import { SignUpVerificationService } from "../sign-up-verification.service";
import { SignInStaffUsecase } from "./sign-in-staff.usecase";

/** Self sign-up: checks the emailed code, creates the restaurant, its owner and the trial, then signs the owner straight in with the PIN they chose. */
@Injectable()
export class SignUpUsecase {
  constructor(
    private readonly registerRestaurantUsecase: RegisterRestaurantUsecase,
    private readonly signInStaffUsecase: SignInStaffUsecase,
    private readonly verification: SignUpVerificationService
  ) {}

  async execute({ emailCode, ...dto }: SignUpRestaurantInput): Promise<IAuthSession> {
    await this.verification.verify(dto.owner.email, emailCode);
    const { restaurant } = await this.registerRestaurantUsecase.execute(dto);
    await this.verification.consume(dto.owner.email);
    return this.signInStaffUsecase.execute({ email: dto.owner.email, pin: dto.owner.pin, restaurantId: restaurant.id });
  }
}
