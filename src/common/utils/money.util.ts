/** Minor units (paisa) as a readable amount for audit text: 150000 → "1,500", 150050 → "1,500.50". The currency goes beside it at the call site. */
export const formatMinor = (minor: number): string => {
  const abs = Math.abs(Math.round(minor));
  const cents = abs % 100;
  const body = Math.floor(abs / 100).toLocaleString("en-US");
  return `${minor < 0 ? "-" : ""}${cents === 0 ? body : `${body}.${String(cents).padStart(2, "0")}`}`;
};
