# Dark mode

Subsola's default is the dark model view: a visitor with no stored choice gets dark, whatever their
system setting says. Light is one click away on the switch, and a stored light or dark choice
always wins. It's the same model in both themes: same APWA colors, same restraint.

## What the good ones do

- **Google Maps (dark):** a navy-gray ground, never black. Roads stay lighter than the land
  around them, so the street hierarchy survives the flip. Labels go light with a dark halo.
  Points of interest keep their category hues.
- **Apple Maps (dark):** warm charcoal ground, buildings a step lighter than the ground, satellite
  imagery left as is. Pins keep a white rim, which is what lifts them off any background.
- **Mapbox Dark / OpenFreeMap Dark:** the basemap drops to a few close grays so overlays carry
  the color. Water is darker than land, the way it is in daylight.
- **Felt:** the basemap mutes, the user's data stays saturated, and selected items get an outline
  that flips from dark to light.
- **Linear:** elevation by lighter surfaces instead of shadows; text in three steps of gray;
  primary buttons invert (light button, dark text).
- **Stripe dashboard:** chart colors get lighter variants for dark, every series checked against
  the surface it sits on; muted text is still readable.

## Our principles

1. **Not black.** The ground is a cool blue-gray (`#14181e`), the dark twin of the light ground's
   `#e6e9ee`. Pure black makes the colored pipes vibrate and hides the dark edges of fittings.
2. **Elevation is lightness.** Ground, then panel (`#1d222a`), then inset surfaces
   (`#272d37`). Shadows mostly vanish on dark, so the step in lightness does the work and every
   panel keeps its hairline border.
3. **The model reads the same.** In the scene, roads stay a step lighter than the ground, curbs
   lighter than roads, and buildings are a dark gray massing lit and shaded like the white one. On
   the city map, roads and buildings stand off the land by as much as they do in daylight, drawn
   lighter, the way Google's and Apple's dark maps draw them; water stays darker than land.
4. **Big fills go quiet, data stays loud.** Basemap, road, building and panel fills are low-chroma
   grays. The APWA utility colors keep their exact hues; on the dark ground every one of them
   clears 3:1 as is, so none is changed in the scene.
5. **Uncertain means dimmer, in both themes.** In light mode an inferred pipe is mixed toward
   white; on a dark ground that would make it brighter than a surveyed one. In dark mode it mixes
   toward the ground instead.
6. **Ink inverts.** Anything drawn in ink on the light model (the address tag, the selected pin,
   selection outlines, lead service markers, the live work pulse, primary buttons) is drawn in
   light ink on dark, with dark text where it carries text. Street tags stay a see-through dark
   so they never read as the address tag.
7. **White still means excavation.** Live work zones, the dig shaft and their pins stay APWA white
   with dark edges. On the dark ground they are the brightest things on the street, which is
   right: they are what's happening now.
8. **Pins keep their white rim.** The rim is what separates a pin from any background, light,
   dark or aerial photo.
9. **Text passes AA against the surface it actually sits on.** Body and muted text reach 4.5:1 on
   every panel and inset; chart bars, swatches, toggles and focus rings reach 3:1. Checked by
   `src/theme.test.ts`, not by eye.
10. **Photos are dimmed, never tinted.** Aerial imagery is multiplied by a neutral gray so it sits
    back under the pipes without a color cast.
11. **Hi-vis yellow keeps dark text.** The 811 button reads the same in both themes; it is the one
    light object in the chrome on purpose.
12. **Paper is paper.** The lot report is light in both themes, on screen and in print.

## How it works

- `public/theme.js` runs in `<head>` before the first paint (a same-origin script, so the
  `script-src 'self'` policy allows it with no hash). It reads the stored choice
  (`localStorage['subsola:theme']`: `light`, `dark`, or missing for the default), and sets
  `data-theme` (`light` or `dark`) and `data-theme-choice` (`light`, `dark` or `default`) on
  `<html>`. The default is dark. `prefers-color-scheme` is not read: there is no "match system"
  choice any more, and a stored value it doesn't know (an old `system`, say) counts as the
  default. It picks up choices made in other tabs, and exposes `window.subsolaTheme` (`choice`,
  `theme`, `set`, `subscribe`) for the toggle; `set('default')` forgets the stored choice.
- CSS defines each surface's light tokens once on `:root` and the dark ones under
  `@media screen { :root:not([data-theme='light']) }`. So the page is dark even when the boot
  script never runs (scripts off or blocked: the noscript copy, the about and FAQ pages read
  without scripts), and print always gets the light values. The pages outside the map share
  theirs in `src/pages/shell.css`; /mcp has its own in `server/mcp/pageStyle.ts`.
- Every page ships `<meta name="theme-color" content="#14181e">`, the dark ground, so the phone's
  address bar matches before and without the boot script. The script sets it to `#e6e9ee` for
  light.
- `src/ui/themeToggle.ts` is the light/dark switch in the map's top bar (on phones, a round button
  with the others down the right edge). The pages outside the map
  render the same markup from `src/pages/shell.ts` and `public/shell.js` wires it (a same-origin
  file, so /mcp loads it under its nonce). It shows the theme in effect, so a first visit sees it
  switched to dark; a click stores `light` or `dark`. It offers no "default" or "system" position:
  two states are all a one-click switch can show.
- `src/theme.ts` lets TypeScript read the resolved theme and listen for changes; without the boot
  script it reads dark, like the CSS. The 3D scene (`src/scene/palette.ts`) and the city map
  (`src/city/basemapTheme.ts`) paint the current theme when they load and recolor live, without
  reloading any data.

## What stays light

- **Share images** (`server/og`, `/og.png`): link previews land in feeds and chats we don't
  theme, and crawlers cache them for weeks. They stay the light plan. The no-WebGL note shows the
  same picture, framed by the dark panel like a photo.
- **The lot report** is light on screen too: `.report` takes the light tokens.
- **Print**: every page prints light (screen-only dark tokens).
- **The private stats page** (`server/mcp/statsStyle.ts`) doesn't load `public/theme.js` and
  still follows the system setting in CSS.
- **Visual tests** (`tests/visual/street.pw.ts`) store `light` before each page loads, because
  their committed baselines are the light model. Dark has no baselines yet; to add some, add dark
  cases and run the Visual workflow with "update" on CI (Linux renders only).
