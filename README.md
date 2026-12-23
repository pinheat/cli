# pinheat

Check where a business ranks on Google Maps from your terminal. [PinHeat](https://pinheat.com) runs the same Google Maps
search from a grid of points around the business, and this command prints the rank at every point, the share of points
in the top 3 and the businesses that win instead.

## Install

```
npm install -g pinheat
```

Needs Node.js 20 or later. No other dependencies. To run it without installing: `npx pinheat --help`.

## Start in 60 seconds

1. [Sign up](https://pinheat.com/signup). New accounts get 100 free points, enough for four 5 x 5 scans.
2. Create a key on the [API page](https://pinheat.com/dashboard/api) of the dashboard. Keys start with `ph_live_`.
3. Put the key in `PINHEAT_API_KEY`. This way it stays out of your shell history:

   ```
   read -rs PINHEAT_API_KEY && export PINHEAT_API_KEY
   ```

   In PowerShell: `$env:PINHEAT_API_KEY = Read-Host "PinHeat API key"`

4. Run a scan. It shows the cost and asks before it spends anything:

   ```
   pinheat scan "Business name, street, city" --country us --keyword "pizza"
   ```

No account yet? `pinheat get 0c9127aaaa7c5dc9` reads a public 3 x 3 scan without a key, and the
[free Google Maps rank checker](https://pinheat.com/free-google-maps-rank-checker) runs a small scan in the browser
without signup.

## Commands

The output below is sample data: the businesses, ranks and IDs are made up.

### pinheat account

Your email and the points left.

```text
$ pinheat account
Account  you@example.com
Points   1,951
Since    2026-12-07
```

### pinheat places

Finds a business on Google Maps, up to 8 matches. Free, up to 300 lookups a day. `--country` takes a two-letter code
(the United Kingdom is `gb`).

```text
$ pinheat places "Sample Pizza, Springfield" --country us
CID                  BUSINESS      CATEGORY          RATING     ADDRESS
1000000000000000001  Sample Pizza  Pizza restaurant  4.6 (152)  1 Example St, Springfield
1000000000000000002  Sample Pizza  Pizza restaurant  4.6 (152)  99 Example Ave, Springfield
```

### pinheat scan

Finds the business, runs the scan and waits for the result, 1 to 5 minutes.

```text
$ pinheat scan "Sample Pizza, 1 Example St, Springfield" --country us --keyword pizza --yes
Business  Sample Pizza, 1 Example St, Springfield
Search    "pizza"
Cost      5 x 5 grid, 1 km apart = 25 points
Scan 0123456789abcdef started, 25 points spent.
Results take 1 to 5 minutes. Ctrl+C is safe: read them later with pinheat get 0123456789abcdef

Sample Pizza, 1 Example St, Springfield
"pizza", 5 x 5 grid, 1 km apart, 2026-12-18

   14     9     6     8     -
    7     3     2     4    11
    5     2    [1]    2     6
   10     3     2     4     9
    -    12     8     7     -

North is up. [ ] = the business, - = not in the top 100

Top-3 share   28% (7 of 25 points)
Average rank  6.1 where found (22 of 25 points)
Wins instead  Example Slice House: top 3 at 19 points, average rank 1.4
              Demo Trattoria: top 3 at 14 points, average rank 2.1
              Placeholder Pies: top 3 at 11 points, average rank 2.4
Report        https://pinheat.com/s/0123456789abcdef
```

In a terminal, ranks 1 to 3 are green, 4 to 10 yellow and lower ones red. Set `NO_COLOR=1` to turn colour off.

| Option | What it does |
| --- | --- |
| `--country us` | Country of the business. Required |
| `--keyword "pizza"` | The Google Maps search to check. Required |
| `--grid 5` | Points per side: 3, 5, 7, 9, 11, 13 or 15. Default 5 |
| `--spacing 1` | Distance between points in km: 0.5, 1, 2, 3 or 5. Default 1 |
| `--center=33.45,-112.07` | Centre the grid here instead of on the business, for a business that travels to its customers |
| `--cid 1000000000000000002` | Pick one business when several match |
| `--yes` | Spend the points without asking. Required in scripts |
| `--no-wait` | Print the scan id and stop |

If several businesses match, the command lists them and spends nothing. Add the street to the name, or pass the right
`--cid`:

```text
$ pinheat scan "Sample Pizza, Springfield" --country us --keyword pizza --yes
CID                  BUSINESS      CATEGORY          RATING     ADDRESS
1000000000000000001  Sample Pizza  Pizza restaurant  4.6 (152)  1 Example St, Springfield
1000000000000000002  Sample Pizza  Pizza restaurant  4.6 (152)  99 Example Ave, Springfield

pinheat: 2 businesses match, so nothing was spent. Run it again with --cid and the ID of the right one.
```

### pinheat get

Reads a scan by its id or its `pinheat.com/s/` link. Free, and needs no key: anyone with the link can read a scan.

```text
$ pinheat get 0123456789abcdef
Sample Pizza, 1 Example St, Springfield
"pizza", 5 x 5 grid, 1 km apart, 2026-12-18

   14     9     6     8     -
    7     3     2     4    11
    5     2    [1]    2     6
   10     3     2     4     9
    -    12     8     7     -

North is up. [ ] = the business, - = not in the top 100

Top-3 share   28% (7 of 25 points)
Average rank  6.1 where found (22 of 25 points)
Wins instead  Example Slice House: top 3 at 19 points, average rank 1.4
              Demo Trattoria: top 3 at 14 points, average rank 2.1
              Placeholder Pies: top 3 at 11 points, average rank 2.4
Report        https://pinheat.com/s/0123456789abcdef
```

With `--csv` you get one row per grid point:

```text
$ pinheat get 0123456789abcdef --csv
"point","lat","lng","rank","status","top1","top2","top3"
"1","39.8180877","-89.6734","14","done","1. Example Slice House","2. Demo Trattoria","3. Placeholder Pies"
"2","39.8180877","-89.6617","9","done","1. Demo Trattoria","2. Example Slice House","3. Placeholder Pies"
```

### pinheat scans

Your 50 newest scans.

```text
$ pinheat scans
ID                DATE        BUSINESS      KEYWORD         GRID   TOP 3  AVG RANK
0123456789abcdef  2026-12-18  Sample Pizza  pizza           5 x 5  28%    6.1
fedcba9876543210  2026-12-11  Sample Pizza  pizza delivery  7 x 7  12.2%  9.8
```

### pinheat mcp

A local MCP server over stdio, for AI assistants that start a program instead of connecting to a URL. It offers 12
tools, such as finding a business, running a scan and reading the result. Add it to the assistant's MCP settings:

```json
{
  "mcpServers": {
    "pinheat": {
      "command": "npx",
      "args": ["-y", "pinheat", "mcp"],
      "env": { "PINHEAT_API_KEY": "your key" }
    }
  }
}
```

It passes each call to PinHeat's API with your key and contacts no other host. Without a key, the tools that read
prices and shared scans still work. Some tools spend points, so keep your assistant's approval prompt on. If your
assistant can connect to a URL, use the hosted server `https://pinheat.com/api/mcp` instead: both have the same tools,
[listed here](https://pinheat.com/docs/api#mcp).

The server is also [listed on Glama](https://glama.ai/mcp/servers/pinheat/cli), with its quality score:

[![pinheat/cli MCP server](https://glama.ai/mcp/servers/pinheat/cli/badges/score.svg)](https://glama.ai/mcp/servers/pinheat/cli)

## What a scan costs

One point is one Google Maps search from one grid point. A search that fails is refunded.

| Grid | Points | Price, depending on the pack |
| --- | --- | --- |
| 3 x 3 | 9 | $0.03 to $0.04 |
| 5 x 5 | 25 | $0.07 to $0.11 |
| 7 x 7 | 49 | $0.14 to $0.22 |
| 9 x 9 | 81 | $0.23 to $0.36 |
| 11 x 11 | 121 | $0.34 to $0.54 |
| 13 x 13 | 169 | $0.48 to $0.76 |
| 15 x 15 | 225 | $0.64 to $1.01 |

Points come in one-time packs from $9 and never expire. Prices are from December 2026; the
[pricing page](https://pinheat.com/pricing) has the current ones. `places`, `get`, `scans` and `account` cost nothing.

## In scripts

Results go to standard output, everything else to standard error. `--json` prints the API's own JSON, `--csv` works with
`places`, `scan`, `get` and `scans`.

```
pinheat scan "Business name, street, city" --country us --keyword "pizza" --yes --csv > ranks.csv
id=$(pinheat scan "Business name, street, city" --country us --keyword "pizza" --yes --no-wait)
pinheat account --key-stdin < key.txt
```

The key is never a command-line argument, because those end up in shell history and process lists.

| Exit code | Meaning |
| --- | --- |
| 0 | OK |
| 1 | Another error, or you said no to the cost |
| 2 | Wrong usage, or a scan in a script without `--yes` |
| 3 | No API key, or PinHeat refused it |
| 4 | Not enough points. Nothing was spent |
| 5 | Business or scan not found |
| 6 | Several businesses match. Nothing was spent |
| 7 | Daily limit reached |
| 8 | No answer in time. If a scan had started, the message has its id |

## Links

- [PinHeat, the Google Maps rank tracker](https://pinheat.com)
- [Pricing](https://pinheat.com/pricing)
- [API documentation](https://pinheat.com/docs/api)
- [Free Google Maps rank checker](https://pinheat.com/free-google-maps-rank-checker), no signup

Questions: support@pinheat.com. Bugs in this command: [GitHub issues](https://github.com/pinheat/cli/issues).

PinHeat is not affiliated with Google.

## About PinHeat

PinHeat is a Google Maps rank tracker (geo-grid) for agencies and local businesses: https://pinheat.com

- **White-label reports on every account, the free one included.** Your agency's name and logo go on the PDF and PNG of
  any scan and on the live page your client opens, in place of PinHeat's. That page's address stays pinheat.com.
  [White-label reports](https://pinheat.com/white-label-reports)
- **One-time packs, no subscription.** From $9 for 2,000 points, and points never expire. A 7×7 scan costs $0.14 to
  $0.22, depending on the pack. [Pricing](https://pinheat.com/pricing)
- **The same features on every pack:** grids from 3×3 to 15×15, ranks checked to #100, scheduled scans, CSV export,
  share links, API and MCP server.
- **Prospects:** up to 100 businesses in an area, with what each listing lacks, such as a website or reviews.
- **AI answers:** whether ChatGPT, Gemini and Google AI Mode name the business.
- **Free check without signup:** a 3×3 grid, 3 a day. [Free rank checker](https://pinheat.com/free-google-maps-rank-checker)

## License

MIT
