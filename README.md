# Lodestone — a tactile ASMR playground

A calm, browser-based toy bench for playing with **iron filings** and **goo**. No build step, no dependencies, no tracking — just static files that run on GitHub Pages.

> **Live site:** <https://techotron.github.io/asmr-sim/>

## What can you do?

### Iron filings
- **Brush the dust** with eight tools: Feather, Wide Comb, Stylus, Paddle, Whisk, Air Puff, Sieve and Pinch.
- **Electromagnets:** two copper-coil electromagnets sit on the bench. Click a coil (or its label) to switch it on or off, drag it to move it, rotate it in the Material panel, adjust its field strength, add up to four coils, or remove one.
- When a coil is live, filings line up with the magnetic field, drift up the field gradient and pile into bristly collars around the coil body. Switch the coil off and the pattern freezes where it was.
- **Eight metal finishes:** Graphite, Onyx, Steel, Silver, Copper, Brass, Rose gold and Cobalt.

### Goo
- **Play with nine tools:** Finger, Spreader, Fork, Dropper, Whisk, Roller, Scraper, Bubble Wand and Glitter.
- **Ten goo colours** (Lagoon, Matcha, Lemon, Tangerine, Cherry, Strawberry, Lavender, Blue rasp, Cocoa, Pearl). Picking a colour tints the existing puddle and changes what the Dropper adds.
- **Four surface finishes:** Gloss, Matte, Pearl and Glitter.
- **Viscosity slider** from runny to thick.
- Hold the Dropper, Whisk, Bubble Wand or Glitter for a steady stream of drips, swirls, bubbles or sparkles.

### Everywhere
- Dark and light themes (follows your system theme by default; toggle with the switch or press `T`).
- `R` resets the active bench (new dusting / fresh puddle) without losing your tool or settings. The Reset button does the same.
- Your theme, mode, tool, brush size, finish, colour, texture and viscosity are remembered in `localStorage`.
- Deep links: add `?theme=dark` or `?theme=light` and/or `?mode=iron` or `?mode=goo` to the URL to open a specific view, e.g. [`?theme=dark&mode=goo`](https://techotron.github.io/asmr-sim/?theme=dark&mode=goo).
- Responsive layout: a three-column desktop bench, a stacked tablet/mobile bench with touch support, and reduced-motion support.

## How to run locally

The site is plain HTML/CSS/JS with ES modules, so serve the folder with any static server:

```bash
# from the repository root
python3 -m http.server 8080
# then open http://localhost:8080
```

Any static server works (`npx serve`, `php -S`, VS Code Live Server, etc.). Opening `index.html` directly from disk will not work in most browsers because ES modules need HTTP.

## Deploying to GitHub Pages

A workflow is included at [`.github/workflows/pages.yml`](.github/workflows/pages.yml).

**One-time setup (repo admin):**

1. Open **Settings → Pages** at <https://github.com/techotron/asmr-sim/settings/pages>.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.

GitHub does not let the workflow's default `GITHUB_TOKEN` create the Pages site, so this single click cannot be automated — until it is done, the workflow stops with an "Enable GitHub Pages first" message.

**After that:**

- Re-run the workflow from the **Actions** tab → **Deploy to GitHub Pages** → **Run workflow** (or just push to `main`).
- The site is published at <https://techotron.github.io/asmr-sim/>.
- Every later push to `main` redeploys automatically.

The workflow uploads the repository root as the Pages artifact. All asset URLs are relative, so the site works at the `/asmr-sim/` project path without any configuration. `.nojekyll` is included so GitHub Pages serves every file as-is.

## Project layout

```text
.
├── index.html                  Page shell, inline SVG icons, early theme script
├── styles.css                  Themes, layout, components, responsive rules
├── js/
│   ├── app.js                  UI state, panels, pointer input, animation loop
│   ├── data.js                 Tools, metal finishes, goo colours, textures
│   ├── icons.js                Hand-drawn line icon set
│   ├── iron.js                 Iron filings physics + magnet rendering
│   ├── goo.js                  Viscous fluid solver + goo renderer
│   └── util.js                 Shared maths/colour helpers
├── assets/
│   ├── favicon.svg
│   └── fonts/                  Self-hosted latin subsets (OFL fonts)
└── .github/workflows/pages.yml GitHub Pages deployment
```

## How it works

### Iron filings (`js/iron.js`)
- Each filing is a tiny dipole with a position, velocity, orientation, length and susceptibility.
- The electromagnets are modelled as bar magnets (a north and south pole). The field at any point is the superposition of softened inverse-square pole fields.
- Filings align with the local field direction and accelerate along the gradient of field magnitude, while high drag and short-range repulsion keep them on the paper.
- Repulsion is weaker along a filing's own axis, which encourages dust to stack into chains and spikes instead of collapsing into a blob.
- Coil bodies are solid obstacles, so filings form visible collars around the magnet.
- Particles and coils are drawn on a 2D canvas with a soft under-shadow for a little paper-cut depth.

### Goo (`js/goo.js`)
- A stable-fluids solver on a roughly 47,000-cell adaptive grid: semi-Lagrangian advection, viscous damping, pressure projection and Jacobi pressure solve.
- Goo thickness and premultiplied RGB pigment are advected together, so colours marble and fold into each other.
- Rendering happens per cell into an `ImageData` buffer: the density field is treated as a height field, lit from the top-left with Blinn–Phong specular highlights, then upscaled smoothly to the canvas.
- Surface finishes change the lighting model: tight glossy highlights, a grainy matte, an iridescent pearlescent phase mix, or extra sparkle probes.
- Tools add velocity, carve grooves, drop pigment blobs, inject a vortex, spawn bubbles and scatter glitter. Bubbles are updated separately and drawn over the goo.

## Browser support

Built for current Chrome, Edge, Firefox and Safari. Uses ES modules, Canvas 2D, Pointer Events, `ResizeObserver` and `backdrop-filter`; if `ResizeObserver` is missing the page falls back to window resize events.

## Credits

- Fonts: [Instrument Serif](https://fonts.google.com/specimen/Instrument+Serif), [Manrope](https://fonts.google.com/specimen/Manrope) and [JetBrains Mono](https://fonts.google.com/specimen/JetBrains+Mono), self-hosted under the SIL Open Font License 1.1.
- Everything else — design, icons, simulations — is hand-built for this project.
