import type { Quote } from "./rental";
import { validSearch } from "./rental";
export function parseRate(
  data: {
    price_unit: string;
    phone_number_prices: { number_type: string; current_price: string }[];
  },
  kind: Quote["kind"],
) {
  const row = data.phone_number_prices.find(
    (x) =>
      x.number_type.toLowerCase().replace(/[^a-z]/g, "") === kind.toLowerCase(),
  );
  const n = Number(row?.current_price) * 100;
  if (
    data.price_unit !== "USD" ||
    !Number.isFinite(n) ||
    n < 1 ||
    n > 10000 ||
    Math.abs(Math.round(n) - n) > 0.0001
  )
    throw Error("Rate unavailable");
  return Math.round(n);
}
export function carrier(env: NodeJS.ProcessEnv, transport = fetch) {
  const account = env.LOOP_CENTER_TWILIO_ACCOUNT_SID,
    key = env.LOOP_CENTER_TWILIO_KEY_SID,
    secret = env.LOOP_CENTER_TWILIO_KEY_SECRET;
  if (!account || !/^AC[\da-f]{32}$/i.test(account) || !key || !secret)
    throw Error();
  const root = "https://api.twilio.com/2010-04-01/Accounts/" + account + "/";
  async function request(url: string, body?: URLSearchParams) {
    const res = await transport(url, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization:
          "Basic " + Buffer.from(key + ":" + secret).toString("base64"),
      },
      body,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) throw Error("Carrier unavailable");
    return res.json();
  }
  async function rate(kind: Quote["kind"]) {
    return parseRate(
      await request("https://pricing.twilio.com/v1/PhoneNumbers/Countries/US"),
      kind,
    );
  }
  return {
    async search(kind: Quote["kind"], area: string): Promise<Quote[]> {
      if (!validSearch(kind, area)) throw Error();
      const qs = new URLSearchParams({ VoiceEnabled: "true", PageSize: "10" });
      if (area) qs.set("AreaCode", area);
      const [data, cents] = await Promise.all([
        request(root + "AvailablePhoneNumbers/US/" + kind + ".json?" + qs),
        rate(kind),
      ]);
      return data.available_phone_numbers
        .filter((x: { phone_number: string }) =>
          /^\+1[2-9]\d{9}$/.test(x.phone_number),
        )
        .map((x: { phone_number: string }) => ({
          did: x.phone_number,
          kind,
          cents,
        }));
    },
    rate,
    async order(q: Quote, orderId: string) {
      const app = env.LOOP_CENTER_PURCHASE_VOICE_APP_SID;
      if (
        !app ||
        !/^AP[\da-f]{32}$/i.test(app) ||
        env.LOOP_CENTER_APPROVED_DID !== q.did ||
        env.LOOP_CENTER_NUMBER_ORDERS !== "enabled"
      )
        throw Error();
      const x = await request(
        root + "IncomingPhoneNumbers.json",
        new URLSearchParams({
          PhoneNumber: q.did,
          VoiceApplicationSid: app,
          FriendlyName: "Loop " + orderId,
        }),
      );
      if (
        x.account_sid !== account ||
        x.phone_number !== q.did ||
        x.voice_application_sid !== app ||
        !x.capabilities?.voice ||
        !/^PN[\da-f]{32}$/i.test(x.sid)
      )
        throw Error();
      return x.sid as string;
    },
  };
}
