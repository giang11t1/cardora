import test from "node:test";
import assert from "node:assert/strict";
import { liveWishesSettingsSchema } from "../src/lib/wedding-wishes.ts";

test("legacy wishes settings preserve existing visibility and enable guestbook and submissions", () => {
  const settings = liveWishesSettingsSchema.parse({ enabled: false, animationDuration: 0.6 });
  assert.equal(settings.enabled, false);
  assert.equal(settings.guestbookEnabled, true);
  assert.equal(settings.allowSubmissions, true);
  assert.equal(settings.animationDuration, 0.6);
  assert.equal(liveWishesSettingsSchema.safeParse({ animationDuration: 3 }).success, false);
});
