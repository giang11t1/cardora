import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createHash } from "node:crypto";
import { z } from "zod";
import { publicRsvpRequestSchema } from "../src/lib/guest-rsvp.ts";

const owner = "11111111-1111-4111-8111-111111111111";
const invitation = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const publicationA = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const publicationB = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function loadRoute(path, imports) {
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (!(name in imports)) throw new Error(`Unexpected dependency ${name}`);
    return imports[name];
  }, loaded, loaded.exports);
  return loaded.exports;
}

function response(data, error = null) { return { data, error }; }

function rsvpHarness({ allowed = true, rpcError = null } = {}) {
  const calls = [];
  const admin = {
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === "consume_invitation_rsvp_rate_limit") return response(allowed);
      return response(null, rpcError);
    },
  };
  const route = loadRoute("../src/app/api/rsvp/route.ts", {
    zod: { z },
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/supabase/admin": { adminSupabase: () => admin },
    "@/lib/guest-rsvp": { publicRsvpRequestSchema },
    "node:crypto": { createHash },
  });
  return { post: route.POST, calls };
}

function guestbookHarness({ allowed = true, rpcError = null, result = null } = {}) {
  const calls = [];
  const admin = {
    rpc: async (name, args) => {
      calls.push([name, args]);
      if (name === "consume_invitation_rsvp_rate_limit") return response(allowed);
      if (name === "get_publication_guestbook") return response(result ?? []);
      return response(result ?? {
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        name: args.p_author_name,
        message: args.p_message,
        createdAt: "2026-12-22T00:00:00Z",
      }, rpcError);
    },
  };
  const route = loadRoute("../src/app/api/publication-guestbook/route.ts", {
    zod: { z },
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/supabase/admin": { adminSupabase: () => admin },
    "node:crypto": { createHash },
  });
  return { ...route, calls };
}

const rsvpBody = (overrides = {}) => ({
  slug: "publication-a",
  publicationId: publicationA,
  fullName: "Guest A",
  attending: true,
  attendeeCount: 2,
  guestSide: "bride",
  submissionKey: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  eventResponses: [{ eventId: "ceremony-a", attendeeCount: 2 }],
  ...overrides,
});
const postRequest = (url, body, origin = "http://localhost") => new Request(`http://localhost${url}`, {
  method: "POST",
  headers: { origin, host: "localhost", "content-type": "application/json", "x-forwarded-for": "192.0.2.1" },
  body: JSON.stringify(body),
});

test("official and legacy public pages retain same-origin RSVP and guestbook submissions", async () => {
  for (const origin of ["https://cardora.vn", "https://cardora-brown.vercel.app", "https://cardora-preview.vercel.app"]) {
    const request = (path, body, source = origin) => new Request(`${origin}${path}`, {
      method: "POST", headers: { origin: source, host: new URL(origin).host, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const rsvp = rsvpHarness();
    const body = { publicationId: publicationA, slug: "publication-a", fullName: "Guest", attending: true,
      attendeeCount: 1, guestSide: "both", submissionKey: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" };
    assert.equal((await rsvp.post(request("/api/rsvp", body))).status, 200);
    assert.equal((await rsvp.post(request("/api/rsvp", body, "https://evil.test"))).status, 403);
    const guestbook = guestbookHarness();
    const wish = { publicationId: publicationA, slug: "publication-a", name: "Guest", message: "Congratulations" };
    assert.equal((await guestbook.POST(request("/api/publication-guestbook", wish))).status, 200);
    assert.equal((await guestbook.POST(request("/api/publication-guestbook", wish, "https://evil.test"))).status, 403);
    assert.equal((await guestbook.POST(request("/api/publication-guestbook", wish, "not a URL"))).status, 403);
  }
});

test("RSVP API sends independent identity and ceremony selections only to the scoped RPC", async () => {
  const h = rsvpHarness();
  const response = await h.post(postRequest("/api/rsvp", rsvpBody()));
  assert.equal(response.status, 200);
  assert.deepEqual(h.calls[1], ["submit_publication_wedding_rsvp", {
    p_publication_id: publicationA,
    p_slug: "publication-a",
    p_full_name: "Guest A",
    p_attending: true,
    p_attendee_count: 2,
    p_guest_side: "bride",
    p_submission_key: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    p_event_responses: [{ eventId: "ceremony-a", attendeeCount: 2 }],
  }]);

  const legacy = rsvpHarness();
  const legacyResponse = await legacy.post(postRequest("/api/rsvp", rsvpBody({ publicationId: undefined, eventResponses: undefined })));
  assert.equal(legacyResponse.status, 200);
  assert.equal(legacy.calls[1][0], "submit_publication_wedding_rsvp");
  assert.equal(legacy.calls[1][1].p_publication_id, null);

  const noCeremonies = rsvpHarness();
  assert.equal((await noCeremonies.post(postRequest("/api/rsvp", rsvpBody({ eventResponses: undefined })))).status, 200);
  assert.deepEqual(noCeremonies.calls[1][1].p_event_responses, []);
  const legacyChoices = rsvpHarness();
  assert.equal((await legacyChoices.post(postRequest("/api/rsvp", rsvpBody({ publicationId: undefined })))).status, 200);
  assert.equal(legacyChoices.calls[1][0], "submit_publication_wedding_rsvp");
  assert.deepEqual(legacyChoices.calls[1][1].p_event_responses, [{ eventId: "ceremony-a", attendeeCount: 2 }]);
});

test("RSVP API reports distinct publication, deadline, validation, and service failures", async () => {
  for (const [code, status, message] of [
    ["P0002", 404, "Thiệp không hợp lệ hoặc không còn khả dụng."],
    ["P0003", 410, "Thiệp đã hết hạn."],
    ["P0004", 403, "Thiệp này không nhận lời hồi đáp."],
    ["P0005", 400, "Đã quá hạn gửi lời hồi đáp."],
    ["22023", 400, "Vui lòng kiểm tra lại thông tin khách mời và buổi lễ."],
    ["XX000", 503, "Không thể lưu phản hồi lúc này."],
  ]) {
    const h = rsvpHarness({ rpcError: { code } });
    const response = await h.post(postRequest("/api/rsvp", rsvpBody()));
    assert.equal(response.status, status);
    assert.equal((await response.json()).error, message);
  }
  assert.equal((await rsvpHarness().post(postRequest("/api/rsvp", rsvpBody(), "not-a-url"))).status, 403);
  const proxied = new Request("http://localhost:3100/api/rsvp", {
    method: "POST",
    headers: { origin: "http://127.0.0.1:3100", host: "127.0.0.1:3100", "content-type": "application/json" },
    body: JSON.stringify(rsvpBody()),
  });
  assert.equal((await rsvpHarness().post(proxied)).status, 200);
});

test("RSVP API rejects cross-site requests, rate limits, and database publication mismatches", async () => {
  assert.equal((await rsvpHarness().post(postRequest("/api/rsvp", rsvpBody(), "https://evil.test"))).status, 403);
  assert.equal((await rsvpHarness({ allowed: false }).post(postRequest("/api/rsvp", rsvpBody()))).status, 429);
  const mismatched = rsvpHarness({ rpcError: { code: "P0002" } });
  assert.equal((await mismatched.post(postRequest("/api/rsvp", rsvpBody()))).status, 404);
  assert.equal(mismatched.calls[1][1].p_publication_id, publicationA);
  const invalid = rsvpHarness();
  assert.equal((await invalid.post(postRequest("/api/rsvp", rsvpBody({
    eventResponses: [{ eventId: "ceremony-a", attendeeCount: 2 }, { eventId: "ceremony-a", attendeeCount: 1 }],
  })))).status, 400);
  assert.equal(invalid.calls.length, 0);
});

test("guestbook public read and submission bind exact publication and slug", async () => {
  const entry = { id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", name: "Guest A", message: "Joy", createdAt: "2026-12-22T00:00:00Z" };
  const readRoute = guestbookHarness({ result: [entry] });
  const read = await readRoute.GET(new Request(`http://localhost/api/publication-guestbook?publicationId=${publicationA}&slug=publication-a`));
  assert.equal(read.status, 200);
  assert.deepEqual((await read.json()).entries, [entry]);
  const writeRoute = guestbookHarness();
  const submitted = await writeRoute.POST(postRequest("/api/publication-guestbook", {
    publicationId: publicationB, slug: "publication-b", name: "Guest B", message: "Joy B",
  }));
  assert.equal(submitted.status, 200);
  assert.deepEqual(writeRoute.calls[1], ["submit_publication_guestbook", {
    p_publication_id: publicationB, p_slug: "publication-b", p_author_name: "Guest B", p_message: "Joy B",
  }]);
});

test("guestbook rejects invalid identities, abuse, and cross-site submissions", async () => {
  const route = guestbookHarness({ allowed: false });
  assert.equal((await route.POST(postRequest("/api/publication-guestbook", {
    publicationId: publicationA, slug: "publication-a", name: "Guest", message: "Hello",
  }, "https://evil.test"))).status, 403);
  assert.equal((await route.POST(postRequest("/api/publication-guestbook", {
    publicationId: publicationA, slug: "publication-a", name: "Guest", message: "Hello",
  }))).status, 429);
  assert.equal((await route.GET(new Request("http://localhost/api/publication-guestbook?publicationId=bad&slug=publication-a"))).status, 404);
});

function ownerApiHarness({ authenticated = true, selectedPublication = publicationA } = {}) {
  const filters = [];
  const queries = [];
  const rows = [
    { id: "11111111-1111-4111-8111-111111111111", full_name: "A", attending: true, attendee_count: 3, guest_side: "bride", submitted_at: "2026-12-22T00:00:00Z", event_responses: [{ eventId: "ceremony-a", attendeeCount: 3 }] },
    { id: "22222222-2222-4222-8222-222222222222", full_name: "No", attending: false, attendee_count: 0, guest_side: "groom", submitted_at: "2026-12-21T00:00:00Z", event_responses: [] },
  ];
  const publicationRow = selectedPublication ? {
    id: selectedPublication, invitation_id: invitation, owner_id: owner, slug: "publication-a",
    legacy: false, status: "published", published_at: "2026-12-20T00:00:00Z", expires_at: "2027-12-20T00:00:00Z",
  } : null;
  const client = {
    auth: { getUser: async () => response({ user: authenticated ? { id: owner } : null }) },
    from: (table) => {
      const state = { table, values: [] };
      const builder = {
        select: () => builder,
        eq: (column, value) => { state.values.push([column, value]); filters.push([table, column, value]); return builder; },
        order: () => builder,
        maybeSingle: async () => response(table === "invitation_publications" ? publicationRow : null),
        then: (resolve, reject) => {
          queries.push(state);
          const data = table === "invitation_rsvps" && state.values.some(([column, value]) => column === "publication_id" && value === selectedPublication)
            ? rows : [];
          return Promise.resolve(response(data)).then(resolve, reject);
        },
      };
      return builder;
    },
  };
  const route = loadRoute("../src/app/api/invitations/[invitationId]/rsvps/route.ts", {
    zod: { z },
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/supabase/server": { serverSupabase: async () => client },
  });
  return { get: route.GET, filters, queries };
}

test("owner RSVP API filters exact publication, computes ceremony and companion statistics", async () => {
  const h = ownerApiHarness();
  const response = await h.get(new Request(`http://localhost/api/invitations/${invitation}/rsvps?publicationId=${publicationA}`), {
    params: Promise.resolve({ invitationId: invitation }),
  });
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.rsvps.length, 2);
  assert.deepEqual(payload.statistics, {
    totalResponses: 2, attendingResponses: 1, declinedResponses: 1,
    attendingGuests: 3, companions: 2, ceremonies: { "ceremony-a": 3 },
  });
  assert.ok(h.filters.some(([table, column, value]) => table === "invitation_rsvps" && column === "publication_id" && value === publicationA));
});

test("owner RSVP API rejects unauthenticated and cross-publication reads", async () => {
  const denied = ownerApiHarness({ authenticated: false });
  assert.equal((await denied.get(new Request("http://localhost"), { params: Promise.resolve({ invitationId: invitation }) })).status, 401);
  const crossAccount = ownerApiHarness({ selectedPublication: null });
  assert.equal((await crossAccount.get(new Request(`http://localhost?publicationId=${publicationB}`), {
    params: Promise.resolve({ invitationId: invitation }),
  })).status, 404);
});

test("guest export reads only the selected publication's RSVP rows", async () => {
  const filters = [];
  const client = {
    auth: { getUser: async () => response({ user: { id: owner } }) },
    from: (table) => {
      const state = { table, values: [] };
      const builder = {
        select: () => builder,
        eq: (column, value) => { state.values.push([column, value]); filters.push([table, column, value]); return builder; },
        maybeSingle: async () => response(table === "invitations" ? { title: "Wedding A" } : {
          id: publicationA, invitation_id: invitation, owner_id: owner, legacy: false,
        }),
        order: () => builder,
        then: (resolve, reject) => Promise.resolve(response([{
          full_name: "Guest A", attending: true, attendee_count: 2, guest_side: "bride", submitted_at: "2026-12-22T00:00:00Z",
        }])).then(resolve, reject),
      };
      return builder;
    },
  };
  const route = loadRoute("../src/app/api/invitations/[invitationId]/rsvps/export/route.ts", {
    zod: { z },
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/supabase/server": { serverSupabase: async () => client },
    xlsx: { utils: {
      aoa_to_sheet: (rows) => rows,
      book_new: () => ({}),
      book_append_sheet: () => {},
    }, write: () => Buffer.from("xlsx") },
  });
  const exported = await route.GET(new Request(`http://localhost/api/invitations/${invitation}/rsvps/export?publicationId=${publicationA}`), {
    params: Promise.resolve({ invitationId: invitation }),
  });
  assert.equal(exported.status, 200);
  assert.ok(filters.some(([table, column, value]) => table === "invitation_rsvps" && column === "publication_id" && value === publicationA));
});
