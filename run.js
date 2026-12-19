// PinHeat from the command line. REST API: https://pinheat.com/docs/api
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";

const SITE = "https://pinheat.com";
const VERSION = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).version;
const GRIDS = [3, 5, 7, 9, 11, 13, 15];
const SPACINGS = [0.5, 1, 2, 3, 5];

const EXIT = { other: 1, usage: 2, key: 3, points: 4, notFound: 5, several: 6, limit: 7, noAnswer: 8 };

const HELP = `pinheat ${VERSION}: where does a business rank on Google Maps, point by point?

Usage
  pinheat account                                   email and points left
  pinheat places "<name, city>" --country us        find a business (free)
  pinheat scan "<name, city>" --country us --keyword "<search>"
                                                    run a scan (costs points)
  pinheat get <scan id or link>                     read a scan (free, no key)
  pinheat scans                                     your 50 newest scans
  pinheat mcp                                       MCP server over stdio, for AI assistants

Scan options
  --country <cc>     two-letter country code, for example us, gb, de
  --keyword <text>   the Google Maps search to check
  --grid <n>         points per side: ${GRIDS.join(", ")} (default 5)
  --spacing <km>     distance between points: ${SPACINGS.join(", ")} (default 1)
  --center=<lat,lng> centre the grid here instead of on the business
  --cid <id>         pick one business when several match
  --yes              spend the points without asking
  --no-wait          print the scan id and stop, don't wait for the result

Output options
  --json             the API's own JSON (account, places, scan, get, scans)
  --csv              CSV (places, scan, get, scans)
  --key-stdin        read the API key from standard input
  --help, --version

A scan costs grid x grid points: 5 x 5 is 25. The cost is shown first, and
nothing is spent until you confirm or pass --yes.

API key: set PINHEAT_API_KEY, or pipe the key in with --key-stdin.
Create one at ${SITE}/dashboard/api

Exit codes: 0 ok, 1 other error or cancelled, 2 wrong usage, 3 no key or key
refused, 4 not enough points, 5 not found, 6 several businesses match,
7 daily limit, 8 no answer in time

Docs ${SITE}/docs/api   Pricing ${SITE}/pricing
`;

const OPTIONS = {
  country: { type: "string" },
  keyword: { type: "string" },
  grid: { type: "string" },
  spacing: { type: "string" },
  center: { type: "string" },
  cid: { type: "string" },
  yes: { type: "boolean" },
  "no-wait": { type: "boolean" },
  json: { type: "boolean" },
  csv: { type: "boolean" },
  "key-stdin": { type: "boolean" },
  help: { type: "boolean" },
  version: { type: "boolean" },
};

const COMMANDS = {
  account: { run: account, options: ["json", "key-stdin"] },
  places: { run: places, arg: "a business name and city, in quotes", options: ["country", "json", "csv", "key-stdin"] },
  scan: {
    run: scan,
    arg: "a business name and city, in quotes",
    options: ["country", "keyword", "grid", "spacing", "center", "cid", "yes", "no-wait", "json", "csv", "key-stdin"],
  },
  get: { run: get, arg: "one scan id or link", options: ["json", "csv"] },
  scans: { run: scans, options: ["json", "csv", "key-stdin"] },
  mcp: { run: mcp, options: [] },
};

class Fail extends Error {
  constructor(code, message, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** Runs one command and returns its exit code. `io` is `process`, or a stand-in with the same streams in tests. */
export async function run(argv, io) {
  try {
    let values, positionals;
    try {
      ({ values, positionals } = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true }));
    } catch (e) {
      throw new Fail(EXIT.usage, e.message);
    }
    if (values.version) return out(io, VERSION);
    if (values.help || (!positionals.length && !Object.keys(values).length)) return out(io, HELP.trimEnd());

    const [name, ...args] = positionals;
    const command = Object.hasOwn(COMMANDS, name ?? "") ? COMMANDS[name] : null;
    if (!command) throw new Fail(EXIT.usage, `Commands: ${Object.keys(COMMANDS).join(", ")}. See pinheat --help.`);
    const extra = Object.keys(values).find((o) => !command.options.includes(o));
    if (extra) throw new Fail(EXIT.usage, `pinheat ${name} has no --${extra} option. See pinheat --help.`);
    if (args.length !== (command.arg ? 1 : 0)) throw new Fail(EXIT.usage, `pinheat ${name} takes ${command.arg ?? "no arguments"}.`);
    if (values.json && values.csv) throw new Fail(EXIT.usage, "Pick one of --json and --csv.");
    await command.run(io, values, args[0]);
    return 0;
  } catch (e) {
    // Last line of defence: a key typed as an argument or echoed by a server never reaches the screen.
    io.stderr.write(`pinheat: ${clean(e.message).replace(/ph_live_[\w-]+/g, "ph_live_***")}\n`);
    return e instanceof Fail ? e.code : EXIT.other;
  }
}

// Commands

async function account(io, v) {
  const a = await api(io, "GET", "/account", { key: await readKey(io, v) });
  if (v.json) return json(io, a);
  out(io, table([["Account", a.email], ["Points", a.points.toLocaleString("en-US")], ["Since", a.createdAt.slice(0, 10)]]));
}

async function places(io, v, query) {
  const country = countryOf(v);
  const found = await findPlaces(io, await readKey(io, v), query, country);
  if (v.json) return json(io, { places: found });
  if (v.csv)
    return out(io, csv([
      ["cid", "title", "category", "rating", "reviews", "address", "lat", "lng"],
      ...found.map((p) => [p.cid, p.title, p.category, p.rating, p.votes, p.address, p.lat, p.lng]),
    ]));
  out(io, placeTable(found));
}

async function scan(io, v, query) {
  const country = countryOf(v);
  const keyword = v.keyword?.trim();
  if (!keyword) throw new Fail(EXIT.usage, 'Add the search to check, for example --keyword "pizza".');
  const grid = oneOf("grid", v.grid ?? 5, GRIDS);
  const spacing = oneOf("spacing", v.spacing ?? 1, SPACINGS);
  const center = centerOf(v.center);
  if (v["no-wait"] && v.csv) throw new Fail(EXIT.usage, "--csv needs the result, so it can't go with --no-wait.");
  const cost = grid * grid;
  const canAsk = io.stdin.isTTY && io.stderr.isTTY;
  if (!v.yes && !canAsk) throw new Fail(EXIT.usage, `This scan costs ${cost} points. Add --yes to spend them without a prompt.`);

  const key = await readKey(io, v);
  const found = await findPlaces(io, key, query, country);
  const picked = v.cid ? found.filter((p) => p.cid === v.cid) : found;
  if (picked.length !== 1) {
    note(io, `${placeTable(found)}\n`);
    throw picked.length
      ? new Fail(EXIT.several, `${found.length} businesses match, so nothing was spent. Run it again with --cid and the ID of the right one.`)
      : new Fail(EXIT.notFound, "None of the businesses found has that --cid. Nothing was spent.");
  }
  const [place] = picked;
  note(io, table([
    ["Business", `${place.title}, ${place.address}`],
    ["Search", `"${keyword}"`],
    ["Cost", `${grid} x ${grid} grid, ${spacing} km apart = ${cost} points`],
  ]));
  if (!v.yes && !(await confirm(io, `Spend ${cost} points? [y/N] `))) throw new Fail(EXIT.other, "Cancelled. Nothing was spent.");

  let started;
  try {
    started = await api(io, "POST", "/scans", { key, body: { place, keyword, grid, spacing_km: spacing, ...(center && { center }) } });
  } catch (e) {
    // Never retried: the points are taken before the answer is sent, so a lost answer can still be a paid scan.
    if (!(e.status >= 400 && e.status < 500)) e.message += " The scan may have started: check `pinheat scans` before you run it again.";
    throw e;
  }
  const { id } = started;
  note(io, `Scan ${id} started, ${started.cost} points spent.` + (started.failed ? ` ${started.failed} searches could not start and were refunded.` : ""));
  if (v["no-wait"]) return v.json ? json(io, started) : out(io, id);
  note(io, `Results take 1 to 5 minutes. Ctrl+C is safe: read them later with pinheat get ${id}`);
  const s = await waitFor(io, id);
  note(io, "");
  await showScan(io, v, s);
}

async function get(io, v, ref) {
  const id = ref.trim().toLowerCase().replace(/\/+$/, "").split("/").pop();
  if (!/^[0-9a-f]{16}$/.test(id)) throw new Fail(EXIT.usage, `Pass a scan id (16 characters, 0-9 and a-f) or a ${SITE}/s/ link.`);
  await showScan(io, v, await api(io, "GET", `/scans/${id}`));
}

async function scans(io, v) {
  const data = await api(io, "GET", "/scans", { key: await readKey(io, v) });
  if (v.json) return json(io, data);
  if (v.csv)
    return out(io, csv([
      ["id", "created", "business", "keyword", "grid", "spacing_km", "points", "finished", "answered", "top3", "average_rank"],
      ...data.scans.map((s) => [s.id, s.createdAt, s.title, s.keyword, s.n, s.km, s.total, s.done, s.ok, s.top3, s.arp]),
    ]));
  if (!data.scans.length) return out(io, "No scans yet. Start one with pinheat scan.");
  out(io, table([
    ["ID", "DATE", "BUSINESS", "KEYWORD", "GRID", "TOP 3", "AVG RANK"],
    ...data.scans.map((s) => [
      s.id, s.createdAt.slice(0, 10), s.title, s.keyword, `${s.n} x ${s.n}`,
      s.done < s.total ? `${s.done} of ${s.total} done` : s.ok ? `${round((s.top3 / s.ok) * 100)}%` : "failed",
      s.arp == null ? "-" : round(s.arp),
    ]),
  ]));
}

/** An MCP server over stdio: one JSON-RPC message per line in, one per line out. The tools themselves run on PinHeat's API. */
async function mcp(io) {
  // Without a key the tools that need none still work.
  const key = io.env.PINHEAT_API_KEY?.trim() ? await readKey(io, {}) : "";
  const running = new Set();
  for await (const line of createInterface({ input: io.stdin, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    const job = answerMcp(io, key, line).then((a) => a && io.stdout.write(`${JSON.stringify(a)}\n`));
    running.add(job);
    job.finally(() => running.delete(job));
  }
  await Promise.all(running);
}

const MAYBE_SPENT = " If this call spends points, it may have gone through: check list_scans or get_account before you repeat it.";

/** The answer to one message, or null when it wants none. Never throws: the client gets every failure as an answer. */
async function answerMcp(io, key, line) {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return { jsonrpc: "2.0", id: null, error: { code: -32700, message: "That line is not JSON." } };
  }
  let why;
  try {
    const res = await fetch(`${io.env.PINHEAT_API_URL ?? SITE}/api/mcp`, {
      method: "POST",
      headers: {
        "user-agent": `pinheat-cli/${VERSION}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(key && { authorization: `Bearer ${key}` }),
      },
      body: line,
      signal: AbortSignal.timeout(setting(io, "PINHEAT_TIMEOUT_MS", 90_000)),
    });
    const raw = await res.text();
    try {
      const data = JSON.parse(raw);
      if (data?.jsonrpc || Array.isArray(data)) return data;
    } catch {}
    why = res.status === 401
      ? `This tool needs ${key ? "a valid" : "an"} API key. Create one at ${SITE}/dashboard/api and set PINHEAT_API_KEY for this server.`
      : `PinHeat answered HTTP ${res.status}.${res.status < 500 ? "" : MAYBE_SPENT}`;
  } catch (e) {
    why = (e.name === "TimeoutError" ? "PinHeat did not answer in time." : `Could not reach PinHeat (${e.cause?.code ?? e.message}).`) + MAYBE_SPENT;
  }
  if (msg?.id === undefined) return null;
  // A tool's failure goes to the assistant as a result it can read; anything else is a protocol error.
  return msg.method === "tools/call"
    ? { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: why }], isError: true } }
    : { jsonrpc: "2.0", id: msg.id, error: { code: -32603, message: why } };
}

// API

/** One request. Every failure becomes a Fail with a sentence for the user and an exit code. */
async function api(io, method, path, { key, body, text } = {}) {
  const limit = setting(io, "PINHEAT_TIMEOUT_MS", 90_000);
  let res, raw;
  try {
    res = await fetch(`${io.env.PINHEAT_API_URL ?? SITE}/api/v1${path}`, {
      method,
      headers: {
        "user-agent": `pinheat-cli/${VERSION}`,
        ...(key && { authorization: `Bearer ${key}` }),
        ...(body && { "content-type": "application/json" }),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(limit),
    });
    raw = await res.text();
  } catch (e) {
    throw new Fail(EXIT.noAnswer, e.name === "TimeoutError" ? `PinHeat did not answer within ${limit / 1000} seconds.` : `Could not reach PinHeat (${e.cause?.code ?? e.message}).`);
  }
  if (res.ok && text) return raw;
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {}
  if (res.ok && data) return data;
  const why = typeof data?.error === "string" ? data.error : `PinHeat answered HTTP ${res.status}.`;
  if (res.status === 401) throw new Fail(EXIT.key, `${why} Keys: ${SITE}/dashboard/api`, 401);
  if (res.status === 402) throw new Fail(EXIT.points, `${why} Nothing was spent. Points: ${SITE}/pricing`, 402);
  throw new Fail({ 404: EXIT.notFound, 429: EXIT.limit }[res.status] ?? EXIT.other, why, res.status);
}

async function findPlaces(io, key, query, country) {
  let found;
  try {
    found = (await api(io, "POST", "/places", { key, body: { query: query.trim(), country } })).places;
  } catch (e) {
    if (e.status === 400) e.message = `PinHeat refused the lookup. Check the name (3 to 120 characters) and the country code (${country}).`;
    throw e;
  }
  if (!found.length) throw new Fail(EXIT.notFound, "No such business on Google Maps. Check the name, city and country.");
  return found;
}

/** Polls until every point has an answer. A failed read is retried: the scan runs on without us. */
async function waitFor(io, id) {
  const max = setting(io, "PINHEAT_MAX_WAIT_MS", 10 * 60_000);
  const end = Date.now() + max;
  const live = io.stderr.isTTY;
  for (;;) {
    let last = "";
    try {
      const s = await api(io, "GET", `/scans/${id}`);
      if (s.status === "done") {
        if (live) io.stderr.write("\r\x1b[K");
        return s;
      }
      if (live) io.stderr.write(`\r\x1b[K${s.points.filter((p) => p.state !== "queued").length} of ${s.points.length} points done`);
    } catch (e) {
      if (e.code === EXIT.notFound) throw e;
      last = ` Last error: ${e.message}`;
    }
    if (Date.now() >= end) {
      if (live) io.stderr.write("\n");
      throw new Fail(EXIT.noAnswer, `Scan ${id} has no full result after ${round(max / 60_000)} minutes. It keeps running: read it later with pinheat get ${id}.${last}`);
    }
    await sleep(setting(io, "PINHEAT_POLL_MS", 5_000));
  }
}

// Input

async function readKey(io, v) {
  let key = io.env.PINHEAT_API_KEY ?? "";
  if (v["key-stdin"]) {
    if (io.stdin.isTTY) throw new Fail(EXIT.usage, "--key-stdin reads a key that is piped in, for example: pinheat account --key-stdin < key.txt");
    key = "";
    for await (const chunk of io.stdin) key += chunk;
  }
  key = key.trim();
  if (!key) throw new Fail(EXIT.key, `No API key. Create one at ${SITE}/dashboard/api, then set PINHEAT_API_KEY or pipe the key in with --key-stdin.`);
  // Checked here because fetch() would quote a malformed header, key included, in its error.
  if (!/^ph_live_[\w-]+$/.test(key)) throw new Fail(EXIT.key, "That is not a PinHeat API key: they start with ph_live_ and have no spaces.");
  return key;
}

async function confirm(io, question) {
  const rl = createInterface({ input: io.stdin, output: io.stderr });
  // Ctrl+C and Ctrl+D close the prompt without an answer: that is a no. Deferred, so an answer typed just before wins.
  const answer = await new Promise((done) => {
    rl.once("close", () => setImmediate(done, ""));
    rl.question(question).then(done, () => done(""));
  });
  rl.close();
  return /^y(es)?$/i.test(answer.trim());
}

function countryOf(v) {
  const country = (v.country ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) throw new Fail(EXIT.usage, "Add the two-letter country code of the business, for example --country us.");
  return country;
}

function oneOf(name, value, allowed) {
  const n = Number(value);
  if (!allowed.includes(n)) throw new Fail(EXIT.usage, `--${name} must be one of ${allowed.join(", ")}.`);
  return n;
}

function centerOf(value) {
  if (value === undefined) return undefined;
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(value);
  if (!m) throw new Fail(EXIT.usage, "--center must be latitude,longitude in degrees, for example --center=33.45,-112.07");
  return { lat: Number(m[1]), lng: Number(m[2]) };
}

/** Timings and the server address, changed only by the tests. */
const setting = (io, name, fallback) => Number(io.env[name]) || fallback;

// Output: results go to stdout, everything else to stderr

const out = (io, text) => (io.stdout.write(`${text}\n`), 0);
const note = (io, text) => io.stderr.write(`${text}\n`);
const json = (io, data) => out(io, JSON.stringify(data, null, 2));
const round = (x) => String(Math.round(x * 10) / 10);
/** Business names come from Google Maps: drop control characters, so none can drive the terminal. */
const clean = (x) => String(x ?? "").replace(/[\x00-\x1f\x7f-\x9f]/g, " ");

function table(rows) {
  const cells = rows.map((r) => r.map(clean));
  const widths = cells[0].map((_, i) => Math.max(...cells.map((r) => r[i].length)));
  return cells.map((r) => r.map((c, i) => c.padEnd(widths[i])).join("  ").trimEnd()).join("\n");
}

const placeTable = (found) =>
  table([
    ["CID", "BUSINESS", "CATEGORY", "RATING", "ADDRESS"],
    ...found.map((p) => [p.cid, p.title, p.category ?? "-", p.rating == null ? "-" : `${p.rating} (${p.votes})`, p.address]),
  ]);

/** Text that a spreadsheet would run as a formula gets a leading apostrophe. */
const csv = (rows) =>
  rows.map((r) => r.map((x) => `"${(typeof x === "string" && /^[=+\-@]/.test(x) ? "'" : "") + clean(x).replaceAll('"', '""')}"`).join(",")).join("\n");

async function showScan(io, v, s) {
  if (v.json) return json(io, s);
  if (v.csv) return out(io, (await api(io, "GET", `/scans/${s.id}/csv`, { text: true })).trimEnd());
  out(io, scanText(s, Boolean(io.stdout.isTTY && !io.env.NO_COLOR && io.env.TERM !== "dumb")));
}

function scanText(s, colour) {
  const m = s.metrics;
  const middle = (s.points.length - 1) / 2;
  const cell = (p, i) => {
    const mark = p.state === "queued" ? "?" : p.state === "failed" ? "x" : p.rank == null ? "-" : String(p.rank);
    const text = (i === middle ? `[${mark}]` : `${mark} `).padStart(6);
    if (!colour) return text;
    const shade = p.state !== "done" || p.rank == null ? 90 : p.rank <= 3 ? 32 : p.rank <= 10 ? 33 : 31;
    return `\x1b[${shade}m${text}\x1b[0m`;
  };
  const rows = Array.from({ length: s.n }, (_, r) => s.points.slice(r * s.n, (r + 1) * s.n).map((p, c) => cell(p, r * s.n + c)).join("").trimEnd());
  const has = (test) => s.points.some(test);
  const legend = [
    `[ ] = ${s.place.center ? "centre of the grid" : "the business"}`,
    has((p) => p.state === "done" && p.rank == null) && `- = not in the top ${s.depth}`,
    has((p) => p.state === "queued") && "? = no answer yet",
    has((p) => p.state === "failed") && "x = search failed",
  ].filter(Boolean);
  const facts = [
    ["Top-3 share", m.solv == null ? "no answers yet" : `${round(m.solv)}% (${m.top3} of ${m.done} points)`],
    ["Average rank", !m.done ? "no answers yet" : m.arp == null ? "not found at any point" : `${round(m.arp)} where found (${m.found} of ${m.done} points)`],
    ...m.rivals.slice(0, 3).map((r, i) => [i ? "" : "Wins instead", `${r.title}: top 3 at ${r.n} points, average rank ${round(r.avg)}`]),
    ["Report", `${SITE}/s/${s.id}`],
  ];
  return [
    clean(`${s.place.title}, ${s.place.address}`),
    clean(`"${s.keyword}", ${s.n} x ${s.n} grid, ${s.km} km apart, ${s.createdAt.slice(0, 10)}`),
    "",
    ...rows,
    "",
    `North is up. ${legend.join(", ")}`,
    "",
    table(facts),
    ...(s.status === "done" ? [] : ["", `Still running. Read it again in a minute: pinheat get ${s.id}`]),
  ].join("\n");
}
