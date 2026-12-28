import test from "node:test";
import assert from "node:assert/strict";
import { templates } from "../src/lib/catalog.ts";
import { mockWedding, weddingForTemplate } from "../src/lib/wedding.ts";
import { createInitialDraft, applyDraft } from "../src/lib/draft.ts";
import { freshInvitationWedding } from "../src/lib/wedding-drafts.ts";

const expected = {
  "the-dear-my-love": ["Gia Bảo", "Minh Châu"],
  "hy-su": ["Đức Anh", "Ngọc Mai"],
  "the-eternity": ["Minh Quân", "Thanh Huyền"],
  "dear-love": ["Hoàng Nam", "Khánh Linh"],
  "love-letter": ["Tuấn Kiệt", "Bảo Ngọc"],
  "our-film": ["Gia Huy", "Phương Anh"],
  "just-married": ["Anh Duy", "Thảo Vy"],
  "the-vow": ["Quang Huy", "Thu Trang"],
  "secret-garden": ["Bảo Long", "Mai Phương"],
  amour: ["Nhật Minh", "Tú Anh"],
  "moonlit-garden": ["Thiên Phúc", "Ánh Dương"],
};

test("each existing template has deterministic, unique defaults without mutating saved data", () => {
  const couples = new Set();
  for (const template of templates) {
    const data = weddingForTemplate(template);
    const [groom, bride] = expected[template.slug];
    assert.deepEqual([data.couple.groom.name, data.couple.bride.name], [groom, bride]);
    assert.equal(data.couple.groom.fullName, groom);
    assert.equal(data.couple.bride.fullName, bride);
    assert.ok(!data.couple.groom.introduction.includes("Hà"));
    const fresh = createInitialDraft(freshInvitationWedding(template));
    assert.equal(fresh.groomName, groom);
    assert.equal(fresh.brideName, bride);
    const saved = { ...createInitialDraft(data), groomName: "Tên đã lưu", brideName: "Tên khách hàng" };
    const restored = applyDraft(data, saved);
    assert.equal(restored.couple.groom.name, saved.groomName);
    assert.equal(restored.couple.bride.name, saved.brideName);
    couples.add(`${groom} & ${bride}`);
  }
  assert.equal(couples.size, templates.length);
  assert.equal(mockWedding.couple.groom.name, "Minh An");
  assert.equal(mockWedding.couple.bride.name, "Thanh Hà");
});
