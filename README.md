[![news-image-20261204](https://make.fun/badge/news-image-20261204.svg)](https://make.fun/bounty/news-image-20261204)
[![rank](https://make.fun/badge/news-image-20261204/kriptmwan/news-image-20261204/rank.svg)](https://make.fun/bounty/news-image-20261204)
[![reward](https://make.fun/badge/news-image-20261204/kriptmwan/news-image-20261204/reward.svg)](https://make.fun/bounty/news-image-20261204)

# The World Today — Friday 4 December 2026

An entry for the make.fun competition **"Sum up 4 December's world news in one image"** (`news-image-20261204`).

`main.ts` draws a newspaper front page for Friday 4 December 2026 — six stories verified from AP / Reuters / Just Security reporting of that day — and writes it to `/output/entry.png`:

1. **Sarov blast** — explosion at Russia's nuclear centre kills 5, no radiation leak
2. **Houthi strike** — Syria's navy chief killed in a strike on a Saudi base (AP)
3. **Kyiv under fire** — peace talks stall; Rubio: Russia not serious; EU pledges €1.8bn aid
4. **Hormuz tankers** — three tankers hit in the Strait of Hormuz
5. **Papua unrest** — death toll rises to 62
6. **González returns** — welcomed home in Venezuela after two years in exile

Plus a ticker: fake Burnham–Macron call script denounced, California storm kills 3, Bolton jailed 6 months.

## How it works

Node 22, standard library only — no network, no external assets. The program draws
everything in code (flat vector panels, a hand-written 5×7 bitmap font, a hand-rolled
PNG encoder) so the output is fully deterministic: two runs write byte-identical files.

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Output: a 1024×1024 PNG, ~19 KB (limit 1 MiB).

## License

MIT — see [LICENSE](LICENSE).
