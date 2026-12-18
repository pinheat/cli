// A stand-in for the PinHeat API with made-up data. Same fields as https://pinheat.com/openapi.json
import { createServer } from "node:http";

export const KEY = "ph_live_test_key_for_the_fake_server";
export const ID = "0123456789abcdef";

const place = (cid, title, address) => ({
  cid, title, address, category: "Pizza restaurant", lat: 39.8, lng: -89.65, rating: 4.6, votes: 152, city: "Springfield", cc: "US", photos: 40, placeId: "sample",
});
export const SAMPLE = place("1000000000000000001", "Sample Pizza", "1 Example St, Springfield");
const SECOND = place("1000000000000000002", "Sample Pizza", "99 Example Ave, Springfield");

const RANKS = [
  [14, 9, 6, 8, null],
  [7, 3, 2, 4, 11],
  [5, 2, 1, 2, 6],
  [10, 3, 2, 4, 9],
  [null, 12, 8, 7, null],
].flat();

export function scanOf(answered = 25, change = {}) {
  const points = RANKS.map((rank, i) => ({ lat: 39.8, lng: -89.65, rank: i < answered ? rank : null, state: i < answered ? "done" : "queued", top: [] }));
  const found = points.filter((p) => p.rank != null);
  const top3 = found.filter((p) => p.rank <= 3).length;
  return {
    id: ID, createdAt: "2026-12-18T09:30:00.000Z", keyword: "pizza", place: SAMPLE, n: 5, km: 1, depth: 100, free: false, scheduleId: null, points,
    status: answered < 25 ? "running" : "done",
    metrics: {
      total: 25, done: answered, found: found.length, top3, atrp: null,
      arp: found.length ? found.reduce((a, p) => a + p.rank, 0) / found.length : null,
      solv: answered ? (top3 / answered) * 100 : null,
      rivals: [
        { cid: "1", title: "Example Slice House", rating: 4.7, votes: 310, category: "Pizza restaurant", n: 19, avg: 1.42 },
        { cid: "2", title: "Demo Trattoria", rating: 4.5, votes: 205, category: "Italian restaurant", n: 14, avg: 2.07 },
        { cid: "3", title: "Placeholder Pies", rating: 4.4, votes: 88, category: "Pizza restaurant", n: 11, avg: 2.36 },
      ],
      me: null,
    },
    ...change,
  };
}

/** Starts the server. `api.override(req)` may return [status, body] or "hang" to replace an answer. */
export async function startApi() {
  const api = { requests: [], override: () => undefined, reads: 0 };
  const answers = {
    "GET /account": () => [200, { email: "you@example.com", points: 1951, createdAt: "2026-12-07T10:00:00.000Z" }],
    "POST /places": (b) => [200, { places: b.query.startsWith("Nobody") ? [] : b.query.includes("1 Example St") ? [SAMPLE] : [SAMPLE, SECOND] }],
    "POST /scans": (b) => [201, { id: ID, cost: b.grid ** 2, failed: 0, url: `/s/${ID}` }],
    // Running on the first read after a start, done on the next.
    [`GET /scans/${ID}`]: () => [200, scanOf(api.started && api.reads++ === 0 ? 12 : 25)],
    [`GET /scans/${ID}/csv`]: () => [200, '"point","lat","lng","rank","status","top1","top2","top3"\n"1","39.8180877","-89.6734","14","done","1. Example Slice House","2. Demo Trattoria","3. Placeholder Pies"\n"2","39.8180877","-89.6617","9","done","1. Demo Trattoria","2. Example Slice House","3. Placeholder Pies"'],
    "GET /scans": () => [200, { scans: [
      { id: ID, createdAt: "2026-12-18T09:30:00.000Z", keyword: "pizza", title: "Sample Pizza", place: SAMPLE, n: 5, km: 1, scheduleId: null, done: 25, total: 25, ok: 25, top3: 7, arp: 6.136 },
      { id: "fedcba9876543210", createdAt: "2026-12-11T09:30:00.000Z", keyword: "pizza delivery", title: "Sample Pizza", place: SAMPLE, n: 7, km: 2, scheduleId: null, done: 49, total: 49, ok: 49, top3: 6, arp: 9.82 },
    ] }],
  };
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const seen = { route: `${req.method} ${req.url.replace("/api/v1", "")}`, auth: req.headers.authorization, body: raw ? JSON.parse(raw) : undefined };
    api.requests.push(seen);
    let answer = api.override(seen);
    if (answer === "hang") return;
    const open = /^GET \/scans\/./.test(seen.route);
    if (!answer && !open && seen.auth !== `Bearer ${KEY}`) answer = [401, { error: "That API key is not valid." }];
    if (!answer && seen.route === "POST /scans") Object.assign(api, { started: true, reads: 0 });
    const [status, body] = answer ?? answers[seen.route]?.(seen.body) ?? [404, { error: "No such scan." }];
    res.writeHead(status).end(typeof body === "string" ? body : JSON.stringify(body));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  api.url = `http://127.0.0.1:${server.address().port}`;
  api.close = () => (server.closeAllConnections(), server.close());
  return api;
}
