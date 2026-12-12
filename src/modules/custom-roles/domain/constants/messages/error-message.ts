export const CUSTOM_ROLE_ERROR_MESSAGES = {
  NOT_FOUND: { key: "CUSTOM_ROLE_NOT_FOUND", message: "Role not found" },
  NAME_TAKEN: { key: "CUSTOM_ROLE_NAME_TAKEN", message: "A role with this name already exists" },
  IN_USE: { key: "CUSTOM_ROLE_IN_USE", message: "Move this role's members to another role first, or ask an owner to delete it" },
  BEYOND_ACTOR: {
    key: "CUSTOM_ROLE_BEYOND_ACTOR",
    message: "You can only give permissions you hold yourself",
  },
};
