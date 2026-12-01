# Hog Wild: Escape from the Barn

A 3D platformer written from scratch in JavaScript and WebGL 2 (no libraries).
A pig escapes an old barn: it jumps over stall dividers, rides a rope swing, bounces on
loose hay, hides from the farmer's floodlight and balances on rafters past angry chickens.
Then it climbs out the hayloft door onto the roof, runs the ridge past crows and a spinning
weathervane, works its way down the outside of the silo, and outruns the farm dog to the
open gate.

This document explains how the game works and where each computer graphics technique
from the course lives in the code. File references look like `js/shaders.js:154`.

---

## 1. Running the game

Double-click `index.html`. It works straight from the file system because:

- the scripts are plain `<script>` tags, not ES modules (browsers block modules on `file://`), and
- every texture is painted in JavaScript on a canvas, so no image files have to be loaded.

Chrome, Edge and Firefox all work. WebGL 2 is required.

### Controls

| Key | Action |
| --- | --- |
| W A S D / arrow keys | Move (relative to the camera) |
| Space | Jump. Hold for a full jump, tap for a short hop |
| Shift | Sprint (needed for the longer jumps) |
| Mouse (click to lock) or drag, Q / E | Turn the camera |
| Esc or P | Pause menu with all graphics options |
| Enter, Space or click | Skip the ending cutscene |
| M | Mute |

### Graphics Toggles

Each one switches a single technique on or off while you play, so you can show what it adds.

| Key | Toggle | What to point out |
| --- | --- | --- |
| T | Phong / toon shading | banded lighting and ink outlines |
| 1 | Shadow maps | pig's shadow, crate shadows in the floodlight |
| 2 | Textures | everything falls back to flat material colors |
| N | Normal maps | boards, grain, stones and tin ridges catch the light; best up close in sun or lantern light. With textures (2) off you see the relief alone |
| 3 | Fog | depth and atmosphere, darker cellar |
| 4 | Lantern point lights | warm pools of light that swing with the lanterns |
| 5 | Particles | dust motes, landing puffs, hay bursts, sparkles |
| 6 | Light shafts | additive sunbeams under the roof holes |
| 7 | Roof casts shadows | the whole barn goes dark except under the holes |
| 8 | Show sun shadow map | the depth texture itself, drawn in the corner |
| 9 | Night | dim moonlight, so the lanterns and the floodlight carry the scene |
| 0 | Minimap | the level drawn again from above with an orthographic camera |
| C | Day/Night Cycle | continuously changing sunlight, shadows, sky colors, and fog to simulate sunrise, daytime, sunset, and nighttime |