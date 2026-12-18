import test from "node:test";
import assert from "node:assert/strict";
import { isLocale, localeLanguage, translateText } from "../src/lib/i18n/translate.ts";
import { applicationDictionary } from "../src/lib/i18n/application-dictionary.ts";
import { editorDictionary } from "../src/lib/i18n/editor-dictionary.ts";
import { invitationDictionary } from "../src/lib/i18n/invitation-dictionary.ts";

test("Vietnamese is unchanged; English translates only exact known interface text", () => {
  const dictionary = { "Thông tin": "Information" };
  assert.equal(translateText("Thông tin", "vi", dictionary), "Thông tin");
  assert.equal(translateText(" Thông tin\n", "en", dictionary), " Information\n");
  for (const personal of ["Ngọc Anh", "12 Đường Hoa", "Lời chúc của khách", "Information"]) {
    assert.equal(translateText(personal, "en", dictionary), personal);
  }
  assert.equal(translateText("Tên Thông tin", "en", dictionary), "Tên Thông tin");
  assert.equal(localeLanguage("vi"), "vi-VN");
  assert.equal(localeLanguage("en"), "en-US");
  assert.equal(isLocale("fr"), false);
});

test("central dictionaries contain real translations for application, editor and invitation controls", () => {
  for (const [dictionary, keys] of [
    [{ ...applicationDictionary, ...editorDictionary }, ["Đăng nhập", "Thông tin", "Căn chỉnh ảnh", "Hoàn tất"]],
    [invitationDictionary, ["Mở thiệp cưới"]],
  ]) {
    for (const key of keys) {
      assert.ok(dictionary[key], key);
      assert.notEqual(dictionary[key], key);
    }
    assert.ok(Object.entries(dictionary).every(([key, value]) => key.trim() && typeof value === "string" && value.trim()));
  }
});
