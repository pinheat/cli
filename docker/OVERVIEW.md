# PinHeat: Google Maps rank checker for the command line

[PinHeat](https://pinheat.com) runs the same Google Maps search from a grid of points around a business. This image
prints the rank at every point, the share of points in the top 3 and the businesses that win instead.

## Start

1. [Sign up](https://pinheat.com/signup) (100 free points, no card) and create an API key in the dashboard.
2. Put the key in `PINHEAT_API_KEY` without leaving it in your shell history:

   ```
   read -rs PINHEAT_API_KEY && export PINHEAT_API_KEY
   ```

3. Run a scan. It shows the cost and asks before it spends points:

   ```
   docker run --rm -it -e PINHEAT_API_KEY pinheat/pinheat scan "Business name, street, city" --country us --keyword "pizza"
   ```

## Sample output

The business and the ranks are made up.

```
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

## Commands

| Command | What it does | Cost |
| --- | --- | --- |
| `account` | Email and points left | Free |
| `places "<name, city>" --country us` | Finds a business on Google Maps | Free |
| `scan "<name, city>" --country us --keyword "<search>"` | Runs a scan and waits for the result | Grid x grid points: 5 x 5 is 25 |
| `get <scan id>` | Reads a scan, no key needed | Free |
| `scans` | Your 50 newest scans | Free |

In scheduled jobs, leave out `-it` and add `--yes`, which agrees to the cost. `--json` and `--csv` print machine-readable
results to standard output:

```
docker run --rm -e PINHEAT_API_KEY pinheat/pinheat scan "Business name, street, city" --country us --keyword "pizza" --yes --csv > ranks.csv
```

`docker run --rm pinheat/pinheat --help` lists every option and exit code.

## The image

Built from `node:22-alpine` for amd64 and arm64. Runs as a non-root user, stores nothing, and talks only to
`https://pinheat.com`. Tags: `latest` and one per version, for example `0.1.0`.

## Links

- [PinHeat, the Google Maps rank tracker](https://pinheat.com)
- [Pricing: one-time point packs that never expire](https://pinheat.com/pricing)
- [API documentation](https://pinheat.com/docs/api)
- [Free Google Maps rank checker, no signup](https://pinheat.com/free-google-maps-rank-checker)
- [Source code](https://github.com/pinheat/cli)

MIT license. PinHeat is not affiliated with Google.
