import { buildAuthEntity } from "../../../../../common/testing";
import { RestaurantMemberRepository } from "../../../../users/domain/repositories/restaurant-member.repository";
import { UserRepository } from "../../../../users/domain/repositories/user.repository";
import { UpdateOwnProfileUsecase } from "../update-own-profile.usecase";

const authUser = buildAuthEntity();

function build() {
  const users = {
    findByPhone: jest.fn(),
    findById: jest.fn().mockResolvedValue({ isActive: true }),
    update: jest.fn().mockResolvedValue({ name: "Sita", phone: null, avatarUrl: null }),
  };
  const members = { update: jest.fn().mockResolvedValue({ dayCloseEmail: false }) };
  const usecase = new UpdateOwnProfileUsecase(users as unknown as UserRepository, members as unknown as RestaurantMemberRepository);
  return { users, members, usecase };
}

describe("UpdateOwnProfileUsecase", () => {
  it("stores the day-close email preference on the caller's own membership", async () => {
    const { members, usecase } = build();

    const result = await usecase.execute({ dayCloseEmail: false }, authUser);

    expect(members.update).toHaveBeenCalledWith(authUser.memberId, { dayCloseEmail: false });
    expect(result.dayCloseEmail).toBe(false);
  });

  it("leaves the membership alone when only the name changes", async () => {
    const { members, usecase } = build();

    const result = await usecase.execute({ name: "Sita" }, authUser);

    expect(members.update).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty("dayCloseEmail");
  });
});
