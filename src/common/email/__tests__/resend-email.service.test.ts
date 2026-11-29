import { ResendEmailService } from "../resend-email.service";

describe("ResendEmailService", () => {
  const mail = { to: "owner@test.com", subject: "Hi", text: "plain", html: "<p>html</p>" };
  const fetchMock = jest.spyOn(global, "fetch");

  beforeEach(() => {
    process.env.RESEND_API_KEY = "re_test";
    process.env.EMAIL_FROM_ADDRESS = "no-reply@feastox.test";
    delete process.env.EMAIL_FROM_NAME;
    fetchMock.mockReset();
  });

  it("posts the message to Resend with the key and both bodies", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    await new ResendEmailService().send(mail);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect((init?.headers as Record<string, string>).authorization).toBe("Bearer re_test");
    expect(JSON.parse(init?.body as string)).toEqual({
      from: "FeastoX <no-reply@feastox.test>",
      to: ["owner@test.com"],
      subject: "Hi",
      html: "<p>html</p>",
      text: "plain",
    });
  });

  it("throws when Resend rejects the send", async () => {
    fetchMock.mockResolvedValue(new Response('{"message":"domain not verified"}', { status: 403 }));
    await expect(new ResendEmailService().send(mail)).rejects.toThrow("Could not send email");
  });
});
