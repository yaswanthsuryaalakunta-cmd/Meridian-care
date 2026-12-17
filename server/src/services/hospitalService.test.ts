import assert from "node:assert/strict";
import test from "node:test";
import { slotReservationKeys } from "./hospitalService.js";

test("appointment reservation keys include every five-minute interval", () => {
  const keys = slotReservationKeys(
    new Date("2026-12-17T03:30:00.000Z"),
    new Date("2026-12-17T04:00:00.000Z")
  );
  assert.equal(keys.length, 6);
  assert.equal(keys[0], "2026-12-17T03:30:00.000Z");
  assert.equal(keys.at(-1), "2026-12-17T03:55:00.000Z");
});

test("overlapping appointments share a reservation key while adjacent slots do not", () => {
  const start = new Date("2026-12-17T03:30:00.000Z");
  const first = new Set(
    slotReservationKeys(start, new Date("2026-12-17T04:00:00.000Z"))
  );
  const overlap = slotReservationKeys(
    new Date("2026-12-17T03:55:00.000Z"),
    new Date("2026-12-17T04:25:00.000Z")
  );
  const adjacent = slotReservationKeys(
    new Date("2026-12-17T04:00:00.000Z"),
    new Date("2026-12-17T04:30:00.000Z")
  );

  assert.ok(overlap.some((key) => first.has(key)));
  assert.equal(adjacent.some((key) => first.has(key)), false);
});

test("rejects appointment times that cannot be represented by the reservation index", () => {
  assert.throws(
    () =>
      slotReservationKeys(
        new Date("2026-12-17T03:31:00.000Z"),
        new Date("2026-12-17T04:00:00.000Z")
      ),
    /five-minute intervals/
  );
});
