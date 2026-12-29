import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve, extname } from "node:path";
import { chromium } from "@playwright/test";
import ts from "typescript";
import { bundledMusicTracks, musicLibrary, musicCategories, DEMO_MUSIC_TRACK_ID, templateDefaultMusic } from "../src/config/music-library.ts";
import { defaultPresentation, weddingPresentationSchema } from "../src/lib/wedding-document.ts";
import { templates } from "../src/lib/catalog.ts";
import {
  defaultMusicSettings, musicSettingsSchema, validateAudioFile, MAX_AUDIO_BYTES,
  localMusicRepository, resolveMusicTrack,
} from "../src/lib/wedding-audio.ts";

test("the registry preserves original WAV licensing and registers supplied and authorized bundled MP3 files", async () => {
  assert.equal(musicLibrary.length, 10);
  assert.equal(new Set(musicLibrary.map((track) => track.id)).size, 10);
  const mp3s = musicLibrary.filter((track) => track.publication === "demo-only");
  assert.equal(mp3s.length, 7);
  for (const track of mp3s) {
    const bytes = await readFile(new URL(`../private/demo-music/${track.audioUrl.split("/").at(-1)}`, import.meta.url));
    assert.ok(bytes.length > 100000);
    assert.ok(track.duration > 0);
    assert.notEqual(track.license, "CC0-1.0");
    assert.equal(bytes.toString("ascii", 0, 3), "ID3");
  }
  const track = musicLibrary.find((track) => track.id === DEMO_MUSIC_TRACK_ID);
  assert.equal(track.id, DEMO_MUSIC_TRACK_ID);
  assert.equal(track.license, "CC0-1.0");
  assert.equal(track.publication, "allowed");
  assert.deepEqual(track.availablePlans, ["basic", "premium", "luxury", "demo"]);
  const wav = await readFile(new URL(`../public${track.audioUrl}`, import.meta.url));
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.toString("ascii", 8, 16), "WAVEfmt ");
  assert.equal(wav.readUInt16LE(20), 1);
  assert.equal(wav.readUInt32LE(40) / wav.readUInt32LE(28), track.duration);
  assert.ok(wav.subarray(44).some((byte) => byte !== 0));
  assert.equal(wav.readInt16LE(44), 0);
  assert.equal(wav.readInt16LE(wav.length - 2), 0);
  assert.ok(Object.isFrozen(musicLibrary));
  assert.deepEqual(musicCategories.map((item) => item.id), [
    "Vietnamese Wedding", "Romantic Piano", "Korean Romance", "Acoustic Love",
    "Cinematic", "Traditional Wedding", "Luxury Wedding", "Happy Wedding",
    "Romantic Jazz", "Soft Piano", "Romantic Instrumental", "Violin Instrumental",
  ]);
  assert.equal(new Set(musicCategories.map((item) => item.label)).size, 12);
});

test("template music defaults preserve legacy and customer settings", () => {
  const expectedFiles = {
    "the-dear-my-love": null,
    "hy-su": "/music/Đám Cưới Trên Đường Quê.mp3", "love-letter": "/music/demo/i-do.mp3",
    "dear-love": "/music/demo/cham-em-mot-doi.mp3", "our-film": "/music/demo/love-paradise.mp3",
    "just-married": "/music/demo/ngay-dau-tien.mp3", "the-vow": "/music/demo/ta-la-cua-nhau.mp3",
    "secret-garden": "/music/demo/When-You-Tell-Me-That-You-Love-Me.mp3",
    amour: "/music/demo/Beautiful-In-White.mp3", "the-eternity": "/music/demo/love-paradise.mp3",
    "moonlit-garden": "/music/Marry You.mp3",
  };
  assert.deepEqual(Object.keys(expectedFiles).sort(), templates.map(({ slug }) => slug).sort());
  for (const template of templates) {
    const defaults = defaultPresentation(template.slug);
    assert.equal(defaults.music.enabled, true);
    assert.equal(defaults.music.trackId, templateDefaultMusic[template.slug]);
    if (template.slug === "the-dear-my-love") {
      assert.equal(defaults.music.trackId, "library:26ad3f8c-9221-4f04-becb-b347bd828221");
      assert.equal(musicLibrary.some((track) => track.id === defaults.music.trackId), false);
    } else {
      assert.ok(musicLibrary.some((track) => track.id === defaults.music.trackId));
      assert.equal(decodeURI(musicLibrary.find((track) => track.id === defaults.music.trackId).audioUrl), expectedFiles[template.slug]);
    }
    assert.equal(defaults.music.start, "automatic");
    assert.equal(defaults.music.volume, 1);
    assert.equal(defaults.music.loop, true);
    assert.equal(defaults.music.showTitle, false);
    const { music, ...legacy } = defaults;
    assert.equal(music.trackId, templateDefaultMusic[template.slug]);
    assert.deepEqual(weddingPresentationSchema.parse(legacy).music, defaultMusicSettings);
    const custom = { ...defaultMusicSettings, enabled: true, trackId: "local:customer" };
    assert.deepEqual(weddingPresentationSchema.parse({ ...defaults, music: custom }).music, custom);
    assert.deepEqual(weddingPresentationSchema.parse({ ...defaults, music: defaultMusicSettings }).music, defaultMusicSettings);
    assert.equal(weddingPresentationSchema.parse({ ...defaults, music: { ...custom, trackId: DEMO_MUSIC_TRACK_ID } }).music.trackId, DEMO_MUSIC_TRACK_ID);
  }
});

test("Dear My Love default resolves through the authorized managed library", async () => {
  const originalFetch = globalThis.fetch;
  const id = "library:26ad3f8c-9221-4f04-becb-b347bd828221";
  const track = {
    id, title: "Bài này không để đi diễn", artist: "Anh Tú", category: "Vietnamese Wedding",
    audioUrl: `/api/music-library/audio?id=${encodeURIComponent(id)}`, duration: 178.52,
    coverImage: null, license: "Được phép phân phối", attribution: "",
    availablePlans: ["basic", "premium", "luxury", "demo"], publication: "allowed",
  };
  try {
    globalThis.fetch = async () => Response.json([track]);
    for (const published of [false, true]) assert.deepEqual((await resolveMusicTrack(defaultPresentation("the-dear-my-love").music.trackId, published)).track, track);
    globalThis.fetch = async () => Response.json([]);
    for (const published of [false, true]) await assert.rejects(resolveMusicTrack(id, published), /không khả dụng/);
  } finally { globalThis.fetch = originalFetch; }
});

test("bundled defaults resolve in all modes without depending on managed-library availability", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("Bundled tracks must not fetch the managed registry"); };
  try {
    for (const track of bundledMusicTracks) {
      const bytes = await readFile(new URL(`../public${track.audioUrl}`, import.meta.url));
      assert.ok(bytes.length > 100000);
      assert.equal(bytes.toString("ascii", 0, 3), "ID3");
      assert.ok(track.duration > 120);
      assert.equal(track.publication, "allowed");
      assert.equal((await resolveMusicTrack(track.id)).track, track);
      assert.equal((await resolveMusicTrack(track.id, true)).track, track);
    }
    assert.equal(defaultPresentation("moonlit-garden").music.trackId, "demo:marry-you");
    assert.equal(defaultPresentation("hy-su").music.trackId, "demo:dam-cuoi-tren-duong-que");
    for (const [slug, trackId] of [["moonlit-garden", DEMO_MUSIC_TRACK_ID], ["hy-su", "demo:beautiful-in-white"]]) {
      const saved = { ...defaultPresentation(slug), music: { ...defaultMusicSettings, enabled: true, trackId } };
      assert.deepEqual(weddingPresentationSchema.parse(saved).music, saved.music);
    }
  } finally { globalThis.fetch = originalFetch; }
});

test("settings validate bounded volume, new automatic mode and backwards compatible modes", () => {
  assert.equal(musicSettingsSchema.safeParse(defaultMusicSettings).success, true);
  for (const patch of [
    { volume: -0.01 }, { volume: 1.01 }, { volume: NaN }, { volume: Infinity },
    { volume: "0.5" }, { enabled: "true" }, { loop: 1 }, { start: "autoplay" },
    { trackId: "" }, { trackId: " " }, { trackId: "a".repeat(201) }, { showTitle: null },
  ]) assert.equal(musicSettingsSchema.safeParse({ ...defaultMusicSettings, ...patch }).success, false);
  for (const start of ["manual", "opening-consent", "automatic"]) {
    assert.equal(musicSettingsSchema.safeParse({ ...defaultMusicSettings, volume: 0, start }).success, true);
    assert.equal(musicSettingsSchema.safeParse({ ...defaultMusicSettings, volume: 1, start }).success, true);
  }
});

test("uploads require rights, a supported MIME/extension pair and the 15 MB bound", () => {
  const file = { name: "ngay-cuoi.MP3", size: MAX_AUDIO_BYTES, type: "audio/mpeg" };
  assert.equal(validateAudioFile(file, true), "audio/mpeg");
  assert.throws(() => validateAudioFile(file, false), /quyền/);
  for (const patch of [
    { size: 0 }, { size: -1 }, { size: NaN }, { size: MAX_AUDIO_BYTES + 1 }, { name: "song.exe" },
    { name: "song.mp3.exe" }, { type: "text/plain" }, { type: "audio/wav" },
  ]) assert.throws(() => validateAudioFile({ ...file, ...patch }, true));
  for (const [extension, mime] of [["mp3", "audio/mpeg"], ["wav", "audio/x-wav"], ["ogg", "audio/ogg"], ["m4a", "audio/mp4"]]) {
    assert.ok(validateAudioFile({ name: `song.${extension}`, type: mime, size: 50 }, true));
    assert.ok(validateAudioFile({ name: `song.${extension}`, type: "", size: 50 }, true));
  }
});

test("unavailable storage and absent curated tracks produce actionable errors", async () => {
  await assert.rejects(localMusicRepository.list(), /IndexedDB/);
  await assert.rejects(resolveMusicTrack("missing-curated"), /chọn lại/);
});

test("published audio resolution accepts only canonical public audio and appropriately licensed tracks", async () => {
  const originalFetch = globalThis.fetch;
  const fixture = musicLibrary.find((track) => track.id === DEMO_MUSIC_TRACK_ID);
  globalThis.fetch = async () => Response.json([{ ...fixture, audioUrl: `/api/music-library/audio?id=${encodeURIComponent(fixture.id)}` }]);
  try {
  const path = "12345678-1234-1234-1234-123456789abc/12345678-1234-1234-1234-123456789abc/12345678-1234-1234-1234-123456789abc.wav";
  const url = `/api/public-invitation-asset?path=${encodeURIComponent(path)}`;
  assert.equal((await resolveMusicTrack(url, true)).track.audioUrl, url);
  assert.equal((await resolveMusicTrack(DEMO_MUSIC_TRACK_ID, true)).track.license, "CC0-1.0");
  await assert.rejects(resolveMusicTrack("demo:love-paradise", true), /không khả dụng/);
  for (const invalid of [`${url}&x=1`, url.replace(".wav", ".png"), url.replace("public-invitation-asset", "other"),
    `https://example.com${url}`, "https://example.com/music.mp3", "local:owner-track"]) {
    await assert.rejects(resolveMusicTrack(invalid, true), undefined, invalid);
  }
  } finally { globalThis.fetch = originalFetch; }
});

// Serve only this feature's modules and Zod. No app routes or fixture files are needed.
async function browserFixture() {
  const root = resolve(import.meta.dirname, "..");
  const sources = new Set([
    "/src/lib/wedding-audio.ts",
    "/src/lib/wedding-modules.ts",
    "/src/lib/google-maps.ts",
    "/src/lib/wedding-slug.ts",
    "/src/config/music-library.ts",
    "/src/components/wedding/music/playback.ts",
  ]);
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, "http://localhost").pathname;
    if (path === "/") {
      response.setHeader("Content-Type", "text/html");
      response.end('<!doctype html><html lang="vi"><title>Music test</title><button id="play">Phát</button></html>');
      return;
    }
    if (!sources.has(path) && !(path.startsWith("/node_modules/zod/") && extname(path) === ".js")) {
      response.writeHead(404).end();
      return;
    }
    try {
      const source = await readFile(resolve(root, `.${path}`), "utf8");
      response.setHeader("Content-Type", "application/javascript");
      response.end(path.endsWith(".ts")
        ? ts.transpileModule(source.replace('from "zod"', 'from "/node_modules/zod/index.js"'), {
          compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
        }).outputText
        : source);
    } catch { response.writeHead(500).end(); }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  let browser;
  try { browser = await chromium.launch({ headless: true }); }
  catch (error) { await new Promise((done) => server.close(done)); throw error; }
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  return {
    page,
    close: async () => {
      await browser.close();
      await new Promise((done) => server.close(done));
    },
  };
}

test("published route eligibility is exact and follows navigation", async (t) => {
  const fixture = await browserFixture();
  t.after(() => fixture.close());
  const results = await fixture.page.evaluate(async () => {
    const { musicRouteEligible } = await import("/src/components/wedding/music/playback.ts");
    const checks = [];
    for (const [path, owner] of [
      ["/w/dinh-quan-ngoc-anh", "/w/dinh-quan-ngoc-anh"],
      ["/w/minh-hang-thanh-hoa", "/w/minh-hang-thanh-hoa"],
      ["/w/a", "/w/a"], ["/w/not--valid", "/w/not--valid"],
      ["/w/other-wedding", "/w/dinh-quan-ngoc-anh"], ["/templates", "/w/dinh-quan-ngoc-anh"],
    ]) {
      history.replaceState(null, "", path);
      checks.push(musicRouteEligible(owner));
    }
    return checks;
  });
  assert.deepEqual(results, [true, true, false, false, false, false]);
});

test("real browser: decoding, IndexedDB, playback ownership, fades and cleanup", async (t) => {
  const fixture = await browserFixture();
  const { page } = fixture;
  t.after(() => fixture.close());
  await page.evaluate(async () => {
    window.music = await import("/src/lib/wedding-audio.ts");
    window.runtime = await import("/src/components/wedding/music/playback.ts");
    // Original mono sine wave, generated solely for this test, not downloaded music.
    window.makeWave = () => {
      const rate = 8000, samples = rate * 2;
      const bytes = new ArrayBuffer(44 + samples * 2);
      const view = new DataView(bytes);
      const text = (offset, value) => [...value].forEach((character, index) => view.setUint8(offset + index, character.charCodeAt(0)));
      text(0, "RIFF"); view.setUint32(4, bytes.byteLength - 8, true); text(8, "WAVE");
      text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
      view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
      view.setUint16(32, 2, true); view.setUint16(34, 16, true);
      text(36, "data"); view.setUint32(40, samples * 2, true);
      for (let index = 0; index < samples; index++) view.setInt16(44 + index * 2, Math.sin(index / rate * 440 * Math.PI * 2) * 1000, true);
      return new File([bytes], "Giai dieu goc.wav", { type: "audio/wav" });
    };
  });

  await t.test("corrupt bytes and missing rights never reach the repository", async () => {
    const result = await page.evaluate(async () => {
      const errors = [];
      for (const [file, rights] of [[window.makeWave(), false], [new File(["not audio"], "fake.mp3", { type: "audio/mpeg" }), true]]) {
        try { await window.music.localMusicRepository.upload(file, rights); } catch (error) { errors.push(error.message); }
      }
      return { errors, tracks: await window.music.localMusicRepository.list() };
    });
    assert.equal(result.errors.length, 2);
    assert.match(result.errors[0], /quyền/);
    assert.match(result.errors[1], /âm thanh/);
    assert.deepEqual(result.tracks, []);
  });

  await t.test("valid audio replacement keeps its previous immutable identity", async () => {
    const result = await page.evaluate(async () => {
      const track = await window.music.localMusicRepository.upload(window.makeWave(), true);
      const file = new File([await window.makeWave().arrayBuffer()], "Ban thay the.wav", { type: "audio/wav" });
      window.selectedTrack = await window.music.localMusicRepository.upload(file, true, track.id);
      const stored = await window.music.localMusicRepository.get(window.selectedTrack.id);
      return {
        track: window.selectedTrack,
        previousId: track.id,
        previousExists: !!(await window.music.localMusicRepository.get(track.id)),
        count: (await window.music.localMusicRepository.list()).length,
        isBlob: stored.blob instanceof Blob,
        bytes: stored.blob.size,
        missing: await window.music.localMusicRepository.get("local:absent"),
        localStorageKeys: Object.keys(localStorage),
      };
    });
    assert.match(result.track.id, /^local:/);
    assert.equal(result.track.title, "Ban thay the");
    assert.ok(Math.abs(result.track.duration - 2) < 0.02);
    assert.equal(result.track.audioUrl, null);
    assert.notEqual(result.track.id, result.previousId);
    assert.equal(result.previousExists, true);
    assert.equal(result.count, 2);
    assert.equal(result.isBlob, true);
    assert.ok(result.bytes > 44);
    assert.equal(result.track.rightsConfirmed, true);
    assert.equal(result.missing, null);
    assert.deepEqual(result.localStorageKeys, []);
    for (const key of ["id", "title", "artist", "category", "audioUrl", "duration", "coverImage", "license", "attribution", "availablePlans"]) {
      assert.ok(key in result.track);
    }
  });

  await t.test("preparation never autoplays; click starts; pause fades and competing players stop", async () => {
    await page.evaluate(async () => {
      window.urlsCreated = [];
      window.urlsRevoked = [];
      const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
      URL.createObjectURL = (blob) => { const url = create(blob); window.urlsCreated.push(url); return url; };
      URL.revokeObjectURL = (url) => { window.urlsRevoked.push(url); revoke(url); };
      window.first = new window.runtime.MusicPlayback((state) => { window.firstState = state; });
      window.second = new window.runtime.MusicPlayback((state) => { window.secondState = state; });
      window.first.configure(0.6, true);
      await window.first.prepare(window.selectedTrack.id);
      document.querySelector("#play").onclick = () => window.first.play(window.selectedTrack.id);
    });
    assert.equal(await page.evaluate(() => window.firstState.playing), false);
    await page.click("#play");
    await page.waitForFunction(() => window.firstState.playing);
    await page.evaluate(() => {
      window.first.pause();
    });
    await page.waitForFunction(() => !window.firstState.playing);
    await page.click("#play");
    await page.waitForFunction(() => window.firstState.playing);
    await page.evaluate(() => {
      document.querySelector("#play").onclick = () => window.second.play(window.selectedTrack.id);
    });
    await page.click("#play");
    await page.waitForFunction(() => window.secondState.playing && !window.firstState.playing);
    await page.evaluate(() => { window.second.stop(); window.first.destroy(); window.second.destroy(); });
    const result = await page.evaluate(() => ({
      created: window.urlsCreated.length, revoked: window.urlsRevoked.length,
      owners: window.__hyWeddingAudioOwners.size,
    }));
    assert.ok(result.created >= 2);
    assert.equal(result.revoked, result.created);
    assert.equal(result.owners, 0);
  });

  await t.test("same-origin iframe claim synchronously cancels pending top-frame playback", async () => {
    await page.evaluate(async () => {
      window.topStopped = false;
      window.claimant = window.runtime.coordinateAudio(() => { window.topStopped = true; });
      const iframe = document.createElement("iframe");
      iframe.src = "/";
      document.body.append(iframe);
      await new Promise((done) => { iframe.onload = done; });
    });
    const iframe = page.frames().find((frame) => frame !== page.mainFrame());
    await iframe.evaluate(async () => {
      const { coordinateAudio } = await import("/src/components/wedding/music/playback.ts");
      const { subscribeMusicLibrary } = await import("/src/lib/wedding-audio.ts");
      window.libraryChanges = 0;
      window.unsubscribe = subscribeMusicLibrary(() => { window.libraryChanges++; });
      window.claimant = coordinateAudio(() => {});
      window.claimant.claim();
    });
    assert.equal(await page.evaluate(() => window.topStopped), true);
    await page.evaluate(async () => { await window.music.localMusicRepository.remove("local:unused"); });
    await iframe.waitForFunction(() => window.libraryChanges === 1);
    await iframe.evaluate(() => { window.claimant.release(); window.unsubscribe(); });
    await page.evaluate(() => { window.claimant.release(); document.querySelector("iframe").remove(); });
  });

  await t.test("muted playback is not automatically recovered after suspension", async () => {
    await page.evaluate(async () => {
      window.mutedPlayer = new window.runtime.MusicPlayback((state) => { window.mutedState = state; });
      window.mutedPlayer.configure(1, true);
      await window.mutedPlayer.prepare(window.selectedTrack.id);
      await window.mutedPlayer.play(window.selectedTrack.id);
      window.mutedPlayer.configure(1, true, true);
      window.mutedPlayer.suspend();
      await window.mutedPlayer.resume();
    });
    assert.equal(await page.evaluate(() => window.mutedState.playing), false);
    await page.evaluate(async () => {
      window.mutedPlayer.configure(1, true, false);
      await window.mutedPlayer.resume();
    });
    await page.waitForFunction(() => window.mutedState.playing);
    await page.evaluate(() => window.mutedPlayer.destroy());
  });

  await t.test("remove deletes metadata and Blob and missing-track playback exposes an error", async () => {
    const result = await page.evaluate(async () => {
      const id = window.selectedTrack.id;
      await window.music.localMusicRepository.remove(id);
      const stored = await window.music.localMusicRepository.get(id);
      const playback = new window.runtime.MusicPlayback((state) => { window.missingState = state; });
      await playback.play(id);
      const state = window.missingState;
      playback.destroy();
      return { stored, tracks: await window.music.localMusicRepository.list(), state };
    });
    assert.equal(result.stored, null);
    assert.equal(result.tracks.length, 1);
    assert.equal(result.tracks[0].title, "Giai dieu goc");
    assert.equal(result.state.playing, false);
    assert.match(result.state.error, /Không tìm thấy/);
  });

  await t.test("blocked database opens reject and late successful connections close", async () => {
    const result = await page.evaluate(async () => {
      const original = window.indexedDB;
      const request = {};
      let closed = 0, error = "";
      Object.defineProperty(window, "indexedDB", { configurable: true, value: { open: () => request } });
      try {
        const pending = window.music.localMusicRepository.list();
        request.onblocked();
        try { await pending; } catch (failure) { error = failure.message; }
        request.result = { close: () => { closed++; } };
        request.onsuccess();
      } finally { Object.defineProperty(window, "indexedDB", { configurable: true, value: original }); }
      return { closed, error };
    });
    assert.equal(result.closed, 1);
    assert.match(result.error, /tab khác khóa/);
  });

  await t.test("unexpected database closure and version changes reject rather than hang", async () => {
    for (const reason of ["onclose", "onversionchange"]) {
      const result = await page.evaluate(async (event) => {
        const original = window.indexedDB;
        const request = {};
        let closed = 0, aborted = 0;
        const transaction = { objectStore: () => ({ getAll: () => ({}) }), abort: () => { aborted++; } };
        const db = { transaction: () => transaction, close: () => { closed++; } };
        Object.defineProperty(window, "indexedDB", { configurable: true, value: { open: () => request } });
        try {
          const pending = window.music.localMusicRepository.list();
          request.result = db;
          request.onsuccess();
          await Promise.resolve();
          db[event]();
          try { await pending; return { error: "" }; }
          catch (error) { return { error: error.message, closed, aborted }; }
        } finally { Object.defineProperty(window, "indexedDB", { configurable: true, value: original }); }
      }, reason);
      assert.match(result.error, reason === "onclose" ? /bị đóng/ : /tab khác/);
      assert.equal(result.closed, 1);
      if (reason === "onversionchange") assert.equal(result.aborted, 1);
    }
  });

  await t.test("transaction failures and quota errors reject and close the connection", async () => {
    for (const reason of ["onabort", "QuotaExceededError"]) {
      const result = await page.evaluate(async (event) => {
        const original = window.indexedDB;
        const request = {};
        let closed = 0;
        const transaction = { objectStore: () => ({ getAll: () => ({}) }), error: { name: event } };
        const db = { transaction: () => transaction, close: () => { closed++; } };
        Object.defineProperty(window, "indexedDB", { configurable: true, value: { open: () => request } });
        try {
          const pending = window.music.localMusicRepository.list();
          request.result = db;
          request.onsuccess();
          await Promise.resolve();
          transaction[event === "onabort" ? "onabort" : "onerror"]();
          try { await pending; return { error: "" }; }
          catch (error) { return { error: error.message, closed }; }
        } finally { Object.defineProperty(window, "indexedDB", { configurable: true, value: original }); }
      }, reason);
      assert.match(result.error, reason === "onabort" ? /gián đoạn/ : /dung lượng/);
      assert.equal(result.closed, 1);
    }
  });
});
