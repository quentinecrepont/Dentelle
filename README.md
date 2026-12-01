# Dentelle

Ribbons of light for website backgrounds.

![Blue Hour: a ribbon of fine light threads twisting slowly on a dark background](docs/blue-hour.gif)

Dentelle draws an animated ribbon of light behind one block of your website (a hero, a section, a footer) or behind the whole page.

It's a small, open-source TypeScript and WebGL2 library. A GLSL shader draws every thread live on the GPU. No video or image to load, and no runtime dependencies.

[Try the playground](https://quentinecrepont.com/dentelle)

|                          |                                    |
| ------------------------ | ---------------------------------- |
| **Version**              | 0.6.0                              |
| **Language**             | TypeScript                         |
| **Renderer**             | WebGL2 / GLSL, with a CSS fallback |
| **Runtime dependencies** | 0                                  |
| **Module format**        | ES modules                         |
| **Weight**               | 16.7 KB gzip                       |

## Why Dentelle

Some websites open on a ribbon of light. A few fine threads, twisting slowly behind the headline.

I wanted that on my own projects, with full control over it: how much it twists, how turbulent it gets, which noise shapes it, how it moves.

The gradient tools I tried couldn't draw it. So I built Dentelle.

You get the shape, the motion, the camera, the lens and the light. The look stays yours.

## About the name

Dentelle is French for lace: fine threads that make a light, open pattern. In French, *c'est de la dentelle* also means delicate, precise work.

The project started as a twilight simulator: a physically based sky, with the sun just below the horizon. Then it became a ribbon of light. For the threads, I had Jolyne in mind, from JoJo's Bizarre Adventure. She can unravel her own body into string.

Its first name was Senja, dusk in Indonesian and Malay. npm turned it down as too close to existing packages, so the ribbon took the name of its threads.

## How I made it

I built Dentelle with Claude Code. I decided what it should do, and how the light should look and move. I chose the range of every setting, tested each one and tuned the presets.

A few of those decisions:

### From a sky to a ribbon

I'm not a physicist. I built a physically based sky anyway. Sunlight scattering through the air, bending near the horizon, a layer of haze.

In a photo taken from a plane at 11 km, a thin red line sits on the horizon. It's a haze layer seen edge-on, lit by a sun that has already set. My sky only drew that line once I added the haze layer.

Then I realized… I was building a sky simulator, not a tool for designers. So I went back to my first idea: the ribbon.

I kept the sky for one preset. Afterglow's 6 colors are sampled from it, from the horizon up to 10° above.

### Turbulence in the lines

My first turbulence warped the finished image. It looked like a cheap filter, with pixelated edges. I threw it out.

A ribbon of light should stay sharp, like vector strokes. Now each thread moves along its own path. The threads stay crisp, however strong the turbulence.

### A real lens

I wanted the blur of a camera lens.

Dentelle finds the nearest and farthest visible parts of the ribbon, and focuses between them. `focus` moves that point. The farther a thread is from it, the blurrier it gets. `aperture` sets how much.

The blur takes the shape of the lens diaphragm. `blades: 2` gives round bokeh. From 3 to 9, it becomes a polygon.

Turning the ribbon toward the camera used to make bright starbursts. Thread segments got smaller than a pixel, and their direction went wild. Dentelle now reads each thread's direction over several pixels, and fades segments that get too small.

### Light that behaves like light

Threads add up like light: where they cross, it gets brighter.

Highlights roll off toward white the way film does, instead of clipping. `response` sets when that starts.

Colors blend in OKLCH. A gradient from blue to pink stays colorful in the middle. Next to a near-gray stop, like white, they blend in OKLab instead, so the hue doesn't sweep through other colors on the way.

The halo around the ribbon first showed faint stripes above the threads. Dentelle now blurs a smoothed copy of the image, and a visual test checks the stripes stay gone.

### Grain without a pattern

Grain is off by default. When you turn it on, it shouldn't draw a pattern.

My first grain did: a faint repeating texture. It came from the random function, and from resizing the grain to fit the screen. Dentelle now draws it at the screen's own resolution, mostly in the midtones, like film.

### One block, one ribbon

The same settings don't look the same on a 16:9 hero and on a thin footer.

Dentelle frames each block like a camera: a 40° vertical view, and never more than 75° across. On a very wide block, the ribbon doesn't stretch.

Backgrounds render at their exact hex value. Give a footer the same color as the page, and you won't see where the block starts. That holds where the browser has float render targets. On the 8-bit fallback, a dark background can come out a few levels lighter.

### Smooth on a phone

A background shouldn't make a website feel slow. Even on an old phone, in a packed train at 8am.

Every ribbon on a page shares one WebGL context. Each one pauses when it leaves the screen, or when the tab is hidden, and gives its GPU memory back until it returns.

A ribbon that doesn't move isn't redrawn. And Dentelle never draws more than 60 frames per second, even on a 120 Hz screen. A background doesn't need more.

With `quality: "auto"`, Dentelle watches its frame times. When frames run late, it lowers its internal resolution and detail. When the device catches up, it goes back to full quality.

It never touches your settings: the ribbon keeps the shape, colors and motion you chose. This logic comes from [Pardigon](https://github.com/quentinecrepont/Pardigon), my film grain library.

## Install

```sh
npm install dentelle
```

## Quick start

With JavaScript:

```js
import { createRibbon } from "dentelle";

const ribbon = createRibbon({
  target: document.querySelector(".hero"), // default: document.body
  preset: "blue-hour",
});
```

The ribbon fills the target and sits behind its content. Dentelle sets `isolation: isolate` on the target, and `position: relative` when the target is static. `destroy()` puts both back.

The canvas goes in as the target's first child. Selectors like `:first-child`, and sibling rules like Tailwind's `space-y-*`, will count it.

For a ribbon behind the whole page, see [On the whole page](#on-the-whole-page).

Set the block's CSS background to the preset's `background` color. Your text then stays readable before the script loads, or if WebGL fails.

With HTML only:

```html
<script type="module" src="https://unpkg.com/dentelle@0.6"></script>

<section data-dentelle="nacreous-cloud">
  <h1>Hello</h1>
</section>
```

Every element with a `data-dentelle` attribute gets a ribbon when the script loads. The value is a preset name or a [short code](#short-codes). An empty attribute uses Blue Hour.

A typo never breaks the page. An invalid value logs a `console.warn` that starts with `dentelle:`, and Dentelle skips that element.

The `@0.6` in the URL keeps your page on 0.6. It still gets fixes, but a 0.7 release can't change it.

With a bundler, you can also `import "dentelle/auto"`, or call `autoInit()` yourself after adding elements to the page.

In a single-page app, call `destroy()` on a ribbon before its block leaves the page, including the ribbons `autoInit()` returns. Each ribbon holds GPU memory until then.

## On the whole page

Leave `target` out, or give it `document.body`, and the ribbon goes behind the whole page. `attachment` chooses what it does when the visitor scrolls:

- `"scroll"`, the default: the ribbon fills the first screen and scrolls away with the content.
- `"fixed"`: the ribbon fills the screen and stays there, with the content scrolling over it.

```js
import { createRibbon } from "dentelle";

createRibbon({ preset: "afterglow", attachment: "fixed" });
```

With HTML only, put `data-dentelle` on `<body>`. A preset name scrolls with the page. For a fixed ribbon, use a short code made with `attachment: "fixed"`. This one is Blue Hour, fixed:

```html
<body data-dentelle="s1.eyJhdHRhY2htZW50IjoiZml4ZWQifQ" style="background-color: #121315">
```

In the [playground](https://quentinecrepont.com/dentelle), pick the Page preview, then Fixed, and export.

In both modes, the ribbon is one screen in size, never the height of the whole page. Dentelle draws it in a layer of its own, the first child of `<body>`, and sets `isolation: isolate` on `<body>` to keep that layer behind the content. The layer follows the screen's size, a phone's toolbar included. A scrolling ribbon pauses once it leaves the screen, like a block's.

Two kinds of page are not handled. A `<body>` with `position: relative` and a margin gets a layer inset by that margin. On a page that scrolls inside `<body>` (`html, body { height: 100% }` with `body { overflow: auto }`), "scroll" behaves like "fixed".

`update({ attachment: "fixed" })` switches modes. `update({ preset })` sets `attachment` back to "scroll" like every setting of the preset, so pass `attachment` again to keep a fixed background. `destroy()` removes the layer and puts `<body>` back as it was.

Give `<body>` the ribbon's `background` color too. With `"scroll"`, it's what the visitor sees below the first screen.

On a block, `attachment` has no effect.

## Presets

Dentelle has 3 starting points:

| Preset                | Look                                                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `blue-hour` (default) | A thin blue and white ribbon, twisting on a near-black background.                                                      |
| `nacreous-cloud`      | A wide, tilted ribbon with an iridescent sheen, on a light background.                                                  |
| `afterglow`           | Dense, slow, horizontal threads with colors sampled from a physically based sky simulation, on a deep night background. |

Pick one with `preset`, then change any setting on top of it:

```js
import { createRibbon } from "dentelle";

createRibbon({
  target: document.querySelector(".hero"),
  preset: "afterglow",
  speed: 0.05,
});
```

`ribbonPresets` gives you the full settings of each preset.

## Options

Numbers outside their range are clamped. Any other invalid value throws a `TypeError` before Dentelle touches the page: a color that isn't hex, an unknown preset or name, a `NaN`, or a `target` that isn't an element. That last one catches a `querySelector` that found nothing, instead of quietly covering the whole page.

Defaults are Blue Hour's. Thread thickness and blur sizes are in CSS pixels. Shape lengths are relative to half the block's height, and `ribbonLength` to its width. Angles are in degrees.

### Creation

| Option                 | Type                                    | Default         | Description                                                                                                                                                                                    |
| ---------------------- | --------------------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `target`               | `HTMLElement`                           | `document.body` | The block that receives the ribbon.                                                                                                                                                            |
| `attachment`           | `"scroll"`, `"fixed"`                   | `"scroll"`      | For a ribbon on the whole page. `scroll` fills the first screen and scrolls away with the content, `fixed` stays behind it. No effect on a block. See [On the whole page](#on-the-whole-page). |
| `preset`               | name or short code                      | `"blue-hour"`   | Starting settings.                                                                                                                                                                             |
| `quality`              | `"auto"`, `"high"`, `"medium"`, `"low"` | `"auto"`        | See [Performance](#performance).                                                                                                                                                               |
| `respectReducedMotion` | `boolean`                               | `true`          | Shows a still image when the visitor asks for less motion.                                                                                                                                     |

### Shape

| Option           | Range                                            | Default    | Description                                                                                            |
| ---------------- | ------------------------------------------------ | ---------- | ------------------------------------------------------------------------------------------------------ |
| `threads`        | 1 to 200 (integer)                               | 56         | Number of threads.                                                                                     |
| `lineWidth`      | 0.5 to 6                                         | 1.1        | Thread thickness, in CSS pixels.                                                                       |
| `width`          | 0 to 0.8                                         | 0.2        | How far the threads spread apart.                                                                      |
| `amplitude`      | 0 to 0.8                                         | 0.2        | Height of the waves.                                                                                   |
| `noiseSize`      | 0.2 to 4                                         | 1.2        | Length of the waves. Larger is longer and calmer.                                                      |
| `noiseDetail`    | 1 to 5 (integer)                                 | 3          | Layers of noise. More layers add finer wobbles.                                                        |
| `noiseType`      | `"perlin"`, `"simplex"`, `"value"`, `"cellular"` | `"perlin"` | Character of the waves.                                                                                |
| `twist`          | 0 to 3                                           | 1.1        | How much the ribbon twists on itself.                                                                  |
| `turbulence`     | 0 to 1.5                                         | 0.08       | Small irregularities along each thread.                                                                |
| `turbulenceSize` | 0.2 to 4                                         | 1          | Size of those irregularities.                                                                          |
| `curvature`      | -1 to 1                                          | 0          | Bends the ribbon into an arc, like a horizon seen from high up. Negative values bend it the other way. |
| `ribbonLength`   | 0.3 to 3                                         | 3          | How long the ribbon is, in block widths at `distance` 1: shorter brings its ends into view.            |
| `endFade`        | 0 to 1                                           | 0.24       | How gradually each end dissolves, as a share of each half of the ribbon.                               |

### Motion

| Option   | Range                           | Default    | Description                                                                                                          |
| -------- | ------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------- |
| `speed`  | -1 to 1                         | 0.2        | Animation speed. Negative runs it backwards. 0 stops the ribbon, but grain and iridescence keep moving on their own. |
| `motion` | `"slide"`, `"evolve"`, `"both"` | `"evolve"` | `slide` carries the ribbon sideways. `evolve` changes its shape in place.                                            |

### Camera

| Option     | Range        | Default | Description                                                 |
| ---------- | ------------ | ------- | ----------------------------------------------------------- |
| `tilt`     | -85 to 85    | 0       | Tilts the ribbon toward you or away from you.               |
| `turn`     | -80 to 80    | 0       | Turns the ribbon around the vertical axis.                  |
| `roll`     | -45 to 45    | 0       | Rotates the view.                                           |
| `distance` | 0.3 to 2.5   | 1       | Distance from the ribbon.                                   |
| `height`   | 0.15 to 0.85 | 0.62    | Vertical position in the block: 0 is the top, 1 the bottom. |

### Lens

| Option          | Range            | Default | Description                                                                            |
| --------------- | ---------------- | ------- | -------------------------------------------------------------------------------------- |
| `aperture`      | 0 to 1           | 0.15    | Strength of the out-of-focus blur. 0 keeps everything sharp.                           |
| `focus`         | -1 to 1          | 0       | Where the focus sits: -1 on the nearest visible part of the ribbon, 1 on the farthest. |
| `focusRange`    | 0 to 1           | 0       | How much of the ribbon stays in focus: 0 is a single plane, 1 the whole ribbon.        |
| `blades`        | 2 to 9 (integer) | 2       | Shape of the blur: 2 is round, 3 to 9 is a polygon with that many sides.               |
| `bladeRotation` | 0 to 60          | 0       | Rotates the polygon.                                                                   |

### Color and light

| Option        | Range                | Default                  | Description                                                                                                        |
| ------------- | -------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `background`  | hex color            | `"#121315"`              | Background color, `#rgb` or `#rrggbb`.                                                                             |
| `colorStops`  | 2 to 6 hex colors    | `["#86a6dc", "#ffffff"]` | Colors along the ribbon, blended in OKLCH, or in OKLab next to a near-gray stop.                                   |
| `palette`     | `"custom"`           | `"custom"`               | Reserved for a later version. Use `colorStops`.                                                                    |
| `iridescence` | 0 to 1               | 0                        | Mixes in a rainbow sheen that shifts along the ribbon and across its threads.                                      |
| `colorMix`    | 0 to 1               | 0                        | Mixes the colors from one thread to the next: at 1, each thread takes its own color at a random place in `colorStops`.|
| `intensity`   | 0.1 to 3             | 1                        | Brightness of the threads.                                                                                         |
| `glow`        | 0 to 2               | 0.7                      | Strength of the halo around the ribbon.                                                                            |
| `response`    | `"soft"`, `"punchy"` | `"punchy"`               | When highlights start rolling off toward white. `soft` starts earlier. `punchy` starts later and keeps more color. |

### Blur and grain

| Option       | Range                             | Default  | Description                                          |
| ------------ | --------------------------------- | -------- | ---------------------------------------------------- |
| `blur`       | `"none"`, `"gaussian"`, `"bokeh"` | `"none"` | Blurs the whole image, on top of the lens.           |
| `blurRadius` | 0 to 150                          | 14       | Blur size, in CSS pixels.                            |
| `bokehBoost` | 0 to 1                            | 0.6      | With `bokeh`, makes bright spots stand out as discs. |
| `grain`      | 0 to 1                            | 0        | Film grain strength.                                 |
| `grainSize`  | 1 to 4                            | 1.3      | Grain size, in CSS pixels.                           |

## Methods

`createRibbon()` returns a ribbon you can change, pause or remove:

```js
import { createRibbon } from "dentelle";

const ribbon = createRibbon({ target: document.querySelector(".hero") });

ribbon.update({ preset: "nacreous-cloud", speed: 0.3 });
ribbon.pause();
ribbon.play();
console.log(ribbon.getMetrics()); // { fps: 60, qualityLevel: 0, renderer: "webgl2" }
ribbon.destroy();
```

| Member               | Description                                                                                                                                                       |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `target`             | The block the ribbon lives in.                                                                                                                                    |
| `update(options)`    | Changes settings. The others keep their value. With `preset`, Dentelle starts again from that preset, then applies the other options. `quality` can change here too. |
| `play()` / `pause()` | Resumes or stops the animation. A paused ribbon keeps its last image.                                                                                             |
| `destroy()`          | Removes the canvas, or the page's layer, and puts back the styles Dentelle changed. After `destroy()`, `autoInit()` can set the element up again.                    |
| `getSettings()`      | The settings in use, as a frozen object. Change them with `update()`.                                                                                             |
| `getMetrics()`       | `{ fps, qualityLevel, renderer }`. `renderer` is `"webgl2"` or `"css"`.                                                                                           |

`isWebGL2Supported()` tells you whether the browser can draw ribbons.

## Short codes

A short code holds all of a ribbon's settings in one line of text. It starts with `s1.`. Use it as the `preset` option, or as a `data-dentelle` value.

The [playground](https://quentinecrepont.com/dentelle) writes them for you. Tune a ribbon, then export it as a short code, a link, HTML, npm, JSON, or a text to paste into Claude Code. It also opens a settings JSON file, so you can tune it again.

```js
import {
  createRibbon,
  encodeSettings,
  decodeSettings,
  ribbonPresets,
} from "dentelle";

const code = encodeSettings({ ...ribbonPresets["blue-hour"], threads: 90 });
// "s1.eyJ0aHJlYWRzIjo5MH0": only the differences from Blue Hour are stored.

createRibbon({ target: document.querySelector(".hero"), preset: code });
decodeSettings(code); // { threads: 90 }
```

```html
<section data-dentelle="s1.eyJ0aHJlYWRzIjo5MH0"></section>
```

An invalid code throws `dentelle: invalid code`.

A code keeps its meaning across releases. `s1.` codes are always read against Blue Hour as it is in 0.1, even if a later version tunes Blue Hour.

A code that uses options added in 0.2 (`ribbonLength`, `endFade`, `focusRange`) needs 0.2 or later, since 0.1 ignores them. In the same way, a code that uses `colorMix`, added in 0.3, needs 0.3 or later, and one that uses `attachment`, added in 0.5, needs 0.5 or later. An older code reads the same in a later release: the added options take their defaults.

## Accessibility

**Reduced motion.** When a visitor has reduced motion turned on, they see one still image. If they turn it off while the page is open, the ribbon starts moving again. Set `respectReducedMotion: false` to ignore the preference.

**Fallback.** Without WebGL2, the block gets a CSS gradient made from your `background` and `colorStops`. Same if the GPU context fails. Nothing throws, and `getMetrics().renderer` says `"css"`.

**Contrast.** The ribbon is decoration: its canvas is hidden from screen readers. Check that your text stays readable on top of it.

## Performance

With `quality: "auto"`, the default, Dentelle measures its frames one second at a time. When they run late, it steps down a level. When one second runs very late, it doesn't wait for a second one, and from level 0 it goes straight to level 2. When they stay smooth, it steps back up.

Sometimes the slowdown doesn't come from Dentelle: a busy page, or a phone in battery saving mode. Before stepping down, Dentelle checks that a lower level actually helps. If it doesn't, it keeps the current quality.

When a level runs late again right after Dentelle stepped back up to it, before it has held 5 smooth seconds, Dentelle goes back down after one late second, without that check: the level below was smooth a moment ago. Then it waits longer each time before it tries that level again: 10 smooth seconds instead of 5, then 20, 40, and at most a minute. It always tries again, so the quality comes back if the device gets faster.

Dentelle draws at most about 60 frames per second, even on a 120 or 144 Hz screen.

| Level | Output              | Internal resolution | Lens, halo and blur | Lens samples | Segments per thread |
| ----- | ------------------- | ------------------- | ------------------- | ------------ | ------------------- |
| 0     | screen              | up to 1.5x          | full resolution     | 80           | 720                 |
| 1     | screen              | up to 1.25x         | full resolution     | 64           | 600                 |
| 2     | screen              | 1x                  | half resolution     | 48           | 480                 |
| 3     | screen, at most 2x  | 0.85x               | half resolution     | 32           | 360                 |

The resolution never goes above the screen's own. `"high"` stays on level 0, `"medium"` on level 2 and `"low"` on level 3. `getMetrics().qualityLevel` tells you the level in use.

Weight of the 0.6.0 build, gzip:

| Entry                          | Gzip                     |
| ------------------------------ | ------------------------ |
| `dentelle`                     | 16.7 KB                  |
| `dentelle/auto`, in a bundler  | 16.9 KB, with `dentelle` |
| Script tag (`dist/auto.js`)    | 16.4 KB                  |

That's the budget: a later version that grows more than 10% has to say why.

The script tag loads one file with no imports, so it also works when a CDN serves it or you copy it alone to your site. In a bundler, `dentelle/auto` runs on the same code as `dentelle`: a page that uses both loads Dentelle once.

## Browser support

Dentelle needs WebGL2, which current versions of Chrome, Edge, Firefox and Safari have, on desktop and mobile. So far, I've tested it in Chrome on a PC, and on an iPhone.

It uses float render targets when the browser has them (`EXT_color_buffer_float`), and 8-bit ones otherwise. Without WebGL2, you get the CSS fallback.

## Next steps

- **Physical Sky**: a live palette computed from the sun's position, with the same sky simulation as Afterglow.

## Local development

Use Node.js 20.19 or a later 20.x release, or Node.js 22.12 or newer.

```sh
npm install
npm test
npm pack --dry-run
```

The visual tests run in Chrome:

```sh
CHROME_PATH="/path/to/chrome" npm run test:visual
```

The playground lives in `playground/`. To run it on your machine:

```sh
npm run playground
```

It builds the library, copies it next to the page as `playground/dentelle.js`, then prints the address to open. The page loads its files from `/dentelle/`, so host the folder at that path, with `playground/dentelle.js` in it.

Its checks run in Chrome too:

```sh
CHROME_PATH="/path/to/chrome" npm run test:playground
```

## License

The Dentelle library source code is available under the MIT License. The Dentelle name, branding and demo-site assets are not covered by this license.
