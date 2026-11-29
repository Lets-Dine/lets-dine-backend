import { IEmail } from "../email.service";
import { renderEmailLayout } from "./branded-layout";
import { codeBlock, heading, note, paragraph } from "./email-blocks";

/** The sign-up code email. The plain-text part is the fallback for clients that do not render HTML. */
export function verificationCodeEmail(to: string, code: string, expiresInMinutes: number): Omit<IEmail, "to"> {
  const expiry = `${expiresInMinutes} minutes`;
  const ignore = "Did not ask for this? You can ignore this email and nothing will be created.";
  return {
    subject: `${code} is your FeastoX verification code`,
    text: [
      `Your FeastoX verification code is ${code}.`,
      "",
      `Enter it to confirm ${to} and finish creating your restaurant account. It expires in ${expiry}.`,
      "",
      ignore,
      "",
      "FeastoX - support@feastox.com",
    ].join("\n"),
    html: renderEmailLayout({
      title: "Confirm your email - FeastoX",
      preheader: `Your code is ${code}. It expires in ${expiry}.`,
      footerReason: "You are receiving this because this address was used to start a FeastoX account.",
      body: [
        heading("Confirm your email"),
        paragraph(`Enter this code to confirm ${to} and finish creating your restaurant account. It expires in ${expiry}.`),
        codeBlock(code),
        note(ignore),
      ],
    }),
  };
}
