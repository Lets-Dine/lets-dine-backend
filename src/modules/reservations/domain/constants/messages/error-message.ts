export const RESERVATION_ERROR_MESSAGES = {
  NOT_FOUND: { key: "RESERVATION_NOT_FOUND", message: "Reservation not found" },
  DISABLED: { key: "RESERVATIONS_DISABLED", message: "This restaurant is not taking table reservations" },
  TOO_SOON: { key: "RESERVATION_TOO_SOON", message: "Reservations need at least 30 minutes' notice" },
  TOO_FAR: { key: "RESERVATION_TOO_FAR", message: "Reservations can be made up to 60 days ahead" },
  OUTSIDE_HOURS: { key: "RESERVATION_OUTSIDE_HOURS", message: "The restaurant is closed at that time" },
  INVALID_TRANSITION: { key: "RESERVATION_INVALID_TRANSITION", message: "This reservation cannot move to that status" },
  ALREADY_PAST: { key: "RESERVATION_ALREADY_PAST", message: "This reservation time has already passed" },
};
