# Sky performance benchmark

Start the local static server from the repository root.

```sh
npm run serve
```

Run the benchmark with the checkout's installed Playwright Chromium.

```sh
node tools/benchmark-sky.js > /tmp/duskline-sky-performance.ndjson
```

The first JSON line records the browser, viewport, sampling settings and forecast sequence. Each following line is one scenario in one repeat. The default is three repeats with two seconds per measurement window. Use `--base-url http://127.0.0.1:4173` for a different local server, `--duration-ms 5000 --repeats 5` for more samples or `--headed` to watch the interactions. Run original and changed versions serially on the same machine with the same Chromium build and settings. For a commit that predates the benchmark, serve that commit from a separate directory and point the current benchmark at its server with `--base-url`. Compare each scenario across repeated samples and keep the raw results to see run-to-run spread.

## Scenarios

The benchmark opens the actual Paris detail at a fixed night-time date with full motion. It uses the existing Playwright forecast and alerts fixtures, blocks service workers and prevents unhandled requests from reaching external servers. Chromium uses a 390 × 844 CSS-pixel viewport at device pixel ratio 3.

| Scenario | Workload |
| --- | --- |
| `visible-rain-detail` | Current rain visible during an idle window. |
| `rain-detail-behind-hourly-sheet` | The same detail at the same scroll position with the real hourly sheet open. |
| `heavy-rain-preview-idle` | A heavy rain forecast with active precipitation layers. |
| `heavy-snow-preview-idle` | A heavy snow forecast with active precipitation layers. |
| `clear-night-preview-idle` | A clear-night forecast hour selected through the real preview slider and left idle. |
| `mixed-forecast-preview-scrub` | The preview slider receives a new hour every 100 ms through its normal input handler. It cycles through rain, heavier rain, snow, heavier snow, two clear-night hours and a clear-day hour. The last input commits the selection with a change event. The measurement includes an extra 400 ms for the final transition. |

Each repeat creates a fresh browser context. A 1.8-second warmup lets the sky and view transitions finish before sampling. The scrub preflight visits and checks the expected sky mode for every hour to warm the rendering path. Inputs are scheduled inside the page to keep browser automation round trips outside the scrub workload. This exercises the slider's application behavior after input delivery. Use actual gestures on a device to assess touch handling.

## Reading the measurements

- **`mainThread`** uses Chromium DevTools Protocol deltas with the `threadTicks` time domain. It reports renderer main-thread task time, JavaScript time, style recalculation and layout time, and counts for style recalculations and layouts. Task time includes other main-thread work and can overlap with the narrower timings. Use the recorded `windowMs` and `inputs` to check that you are comparing equivalent work.
- **`cadence`** samples browser `requestAnimationFrame` intervals in a separate window with the same workload. It reports the number of intervals, median, 95th percentile, maximum and count above 25 ms. The 25 ms threshold is a descriptive indicator for a roughly 60 Hz run. Compare repeated samples because operating system scheduling and background work can move individual intervals.

The CDP counters cover the whole document. Opening the hourly sheet changes what the browser renders, so the covered and visible rows show the cost of each screen state. Frame callback intervals describe main-thread cadence. Compositor-only animations can continue with low task time, and steady callbacks do not establish that each image was presented. This benchmark does not quantify compositor or GPU cost, memory bandwidth, energy consumption or battery life. For those questions, collect rendering and energy traces on physical target hardware with the same scene, brightness, thermal state and power settings. Use Safari on physical iOS hardware for Safari-specific acceptance.

## Sky Preview comparison

On macOS arm64 with headless Chromium 151.0.7922.34, three samples per version used the same 30 inputs over three seconds plus the 400 ms release window. The comparison alternated versions in pairs, reversing the order in the middle pair. Both used the updated benchmark with the release event. Values below are medians except the gap count, which sums all three cadence samples.

| Mixed forecast scrub | `a61ac6e` | Reused sky layers and settled card colors |
| --- | ---: | ---: |
| Main-thread task time | 550 ms | 244 ms |
| Script time | 84 ms | 34 ms |
| Style recalculations | 195 | 83 |
| Layouts | 30 | 30 |
| 95th percentile frame interval | 20 ms | 18 ms |
| Intervals above 25 ms | 4 | 0 |

Use these results as a local reference. If style time rises again, check whether changes inside the preview invalidate selectors on the entire document. The detail view and sheet already expose their state through classes.

## WebKit precipitation layers

With full motion, open Sky Preview and inspect the layers inside `#weatherDetail` after the sky settles. At 390 × 844 and DPR 3, the stationary fade should cover 390 × 305 CSS pixels, starting 75 px below the top. Its inner sky should match the original sky's bounds, including the 4 px bleed. Check that the three heavy rain planes or two snow planes move without accumulating paints. Expand the sky and rotate with a strong crosswind. The fade should disappear and the particles should still reach all four corners.

In a local Playwright WebKit 2336 run with iPhone 13 emulation, heavy precipitation at 14 m/s from the west gave these sums of the layer inspector's memory estimates for the detail subtree. The two samples 1.2 seconds apart had unchanged particle paint counts.

| Scene | Before (`690e665`) | Bounded fade and shared sky backing |
| --- | ---: | ---: |
| Heavy rain | 141.8 MB | 114.4 MB |
| Heavy snow | 132.7 MB | 105.4 MB |

The fade used 8.6 MB instead of 23.7 MB and a separate 12.2 MB sky backing was no longer present. These estimates depend on engine, viewport and scale. Measure power, thermal behavior and delivered frame cadence on a physical device separately.

## Dry sky compositing

After switching from rain to a dry hour, inspect the stationary sky and the empty precipitation host. A forced 3D transform on the sky can keep a full-screen backing store allocated. A mask on the empty precipitation host can also allocate a surface. Check the mask returns for reduced-motion rain and the stationary fade returns for full-motion rain.

The following are local WebKit 2336 detail subtree estimates at 390 × 844 and DPR 3. Each scene settled for 1.3 seconds before a 1.8-second sample. The clear night used Paris coordinates at 2026-10-06 21:00 UTC so the star accents were active.

| Scene | Before (`0682612`) | Automatic sky compositing and hidden empty mask |
| --- | ---: | ---: |
| Clear day | 88.7 MB | 71.1 MB |
| Partly cloudy day | 130.5 MB | 112.6 MB |
| Fog | 118.6 MB | 100.3 MB |
| Clear night | 102.8 MB | 84.9 MB |

Paint counts remained stable during these samples. The median animation callback interval was 16 ms in both runs. Check the layer tree alongside the callback interval, since callbacks alone cannot confirm compositor frame delivery.
