import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { run } from "../run.js";
import { ID, KEY, SAMPLE, scanOf, startApi } from "./fake-api.js";

let api;
before(async () => (api = await startApi()));
after(() => api.close());
beforeEach(() => Object.assign(api, { requests: [], override: () => undefined, started: false }));

const ONE = "Sample Pizza, 1 Example St, Springfield";
const SCAN = ["scan", ONE, "--country", "us", "--keyword", "pizza"];
const posts = () => api.requests.filter((r) => r.route === "POST /scans");

/** Runs the CLI in this process against the fake API. `tty` makes the streams terminals, `input` is typed or piped in. */
async function cli(args, { env = {}, tty = false, input } = {}) {
  const r = { stdout: "", stderr: "", all: "" };
  const sink = (name) => Object.assign(new EventEmitter(), { isTTY: tty, write: (s) => ((r[name] += s), (r.all += s), true) });
  const stdin = Object.assign(new PassThrough(), { isTTY: tty });
  if (input !== undefined) stdin.end(input);
  const io = {
    stdin, stdout: sink("stdout"), stderr: sink("stderr"),
    env: { PINHEAT_API_KEY: KEY, PINHEAT_API_URL: api.url, PINHEAT_POLL_MS: "5", PINHEAT_TIMEOUT_MS: "2000", ...env },
  };
  r.code = await run(args, io);
  return r;
}

test("no key, a malformed key and a refused key all exit 3 and never show the key", async () => {
  const none = await cli(["account"], { env: { PINHEAT_API_KEY: "" } });
  assert.equal(none.code, 3);
  assert.match(none.stderr, /PINHEAT_API_KEY/);
  const bad = await cli(["account"], { env: { PINHEAT_API_KEY: "ph_live_abc\nsecret" } });
  assert.equal(bad.code, 3);
  assert.doesNotMatch(bad.all, /abc|secret/);
  assert.equal(api.requests.length, 0);
  const refused = await cli(["account"], { env: { PINHEAT_API_KEY: "ph_live_wrong" } });
  assert.equal(refused.code, 3);
  assert.match(refused.stderr, /not valid/);
  assert.doesNotMatch(refused.all, /wrong/);
});

test("a key typed as an argument is refused and not repeated", async () => {
  for (const args of [["account", KEY], ["account", `--key=${KEY}`], [KEY]]) {
    const r = await cli(args);
    assert.equal(r.code, 2);
    assert.ok(!r.all.includes(KEY));
  }
});

test("the key can be piped in", async () => {
  const r = await cli(["account", "--key-stdin"], { env: { PINHEAT_API_KEY: "" }, input: `${KEY}\n` });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /1,951/);
});

test("places: needs a country, passes --json and --csv, finds nothing politely", async () => {
  assert.equal((await cli(["places", "Sample Pizza, Springfield"])).code, 2);
  const args = ["places", "Sample Pizza, Springfield", "--country", "us"];
  assert.equal(JSON.parse((await cli([...args, "--json"])).stdout).places.length, 2);
  assert.deepEqual(api.requests[0].body, { query: "Sample Pizza, Springfield", country: "US" });
  assert.match((await cli([...args, "--csv"])).stdout, /^"cid","title".*\n"1000000000000000001","Sample Pizza"/);
  assert.equal((await cli(["places", "Nobody, Nowhere", "--country", "us"])).code, 5);
});

test("scan --yes: one paid request with the place unchanged, waits, prints the grid", async () => {
  const r = await cli([...SCAN, "--yes", "--spacing", "0.5", "--center=39.9,-89.7"]);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(posts().map((p) => p.body), [{ place: SAMPLE, keyword: "pizza", grid: 5, spacing_km: 0.5, center: { lat: 39.9, lng: -89.7 } }]);
  assert.equal(api.requests.filter((q) => q.route === `GET /scans/${ID}`).length, 2);
  assert.match(r.stderr, /5 x 5 grid, 0.5 km apart = 25 points/);
  assert.match(r.stdout, /\n +5 +2 +\[1\] +2 +6\n/);
  assert.match(r.stdout, /Top-3 share +28% \(7 of 25 points\)/);
  assert.match(r.stdout, /Average rank +6\.1 where found \(22 of 25 points\)/);
  assert.doesNotMatch(r.stdout, /\x1b/);
});

test("scan spends nothing without consent", async () => {
  const piped = await cli(SCAN);
  assert.equal(piped.code, 2);
  assert.match(piped.stderr, /costs 25 points.*--yes/);
  assert.equal(api.requests.length, 0);
  for (const input of ["n\n", "\n", ""]) {
    const r = await cli(SCAN, { tty: true, input });
    assert.equal(r.code, 1);
    assert.match(r.stderr, /25 points\? \[y\/N\].*Cancelled/s);
  }
  assert.equal(posts().length, 0);
  assert.equal((await cli(SCAN, { tty: true, input: "y\n" })).code, 0);
  assert.equal(posts().length, 1);
});

test("several matches: lists them and spends nothing, --cid picks one", async () => {
  const args = ["scan", "Sample Pizza, Springfield", "--country", "us", "--keyword", "pizza", "--yes"];
  const r = await cli(args);
  assert.equal(r.code, 6);
  assert.match(r.stderr, /99 Example Ave/);
  assert.equal((await cli([...args, "--cid", "999"])).code, 5);
  assert.equal(posts().length, 0);
  assert.equal((await cli([...args, "--cid", "1000000000000000002"])).code, 0);
  assert.equal(posts()[0].body.place.address, "99 Example Ave, Springfield");
});

test("wrong scan options are refused before any request", async () => {
  for (const extra of [["--grid", "4"], ["--spacing", "4"], ["--center", "here"], ["--grids", "5"], ["--no-wait", "--csv"], ["--json", "--csv"], ["second"]])
    assert.equal((await cli([...SCAN, "--yes", ...extra])).code, 2, extra.join(" "));
  assert.equal((await cli(["account", "--grid", "5"])).code, 2);
  assert.equal((await cli(["places", "Sample", "Pizza", "--country", "us"])).code, 2);
  assert.equal(api.requests.length, 0);
});

test("--no-wait prints only the id on stdout", async () => {
  const r = await cli([...SCAN, "--yes", "--no-wait"]);
  assert.equal(r.stdout, `${ID}\n`);
  assert.equal(JSON.parse((await cli([...SCAN, "--yes", "--no-wait", "--json"])).stdout).cost, 25);
});

test("API errors map to exit codes", async () => {
  const on = (route, answer) => (api.override = (q) => (q.route === route ? answer : undefined));
  on("POST /scans", [402, { error: "This scan needs 25 points. Top up to run it." }]);
  const poor = await cli([...SCAN, "--yes"]);
  assert.equal(poor.code, 4);
  assert.match(poor.stderr, /needs 25 points.*Nothing was spent.*pricing/);
  on("POST /places", [429, { error: "That is a lot of business lookups today. Try again tomorrow." }]);
  assert.equal((await cli([...SCAN, "--yes"])).code, 7);
  assert.equal((await cli(["get", "aaaaaaaaaaaaaaaa"])).code, 5);
  assert.equal((await cli(["get", "nonsense"])).code, 2);
  on("GET /account", "hang");
  const slow = await cli(["account"], { env: { PINHEAT_TIMEOUT_MS: "50" } });
  assert.equal(slow.code, 8);
  assert.match(slow.stderr, /did not answer within/);
  assert.equal((await cli(["account"], { env: { PINHEAT_API_URL: "http://127.0.0.1:1" } })).code, 8);
  on("GET /account", [200, "<html>"]);
  assert.equal((await cli(["account"])).code, 1);
});

test("a lost answer to a paid request is not retried and says to check first", async () => {
  for (const [answer, code] of [["hang", 8], [[502, "<html>"], 1]]) {
    api.requests = [];
    api.override = (q) => (q.route === "POST /scans" ? answer : undefined);
    const r = await cli([...SCAN, "--yes"], { env: { PINHEAT_TIMEOUT_MS: "200" } });
    assert.equal(r.code, code);
    assert.match(r.stderr, /may have started: check `pinheat scans`/);
    assert.equal(posts().length, 1);
  }
});

test("waiting survives a failed read and gives up with the scan id", async () => {
  let reads = 0;
  api.override = (q) => (q.route.startsWith("GET /scans/") && reads++ === 0 ? [502, { error: "busy" }] : undefined);
  assert.equal((await cli([...SCAN, "--yes"])).code, 0);
  api.override = (q) => (q.route.startsWith("GET /scans/") ? [200, scanOf(12)] : undefined);
  const r = await cli([...SCAN, "--yes"], { env: { PINHEAT_MAX_WAIT_MS: "20" } });
  assert.equal(r.code, 8);
  assert.match(r.stderr, new RegExp(`pinheat get ${ID}`));
});

test("get: no key sent, takes a link, shows a scan that is still running", async () => {
  const link = `https://pinheat.com/s/${ID}/`;
  assert.equal((await cli(["get", link], { env: { PINHEAT_API_KEY: "" } })).code, 0);
  assert.match((await cli(["get", link, "--csv"])).stdout, /^"point","lat"/);
  assert.equal(JSON.parse((await cli(["get", link, "--json"])).stdout).metrics.top3, 7);
  assert.ok(api.requests.every((q) => q.auth === undefined));
  api.override = () => [200, scanOf(0)];
  const r = await cli(["get", ID]);
  assert.match(r.stdout, /no answers yet/);
  assert.match(r.stdout, /Still running/);
});

test("colour only on a terminal, and names can't send escape codes", async () => {
  assert.match((await cli(["get", ID], { tty: true })).stdout, /\x1b\[32m +\[1\]\x1b\[0m/);
  assert.doesNotMatch((await cli(["get", ID], { tty: true, env: { NO_COLOR: "1" } })).stdout, /\x1b/);
  api.override = () => [200, scanOf(25, { place: { ...SAMPLE, title: "Evil\x1b]0;title\x07 Pizza" } })];
  assert.doesNotMatch((await cli(["get", ID])).stdout, /[\x1b\x07]/);
});

test("CSV text that looks like a formula is defused", async () => {
  api.override = () => [200, { places: [{ ...SAMPLE, title: '=1+1 "x"' }] }];
  assert.match((await cli(["places", ONE, "--country", "us", "--csv"])).stdout, /"'=1\+1 ""x"""/);
});

test("the installed command works through npm's symlink", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pinheat-"));
  const bin = join(dir, "pinheat");
  symlinkSync(fileURLToPath(new URL("../cli.js", import.meta.url)), bin);
  const exec = (...args) => new Promise((done) => execFile(bin, args, { env: { PATH: process.env.PATH } }, (e, stdout, stderr) => done({ code: e?.code ?? 0, stdout, stderr })));
  const [version, help, account] = await Promise.all([exec("--version"), exec("--help"), exec("account")]);
  rmSync(dir, { recursive: true });
  assert.equal(version.stdout.trim(), JSON.parse(readFileSync(new URL("../package.json", import.meta.url))).version);
  assert.match(help.stdout, /pinheat scan/);
  assert.equal(account.code, 3);
});

// Every block in the README that starts with "$ pinheat" is run against the fake API and must match word for word.
test("the README examples are real output", async () => {
  const blocks = [...readFileSync(new URL("../README.md", import.meta.url), "utf8").matchAll(/```text\n\$ pinheat (.+)\n([\s\S]*?)```/g)];
  assert.ok(blocks.length >= 5);
  for (const [, command, expected] of blocks) {
    const args = [...command.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
    api.started = false;
    assert.equal((await cli(args)).all.trim(), expected.trim(), command);
  }
});

test("mcp: forwards each line with the key, answers on one line, stays quiet for notifications", async () => {
  api.override = ({ route, body }) =>
    route !== "POST /api/mcp" ? undefined
    : body.id === undefined ? [202, ""]
    : [200, JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { echo: body.method } }, null, 2)];
  const lines = [{ id: 1, method: "initialize" }, { method: "notifications/initialized" }, { id: "b", method: "tools/list" }];
  const r = await cli(["mcp"], { input: lines.map((l) => `${JSON.stringify({ jsonrpc: "2.0", ...l })}\n`).join("") });
  assert.equal(r.code, 0);
  assert.equal(r.stderr, "");
  const answers = r.stdout.trimEnd().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(answers.map((a) => [a.id, a.result.echo]).sort(), [[1, "initialize"], ["b", "tools/list"]]);
  assert.deepEqual(api.requests.map((q) => q.auth), Array(3).fill(`Bearer ${KEY}`));
});

test("mcp: every failure is an answer, and a missing key is explained to the assistant", async () => {
  const ask = async (line, env) => JSON.parse((await cli(["mcp"], { env, input: `${line}\n` })).stdout);
  const call = '{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"get_account","arguments":{}}}';
  const list = '{"jsonrpc":"2.0","id":8,"method":"tools/list"}';
  const noKey = await ask(call, { PINHEAT_API_KEY: "" });
  assert.equal(api.requests[0].auth, undefined);
  assert.deepEqual([noKey.id, noKey.result.isError], [7, true]);
  assert.match(noKey.result.content[0].text, /PINHEAT_API_KEY/);
  assert.equal((await ask("{oops")).error.code, -32700);
  api.override = () => "hang";
  const lost = await ask(call, { PINHEAT_TIMEOUT_MS: "50" });
  assert.equal(lost.result.isError, true);
  assert.match(lost.result.content[0].text, /before you repeat it/);
  assert.equal(api.requests.filter((q) => q.route === "POST /api/mcp").length, 2, "a lost answer is never retried");
  api.override = () => [502, "<html>bad gateway</html>"];
  assert.match((await ask(list)).error.message, /HTTP 502/);
  api.override = () => "hang";
  assert.match((await ask(list, { PINHEAT_TIMEOUT_MS: "50" })).error.message, /in time/);
  assert.match((await ask(list, { PINHEAT_API_URL: "http://127.0.0.1:1" })).error.message, /Could not reach/);
  assert.equal((await cli(["mcp"], { env: { PINHEAT_API_KEY: "wrong" }, input: "" })).code, 3);
});
