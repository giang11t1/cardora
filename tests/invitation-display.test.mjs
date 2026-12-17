import test from "node:test";
import assert from "node:assert/strict";
import { invitationDisplayName } from "../src/lib/invitation-display.ts";

test("saved draft names take precedence over template wedding names", () => {
  const wedding = { couple: { groom: { name: "Tên mẫu" }, bride: { name: "Cô dâu mẫu" } } };
  assert.equal(invitationDisplayName({ wedding, draft: { groomName: " Đình Quân ", brideName: "Ngọc Anh" } }, "Tên thiệp"), "Đình Quân & Ngọc Anh");
  assert.equal(invitationDisplayName({ wedding, draft: { groomName: "", brideName: "Ngọc Anh" } }, "Tên thiệp"), "Ngọc Anh");
  assert.equal(invitationDisplayName({ wedding, draft: { groomName: "", brideName: " " } }, "Tên thiệp"), "Tên thiệp");
  assert.equal(invitationDisplayName({ wedding }, "Tên thiệp"), "Tên mẫu & Cô dâu mẫu");
  assert.equal(invitationDisplayName(null, "Tên thiệp"), "Tên thiệp");
});
