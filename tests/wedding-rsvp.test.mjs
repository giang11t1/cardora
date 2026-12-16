import test from "node:test";
import assert from "node:assert/strict";
import { rsvpSchema, rsvpEventTotals, validateRsvpForWedding } from "../src/lib/wedding-rsvp.ts";
import { validateGuestResponse } from "../src/lib/guest-rsvp.ts";

const response = {
  guestName: "Mai Anh", attending: true,
  events: [{ eventId: "vu-quy", attendeeCount: 1 }, { eventId: "tiec-cuoi", attendeeCount: 4 }],
  message: "Chúc hai bạn hạnh phúc!",
};

test("validates attendance, event identity, uniqueness and configured count limits", () => {
  const validate = (entry) => validateRsvpForWedding(entry, ["vu-quy", "tiec-cuoi"], 4).success;
  assert.equal(validate(response), true);
  assert.equal(validate({ ...response, events: [] }), false);
  assert.equal(validate({ ...response, attending: false, events: [] }), true);
  assert.equal(validate({ ...response, attending: false }), false);
  for (const count of [0, -1, 1.5, 5]) {
    assert.equal(validate({ ...response, events: [{ eventId: "vu-quy", attendeeCount: count }] }), false);
  }
  assert.equal(validate({ ...response, events: [{ eventId: "other", attendeeCount: 1 }] }), false);
  assert.equal(validate({ ...response, events: [response.events[0], response.events[0]] }), false);
});

test("shared response validates independent statuses and companion limits", () => {
  const entry = { fullName: "Mai", phone: "", email: "", message: "", events: [
    { eventId: "vu-quy", status: "confirmed", companionCount: 2 },
    { eventId: "tiec-cuoi", status: "declined", companionCount: 0 },
  ] };
  const validate = (value) => validateGuestResponse(value, ["vu-quy", "tiec-cuoi"], 2).success;
  assert.equal(validate(entry), true);
  assert.equal(validate({ ...entry, events: [{ ...entry.events[0], companionCount: 3 }] }), false);
  assert.equal(validate({ ...entry, events: [{ ...entry.events[1], companionCount: 1 }] }), false);
  assert.equal(validate({ ...entry, events: [entry.events[0], entry.events[0]] }), false);
  assert.equal(validate({ ...entry, email: "not-an-email" }), false);
});

test("loads legacy single-event responses and sums each event independently", () => {
  const entries = rsvpSchema.parse([
    { id: "1", ...response },
    { id: "2", name: "Nam", attendance: "yes", guests: 2, eventId: "vu-quy", message: "" },
    { id: "3", name: "Linh", attendance: "no", guests: 0, eventId: "tiec-cuoi", message: "" },
  ]);
  assert.deepEqual(entries[1].events, [{ eventId: "vu-quy", attendeeCount: 2 }]);
  assert.deepEqual(entries[2].events, []);
  assert.equal(entries[2].attending, false);
  assert.deepEqual(Object.fromEntries(rsvpEventTotals(entries)), { "vu-quy": 3, "tiec-cuoi": 4 });
  assert.equal(entries.filter((entry) => entry.attending).length, 2);
});
