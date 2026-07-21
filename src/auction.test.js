import test from "node:test";
import assert from "node:assert/strict";

import {
  cdf,
  equilibriumBid,
  expectedUniformRevenue,
  settleAuction,
} from "./auction.js";

test("distribution CDFs are bounded and correctly shaped", () => {
  assert.equal(cdf(-10), 0);
  assert.equal(cdf(100), 1);
  assert.equal(cdf(50, "uniform"), 0.5);
  assert.equal(cdf(50, "high"), 0.25);
  assert.equal(cdf(50, "low"), 0.75);
});

test("uniform first-price bid uses the standard no-reserve strategy", () => {
  const bid = equilibriumBid({
    value: 80,
    bidders: 4,
    format: "first",
    reserve: 0,
  });

  assert.equal(bid, 60);
});

test("first-price reserve strategy meets the reserve at the boundary", () => {
  const bid = equilibriumBid({
    value: 25,
    bidders: 4,
    format: "first",
    reserve: 25,
  });

  assert.equal(bid, 25);
});

test("second-price winner pays the greater of reserve and runner-up", () => {
  const competitive = settleAuction({
    values: [90, 70, 40],
    format: "second",
    reserve: 20,
  });
  const reserveBinding = settleAuction({
    values: [90, 10, 5],
    format: "second",
    reserve: 30,
  });

  assert.equal(competitive.winnerIndex, 0);
  assert.equal(competitive.price, 70);
  assert.equal(reserveBinding.price, 30);
});

test("auction does not sell below reserve", () => {
  const outcome = settleAuction({
    values: [40, 35, 10],
    format: "english",
    reserve: 50,
  });

  assert.equal(outcome.sold, false);
  assert.equal(outcome.price, 0);
});

test("uniform expected revenue equals expected second-highest without reserve", () => {
  const revenue = expectedUniformRevenue({
    bidders: 4,
    reserve: 0,
  });

  assert.ok(Math.abs(revenue - 60) < 1e-9);
});
