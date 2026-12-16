# Trading desk

A free, in-browser crypto scanner and trading desk. Open the site and press **Free live scan**. It reads public Binance, Bybit and OKX data straight from your browser, so it costs nothing per scan.

- `index.html`: the whole site (engine inlined).
- `engine.js`: the scanner engine on its own (also runs in Node).
- `run-engine.js`: Node runner, `node run-engine.js BTC SOL --json out.json`.

Not financial advice. Scans are a checklist aid, not trade signals.
