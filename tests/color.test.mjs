import assert from "node:assert/strict";
import test from "node:test";
import { hexToOklch } from "../.test-dist/color.js";

const deg = (rad) => (rad * 180) / Math.PI;
const near = (actual, expected, tol) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${actual} not within ${tol} of ${expected}`);

test("converts to OKLCH like the reference", () => {
  const [wl, wc] = hexToOklch("#ffffff");
  near(wl, 1, 0.001);
  assert.ok(wc < 0.001);

  const [rl, rc, rh] = hexToOklch("#ff0000");
  near(rl, 0.628, 0.002);
  near(rc, 0.2577, 0.002);
  near(deg(rh), 29.23, 0.2);

  const [bl, , bh] = hexToOklch("#0000ff");
  near(bl, 0.452, 0.002);
  near(deg(bh), 264.05, 0.2);
});
