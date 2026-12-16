import test from "node:test";
import assert from "node:assert/strict";
import { templates } from "../src/lib/catalog.ts";
import { weddingForTemplate } from "../src/lib/wedding.ts";
import { defaultPresentation, resolveWeddingDocument, weddingPresentationSchema } from "../src/lib/wedding-document.ts";
import { giftRecipientSchema, giftSettingsSchema, templateGiftStyles, visibleGiftRecipients } from "../src/lib/wedding-gifts.ts";
import { weddingDataSchema } from "../src/lib/wedding-drafts.ts";

test("all nine legacy demos migrate to distinct gift styles with no invented bank details or payment QR", () => {
  assert.equal(new Set(Object.values(templateGiftStyles)).size, 9);
  for (const template of templates) {
    const data = weddingForTemplate(template);
    const old = structuredClone(data);
    const settings = resolveWeddingDocument(data, defaultPresentation(template.slug), template.slug).giftSettings;
    assert.equal(settings.heading, "Gửi chút yêu thương");
    assert.equal(settings.style, templateGiftStyles[template.slug]);
    assert.deepEqual(visibleGiftRecipients(settings, true), ["bride", "groom"]);
    for (const side of ["bride", "groom"]) {
      assert.equal(settings.recipients[side].name, data.couple[side].fullName);
      assert.equal(settings.recipients[side].accountNumber, "");
      assert.equal(settings.recipients[side].bankName, "");
      assert.equal(settings.recipients[side].qrImage, null);
    }
    assert.deepEqual(data, old);
    assert.deepEqual(visibleGiftRecipients(settings, false), []);
  }
});

test("recipient migration and template switching preserve supplied images, disabled recipients and account text exactly", () => {
  const data = structuredClone(weddingForTemplate(templates[0]));
  data.gift.demo = false;
  const bride = giftRecipientSchema.parse({ enabled: true, name: "Chủ thiệp", bankName: "NGÂN HÀNG THỬ NGHIỆM", accountHolder: "KHONG THANH TOAN", accountNumber: "KHONG-THANH-TOAN", qrImage: "/images/flowers.jpg" });
  data.gift.recipients = { bride, groom: giftRecipientSchema.parse({ enabled: false }) };
  const parsedData = weddingDataSchema.parse(data);
  const migrated = resolveWeddingDocument(parsedData, defaultPresentation(templates[0].slug), templates[0].slug);
  assert.deepEqual(migrated.giftSettings.recipients.bride, bride);
  assert.deepEqual(visibleGiftRecipients(migrated.giftSettings, false), ["bride"]);
  const stored = weddingPresentationSchema.parse(JSON.parse(JSON.stringify(migrated)));
  for (const template of templates) assert.deepEqual(resolveWeddingDocument(parsedData, stored, template.slug).giftSettings, migrated.giftSettings);
  assert.equal(parsedData.gift.qrPayload, data.gift.qrPayload);
});

test("published recipients require complete information, respect independent visibility and reject unsafe content", () => {
  const settings = resolveWeddingDocument(weddingForTemplate(templates[0]), defaultPresentation(templates[0].slug), templates[0].slug).giftSettings;
  assert.deepEqual(visibleGiftRecipients(settings, false), []);
  settings.recipients.groom.enabled = false;
  assert.deepEqual(visibleGiftRecipients(settings, true), ["bride"]);
  settings.recipients.bride.enabled = false;
  assert.deepEqual(visibleGiftRecipients(settings, true), []);
  for (const qrImage of ["javascript:alert(1)", "data:image/svg+xml,test", "https://evil.example/qr.png", "/images/x.svg"]) {
    assert.equal(giftRecipientSchema.safeParse({ qrImage }).success, false);
  }
  for (const field of ["name", "bankName", "accountHolder", "accountNumber"]) assert.equal(giftRecipientSchema.safeParse({ [field]: "<script>x</script>" }).success, false);
  assert.equal(giftSettingsSchema.safeParse({ ...settings, heading: "<img>" }).success, false);
});
