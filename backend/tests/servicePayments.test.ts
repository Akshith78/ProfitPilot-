import test from "node:test";
import assert from "node:assert/strict";
import { buildServiceCheckoutParams } from "../src/servicePayments";

test("one-time service prices are fixed on the server in INR", () => {
  const starter = buildServiceCheckoutParams("starter", "https://portfolio.example");
  const pro = buildServiceCheckoutParams("pro", "https://portfolio.example");

  assert.equal(starter?.mode, "payment");
  assert.equal(starter?.line_items?.[0].price_data?.currency, "inr");
  assert.equal(starter?.line_items?.[0].price_data?.unit_amount, 199900);
  assert.match(starter?.success_url ?? "", /\/services\?checkout=success/);
  assert.match(starter?.cancel_url ?? "", /\/services\?checkout=cancelled#offers/);
  assert.equal(pro?.mode, "payment");
  assert.equal(pro?.line_items?.[0].price_data?.unit_amount, 499900);
});

test("the AI add-on uses a fixed monthly recurring INR price", () => {
  const params = buildServiceCheckoutParams("ai-addon", "https://portfolio.example");

  assert.equal(params?.mode, "subscription");
  assert.equal(params?.line_items?.[0].price_data?.unit_amount, 99900);
  assert.equal(params?.line_items?.[0].price_data?.recurring?.interval, "month");
  assert.deepEqual(params?.subscription_data?.metadata, { service_id: "ai-addon" });
});

test("unknown services cannot create a checkout session", () => {
  assert.equal(buildServiceCheckoutParams("custom-amount", "https://portfolio.example"), undefined);
});
