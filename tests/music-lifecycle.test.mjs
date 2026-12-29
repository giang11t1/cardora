import test from "node:test";
import assert from "node:assert/strict";
import { MusicPlayback } from "../src/components/wedding/music/playback.ts";
import { acquireMusicPlayback } from "../src/components/wedding/music/shared-playback.ts";

function fixture(t) {
  const originals = Object.fromEntries(["window", "document", "Audio", "Element"].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const audios = [];
  class Audio extends EventTarget {
    paused = true;
    currentTime = 0;
    duration = 230;
    readyState = 1;
    volume = 1;
    loop = false;
    muted = false;
    source = "";
    loads = 0;
    plays = 0;
    sourceChanges = 0;
    reject = null;
    deferred = null;
    constructor() { super(); audios.push(this); }
    set src(value) { this.source = value; this.sourceChanges++; this.currentTime = 0; }
    get src() { return this.source; }
    load() { this.loads++; }
    removeAttribute(name) { if (name === "src") this.source = ""; }
    play() {
      this.plays++;
      if (this.reject) return Promise.reject(this.reject);
      if (this.deferred) return this.deferred;
      this.paused = false;
      this.onplaying?.();
      return Promise.resolve();
    }
    pause() { this.paused = true; this.onpause?.(); }
  }
  const document = Object.assign(new EventTarget(), { hidden: false, visibilityState: "visible" });
  const window = Object.assign(new EventTarget(), {
    document, Audio, queueMicrotask, location: { origin: "https://cardora.test", pathname: "/demo/moonlit-garden", search: "" }, frameElement: null,
  });
  window.top = window;
  for (const [key, value] of Object.entries({ window, document, Audio, Element: class {} })) Object.defineProperty(globalThis, key, { configurable: true, value });
  const controllers = [];
  const create = (eligible = () => true) => {
    const states = [];
    const player = new MusicPlayback((state) => states.push(state), eligible);
    controllers.push(player);
    player.configure(1, true);
    return { player, states, audio: audios.at(-1) };
  };
  t.after(() => {
    for (const controller of controllers) controller.destroy();
    for (const [key, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  return { create, window, document, audios };
}

test("prepared playback starts synchronously and repeated preparation never reassigns a source", async (t) => {
  const { create } = fixture(t);
  const { player, audio } = create();
  await player.prepare("demo:marry-you");
  const loads = audio.loads;
  const changes = audio.sourceChanges;
  const playing = player.play("demo:marry-you");
  assert.equal(audio.plays, 1, "play() runs before returning to the event loop");
  await playing;
  audio.currentTime = 27;
  await player.prepare("demo:marry-you");
  player.configure(.6, false);
  assert.equal(audio.currentTime, 27);
  assert.equal(audio.loads, loads);
  assert.equal(audio.sourceChanges, changes);
  assert.equal(audio.preload, "auto");
  assert.equal(audio.volume, .6);
  assert.equal(audio.loop, false);
});

test("Google Maps/app switching and BFCache resume from the prior position without pausing on visible blur", async (t) => {
  const { create, window, document } = fixture(t);
  const { player, audio } = create();
  await player.play("demo:marry-you");
  audio.currentTime = 42;
  window.dispatchEvent(new Event("blur"));
  assert.equal(audio.paused, false);
  document.hidden = true;
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(audio.paused, true);
  assert.equal(player.session.intended, true);
  assert.equal(audio.currentTime, 42);
  document.hidden = false;
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  await Promise.resolve();
  assert.equal(audio.paused, false);
  assert.equal(audio.currentTime, 42);
  window.dispatchEvent(new Event("pagehide"));
  assert.equal(audio.paused, true);
  window.dispatchEvent(new Event("pageshow"));
  await Promise.resolve();
  assert.equal(audio.paused, false);
  assert.equal(audio.currentTime, 42);
});

test("manual pause and mute cannot be reversed by foreground lifecycle events", async (t) => {
  const { create, window } = fixture(t);
  const { player, audio } = create();
  await player.play("demo:marry-you");
  audio.currentTime = 12;
  player.pause();
  for (const name of ["focus", "pageshow"]) window.dispatchEvent(new Event(name));
  await Promise.resolve();
  assert.equal(audio.paused, true);
  assert.equal(player.session.intended, false);
  await player.play("demo:marry-you");
  player.configure(1, true, true);
  player.suspend();
  window.dispatchEvent(new Event("focus"));
  await Promise.resolve();
  assert.equal(audio.paused, true);
  assert.equal(audio.currentTime, 12);
});

test("stale play promises cannot restart manually paused or destroyed players", async (t) => {
  const { create } = fixture(t);
  for (const operation of ["pause", "destroy"]) {
    const { player, audio } = create();
    await player.prepare("demo:marry-you");
    let release;
    audio.deferred = new Promise((resolve) => { release = resolve; });
    const pending = player.play("demo:marry-you");
    player[operation]();
    audio.paused = false;
    release();
    await pending;
    assert.equal(audio.paused, true);
    assert.equal(player.session.intended, false);
  }
});

test("concurrent resume calls coalesce and an older suspended request cannot pause a newer play", async (t) => {
  const { create } = fixture(t);
  const { player, audio } = create();
  await player.prepare("demo:marry-you");
  let release;
  audio.deferred = new Promise((resolve) => { release = resolve; });
  const older = player.play("demo:marry-you");
  void player.resume();
  void player.resume();
  assert.equal(audio.plays, 1);
  player.suspend();
  audio.deferred = null;
  await player.resume();
  release();
  await older;
  assert.equal(audio.paused, false);
  assert.equal(audio.plays, 2);
});

test("autoplay rejection is explicit, keeps intent and does not install timer retry loops", async (t) => {
  const { create, window } = fixture(t);
  const { player, audio, states } = create();
  audio.reject = new DOMException("User interaction required", "NotAllowedError");
  await player.play("demo:marry-you");
  assert.equal(states.at(-1).status, "blocked");
  assert.match(states.at(-1).error, /chặn tự phát/);
  assert.equal(player.recoveryPending, true);
  assert.equal(audio.plays, 1);
  audio.reject = null;
  window.dispatchEvent(new Event("focus"));
  await Promise.resolve();
  assert.equal(audio.paused, false);
  assert.equal(states.at(-1).status, "playing");
});

test("buffering preserves intent and selected source; competing audition yields back without resetting time", async (t) => {
  const { create, window } = fixture(t);
  const background = create(), audition = create();
  await background.player.play("demo:marry-you");
  background.audio.currentTime = 32;
  background.audio.onwaiting();
  assert.equal(background.states.at(-1).status, "buffering");
  assert.equal(background.player.session.intended, true);
  background.audio.onplaying();
  await audition.player.play("demo:dam-cuoi-tren-duong-que");
  assert.equal(background.audio.paused, true);
  window.dispatchEvent(new Event("focus"));
  await Promise.resolve();
  assert.equal(background.audio.paused, true);
  audition.player.pause();
  await Promise.resolve();
  assert.equal(background.audio.paused, false);
  assert.equal(background.audio.currentTime, 32);
  audition.player.destroy();
  background.player.destroy();
  assert.equal(window.__hyWeddingAudioOwners.size, 0);
  assert.equal(window.__hyMusicRecoverOwners.size, 0);
  assert.equal(window.__hyMusicRouteListeners.size, 0);
  assert.equal(window.__hyMusicSuspenders.size, 0);
});

test("parent/iframe and Strict Mode leases share one instance and release all resources", async (t) => {
  const { window, audios } = fixture(t);
  const lease = { notify: () => {}, eligible: () => true };
  const parent = acquireMusicPlayback("invitation:test", lease);
  await parent.playback.play("demo:marry-you");
  audios[0].currentTime = 18;
  const child = acquireMusicPlayback("invitation:test", { ...lease });
  assert.equal(parent.playback, child.playback);
  child.release();
  const replacement = acquireMusicPlayback("invitation:test", { ...lease });
  await Promise.resolve();
  assert.equal(audios.length, 1);
  assert.equal(audios[0].currentTime, 18);
  assert.equal(audios[0].paused, false);
  parent.release();
  replacement.release();
  await Promise.resolve();
  assert.equal(audios[0].paused, true);
  assert.equal(audios[0].src, "");
  assert.equal(window.__cardoraMusicPlayers.size, 0);
  assert.equal(window.__hyWeddingAudioOwners.size, 0);
  assert.equal(window.__hyMusicRouteListeners.size, 0);
});

test("a late previous renderer yields ownership when navigation makes it ineligible", async (t) => {
  const { create, window } = fixture(t);
  let previousAllowed = true;
  const previous = create(() => previousAllowed);
  const next = create();
  await next.player.play("demo:marry-you");
  next.audio.currentTime = 9;
  await previous.player.play("demo:marry-you");
  assert.equal(next.audio.paused, true);
  previousAllowed = false;
  for (const update of window.__hyMusicRouteListeners) update();
  await Promise.resolve();
  assert.equal(previous.audio.paused, true);
  assert.equal(next.audio.paused, false);
  assert.equal(next.audio.currentTime, 9);
});
