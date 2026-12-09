# vis: chart prototyping sandbox

A Python notebook for trying out chart ideas on real FIT data with [Altair](https://altair-viz.github.io/) before porting them to the extension. Altair produces Vega-Lite, the same grammar the extension's **Chart** tab renders, so a spec that works here carries over almost directly.

The production chart is built in TypeScript in [`src/core/chartSpec.ts`](../src/core/chartSpec.ts); nothing in this folder ships with the extension.

## Use

Requires [uv](https://docs.astral.sh/uv/).

```sh
cd vis
uv sync
uv run --with jupyterlab jupyter lab vis/main.ipynb   # or open vis/main.ipynb in VS Code and pick the .venv kernel
```

The notebook decodes `test/fixtures/TRACKR_Fenix7Pro_Race.fit` in memory with [fit2parquets](https://pypi.org/project/fit2parquets/) into [polars](https://pola.rs/) data frames. The notebook reads its Altair theme from `vis/theme.json` and writes the resulting Vega-Lite spec to `vis/chart.json`.
