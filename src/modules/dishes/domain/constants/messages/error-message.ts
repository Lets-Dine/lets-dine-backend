export const DISH_ERROR_MESSAGES = {
  NOT_FOUND: { key: "DISH_NOT_FOUND", message: "Dish not found" },
  SLUG_ALREADY_EXISTS: { key: "DISH_SLUG_ALREADY_EXISTS", message: "A dish with this name already exists" },
  CATEGORY_NOT_FOUND: { key: "DISH_CATEGORY_NOT_FOUND", message: "That category does not belong to this restaurant" },
  ALREADY_ARCHIVED: { key: "DISH_ALREADY_ARCHIVED", message: "This dish is already archived" },
  NOT_ARCHIVED: { key: "DISH_NOT_ARCHIVED", message: "This dish is not archived" },
  COMBO_COMPONENT_INVALID: {
    key: "COMBO_COMPONENT_INVALID",
    message: "A combo can only bundle live dishes from this branch's menu, each listed once",
  },
  COMBO_OPTIONS_INVALID: {
    key: "COMBO_OPTIONS_INVALID",
    message: "Pick one variant for each dish that has them, and only add-ons that dish offers",
  },
  COMBO_NO_OPTIONS: {
    key: "COMBO_NO_OPTIONS",
    message: "A combo has no variants or add-ons of its own — change the dishes inside it instead",
  },
  COMBO_PART_ARCHIVED: { key: "COMBO_PART_ARCHIVED", message: "A dish inside this combo is archived — restore it or edit the combo first" },
  NOT_A_COMBO: { key: "DISH_NOT_A_COMBO", message: "This dish is not a combo" },
  IN_LIVE_COMBO: { key: "DISH_IN_LIVE_COMBO", message: "This dish is part of a live combo — archive or change the combo first" },
  UNAVAILABLE: { key: "DISH_UNAVAILABLE", message: "This dish is not available right now" },
};
