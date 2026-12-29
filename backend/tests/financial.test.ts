import test from "node:test";
import assert from "node:assert/strict";

function calculateNetSales(revenue: number, refunds: number, discounts: number) {
  return Math.max(0, revenue - refunds - discounts);
}

function calculateMargins(netSales: number, grossProfit: number, netProfit: number) {
  return {
    grossMargin: netSales === 0 ? 0 : (grossProfit / netSales) * 100,
    netMargin: netSales === 0 ? 0 : (netProfit / netSales) * 100,
  };
}

test("net sales subtract refunds and discounts", () => {
  assert.equal(calculateNetSales(10000, 500, 250), 9250);
});

test("financial margins protect against a zero denominator", () => {
  assert.deepEqual(calculateMargins(0, 100, 50), { grossMargin: 0, netMargin: 0 });
});
