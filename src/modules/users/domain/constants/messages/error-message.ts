export const USER_ERROR_MESSAGES = {
  NOT_FOUND: { key: "USER_NOT_FOUND", message: "User not found" },
  EMAIL_ALREADY_EXISTS: { key: "USER_EMAIL_ALREADY_EXISTS", message: "A user with this email already exists" },
};

export const STAFF_MEMBER_ERROR_MESSAGES = {
  NOT_FOUND: { key: "STAFF_MEMBER_NOT_FOUND", message: "Staff member not found" },
  ALREADY_EXISTS: { key: "STAFF_MEMBER_ALREADY_EXISTS", message: "This person is already on the team" },
  CANNOT_EDIT_SELF: { key: "STAFF_MEMBER_CANNOT_EDIT_SELF", message: "You cannot change your own role or access" },
  INVALID_BRANCHES: { key: "STAFF_MEMBER_INVALID_BRANCHES", message: "One or more branches do not exist or are not active" },
  SHARED_ACCOUNT: {
    key: "STAFF_MEMBER_SHARED_ACCOUNT",
    message: "This person also works at another restaurant, so only they can change their name, phone or photo",
  },
  OWNER_ONLY: { key: "STAFF_MEMBER_OWNER_ONLY", message: "Only an owner can make someone an owner or change an owner" },
  BEYOND_ACTOR: { key: "STAFF_MEMBER_BEYOND_ACTOR", message: "You can only give permissions you hold yourself" },
  OWNER_NOT_CUSTOMISABLE: { key: "STAFF_MEMBER_OWNER_NOT_CUSTOMISABLE", message: "An owner always has every permission" },
  ROLE_NOT_FOUND: { key: "STAFF_MEMBER_ROLE_NOT_FOUND", message: "That role does not exist" },
  LAST_OWNER: { key: "STAFF_MEMBER_LAST_OWNER", message: "A restaurant must keep at least one active owner" },
};
