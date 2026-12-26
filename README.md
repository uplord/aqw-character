# AQW Character Share

A standalone simplified viewer based on the previous local vector previewer. No Ruffle, map editor, equipment editor, or Godot tools. Uses the supplied SWF source files only to render an animated read-only preview of an existing public character profile.

## Browser lookup

Netlify builds select direct browser lookup by default. Browser requests go to account.aq.com and game.aq.com without cookies. Both services must allow cross-origin access. Untick the direct lookup box to use the same-site functions. Rate limits and signed grants apply only to the hosted functions.

If the browser cannot read the profile, enter a name, expand Load a saved character page, open the official profile and save it as HTML only. Choose that file to list its SWFs. Choose the matching SWFs together for local rendering. The armour is required. With no SWFs selected the browser tries AQW directly. Use trusted files only. A saved page needs its original FlashVars. Neither the saved HTML nor selected SWFs are uploaded.

## Deploy on Netlify

Use a Git-connected deployment. Commit the contents of character-share including netlify.toml, netlify/, public/, server.mjs, package.json and build.mjs. Set the base directory to the folder containing netlify.toml (leave empty at repository root). The build command is npm run build, the publish folder is dist and the functions folder is netlify/functions. Remove any npm start build override. Do not upload dist alone.

The build generates a private key outside dist for both functions. Keep netlify/generated-key.mjs out of Git. No environment secrets are required. Each deployment invalidates older asset grants. Reload the player after a redeploy. Netlify uses per-IP and domain rate rules (20 lookups and 240 asset requests per minute), signed two-hour profile grants and a 20 MB response cap. In-memory caches are per warm instance. Check the deploy log for rule validation, then load a player and check that /api/v3/character and /api/asset return 200. The standalone server settings below apply to local or self-hosted runs.

## Run locally

Requires Node.js 18.17+ (Node 22 or newer recommended). No npm dependencies to install.

1. Unzip the project.
2. Open Terminal in the extracted folder and run `npm start` (or double-click START.command on macOS).
3. Visit http://127.0.0.1:4185.
4. Enter an AQWorlds player name and choose View character.
5. Idle and compatible equipped-item animations play automatically. Fight automatically selects the equipped weapon stance. Scrub Frame to pause at a specific point, then use Play to resume or download the PNG. Choose Idle, Walk, Jump or Fight from Animation, or use Play/Pause to pause or resume the preview. All characters use the same source-rig scale, with thinner outlines and a standing position shifted 5% right and 2% down from v1.10.0. The far arm and leg are displayed as black silhouettes, while maintaining original transparency and leaving the near limbs and equipment colours unchanged. The renderer respects simple, authored frame stop instructions: intro animations hold at the stop frame while any independent child effects continue to animate. Equipment that chooses a random alternative via a frame-one gotoAndStop handler is held at its first authored alternative, for consistent previews and exports. Very large equipment can extend outside the fixed preview frame.
6. Choose a player or studio backdrop, or hide Background for transparency. Compatible nested background animations play automatically and pause with the character. The Show controls independently hide Pet, Misc, Weapon, Armour, Cape, Helm/Hair and Head. Head hides the underlying face separately from the equipped helm/hair. Hiding armour removes its rendered body parts while retaining the default original face and any remaining equipment, not an invented unarmoured outfit. Hiding the head item exposes the existing face; the viewer does not fetch an unequipped hairstyle.
7. **Both** is the default Target. Choose Player or Pet to adjust that object independently. Drag with mouse or touch (or use the arrow keys while the stage is focused); Size, Rotate and Flip also affect the selected target. When Both is selected, those operations transform the pair around their shared centre, retaining their relative sizes and mirroring/rotating spacing. Drag anywhere on the stage to move the selection beyond any edge or bring it back. The preview and PNG crop at the background edges. Reset target restores the selected target to its default position, size and orientation. The backdrop remains fixed. The soft shadow is positioned higher, using the average foot contact depth instead of the lowest toe.
8. Change Skin, Hair, Eyes, Base, Trim and Accessory colours using the colour pickers. Reset colours restores the initial profile palette; edits are local to this preview and do not modify the game account. Only declared colour-custom regions and the standard face/hair palettes respond, so fixed-colour assets retain their original colours.
9. Pause when you like the pose, then Download PNG or Share PNG. Both capture the exact visible frame at the chosen canvas size, including placement and visibility, and automatically pause if animation is playing. GIF export has been removed. For native sharing, tap Share PNG again once prepared; browsers without file sharing download instead. A publicly deployed native-share version should use HTTPS.


The server fetches public profile data plus equipped items and renders compatible vector artwork and original embedded lossless bitmap fills locally in the browser; it does not execute ActionScript. The previous viewer's automatic attachment and custom-colour logic is retained. Authored RGB placement transforms are applied after filtered effects so fixed-colour glows and runes retain their source colours; additive blend mode and scale-aware repeated blur preserve brighter flame and eye effects; items without declared colour customization are not manually tinted. Authored glow strength, alpha, layer blending, and expanded blur extents are preserved where supported. Clipped overlay effects blend as a single composite against their underlying artwork; pure overlay-only capes blend directly with the backdrop. Original lossless SWF bitmap pixels are decoded and embedded into the exported SVG, including transparency and placement. Other image encodings and scripted effects may remain unsupported. Equipment nested timelines advance at the host character stage rate rather than the standalone SWF header rate; compatible labelled movement and idle sections are selected automatically. Capes use their own Jump section when present, or the Idle/Ready section for upright jumps; the Move section remains selected for walking. Background timelines advance at their own source frame rate. Static source geometry is reused between frames to reduce repeated SVG content. Linkage resolution accepts source filename revision suffixes and named back-hair exports. When an armour has no head symbol, the gender-appropriate original default face is placed behind the equipped helm or hair, including its eye-colour and idle-eye animation. Certain scripted effects, unusual equipment, and missing public attributes may still render incompletely; asset failures are shown below the image. No sign-in is required. The app is unofficial and not affiliated with Artix Entertainment.

## Canvas preview (v1.17.0)

The preview uses **2× Canvas only**. The old renderer selector and SVG/1× display modes have been removed. The canvas follows the displayed width at 2× resolution up to 2640 × 1680, retaining source animations, equipment selection, camera, visibility, colours and placement controls. Artwork and effects are rasterized at the higher resolution, not enlarged from the lower-resolution bitmap. Solid colours, supported gradients and simple clip masks render through native Canvas paths. Effects-heavy equipment uses small self-contained SVG rasters per layer to retain the existing gradients, glows, colour transforms, masks and bitmap fills. The preview composites the layers in source pose order. Unchanged layers are reused, including when an authored timeline holds the same display list. Only one layer decode and one frame can be in flight; queued animation requests collapse into the latest pose.

Bitmap layer payload is bounded to 48 MiB per working set, plus at most another working set during transitions and a 2 MiB recently-used layer cache. The main preview surface occupies up to 16.9 MiB of RGBA pixels. The high-resolution preview has four times the pixels of the retired 1× renderer. These are pixel-payload limits, not a total browser RAM limit; browser image decoders, native graphics resources and parsed SWF data still consume memory. Old canvas layers are released on player and scene changes. The viewer always mounts a single canvas (#character-canvas), not a live SVG. If an individual native path fails it is rasterized as a detached SVG layer. If the layer compositor fails, compatibility mode rasterizes one detached complete vector frame into the canvas. If that fails, an explicit error is shown; reload the character to retry. The actual renderer is shown beside the profile controls. Complex blends between separate equipment layers may differ from SVG; effects-heavy animated outfits may render at a lower actual preview frame rate than the selected playback rate.

Download and Share continue to render the exact committed source pose and selected colours/placement from vector data at the selected size. Choose a preset or enter custom dimensions from 128 to 4096 px per side, up to 8,388,608 pixels. The default is 2200 × 1400. Backgrounds crop to fill the canvas. Adjust size and position to frame your character.

Compare memory in fresh browser tabs with the same character, the same playback setting, and the same visibility options. The high-resolution canvas is not a guarantee of low memory usage in every browser or on every outfit.

## Memory use (v1.17.0)

- The browser keeps parsed equipment for the current player only; loading a new player releases the old canvas scene, equipment, and frame caches. The browser loads public/poses.json for the four selectable animations. To rebuild from a separate animation SWF, run node build-rig.mjs path/to/your.swf to regenerate the pose data.
- Only two equipment/backdrop loads run at the same time. Reusable artwork is shared by exact rendered appearance; one global frame cache is capped at 2 million string code units and 48 frames rather than allocating a separate cache for each body part. Palette changes are coalesced during dragging and previous canvas layers are released before rebuilding.
- **Playback** defaults to Low memory (12 preview updates per second). Full frame rate is available if you prefer smoother playback. Both advance using the original timeline clocks and suspend work in hidden browser tabs. This setting affects preview smoothness, not colours, vector detail, or PNG export. Exports release the temporary canvas and do not mount an SVG tree.
- The server caches at most 24 MiB of raw SWF payloads, with a five-minute TTL, and deduplicates simultaneous requests for the same file. Set `ASSET_CACHE_MB=0` to disable that cache, or choose a budget up to 128 MiB (e.g. `ASSET_CACHE_MB=16 npm start`). These limits do not cap total process memory: browser SVG/filter rendering, network buffers, and active parsed documents also consume RAM.
- To check usage, restart Node and open a fresh viewer tab. In Chrome, use its Task Manager to compare the viewer tab's memory footprint before and after switching several players; on macOS, use Activity Monitor for the Node process. Large animated backgrounds and filter-heavy equipment may still be expensive. Hiding them or pausing playback avoids their ongoing rendering cost.

## Self-hosted Node server deployment

Locally, `npm start` works without configuration at http://127.0.0.1:4185 (or localhost on the same port). For a public deployment, serve the viewer and all `/api/` routes from **one exact HTTPS origin**. For example, on a server behind a reverse proxy:

```sh
SITE_ORIGIN=https://your-domain.example HOST=127.0.0.1 PORT=4185 node server.mjs
```

Replace the example with your actual domain. The reverse proxy must preserve the original Host header and terminate TLS at the configured origin. Do not expose the Node port to the internet; if running in a container, bind to 0.0.0.0 only on a private network with ingress restricted to the reverse proxy. Binding externally without SITE_ORIGIN is disallowed. Do not cache or share the viewer HTML or API responses between users.

The server now enforces:

- Exact configured Host/origin and same-origin browser Fetch Metadata (falling back to matching Origin/Referer for browsers that omit Fetch Metadata); no cross-origin CORS permission.
- A randomly generated two-hour viewer session with an HttpOnly SameSite=Strict cookie (Secure and __Host- prefixed on HTTPS), plus an independent token in the HTML and X-Viewer-Token request header. Tokenless direct API requests and mismatched sessions are denied; reload the page when the session expires.
- Per-session SWF allowlisting: asset/background endpoints only serve paths returned by a profile looked up in that session. Arbitrary SWF paths and external URLs are rejected.
- Per-session rate limits (20 profile attempts and 200 API requests per minute), bounded session creation, per-connection-address and global limits, and at most 8 concurrent API operations.
- Same-origin resource policy, restrictive Content Security Policy, no embedding in other sites, and no-store responses.

**Limit:** this is public-browser isolation and abuse mitigation, not proof that a caller is a human using the official UI. Since any visitor can load a public page and receive a session, an automated non-browser client could reproduce the session flow and spoof HTTP headers. To fully restrict access, require authenticated/authorised users or restrict the backend to trusted server-to-server callers; client-visible tokens are not private API keys. Add edge rate limiting/bot mitigation (e.g. in your reverse proxy or CDN), especially when a proxy shares one source IP. The process-local sessions and rate limits are reset on restart; use a shared server-side store for multi-instance deployments. Never embed private account keys or login details in frontend code.

Run `npm test` for the API origin/session/asset gates, rate limits, profile normalization, frame capture, group placement, visibility, rendering and sharing tests.


## v1.17.0 equipment notes

The snow golem stores its entire body in the head symbol, so the standalone head and hair controls are disabled while that morph is visible. Rider and golem use their own idle and walking sections. Zorbo loops four idle variations and skips its stationary stop during walking. Button-based equipment displays the resting artwork without executing scripts. The two supplied Alvaro effects approximate the glow using the accessory colour. DarkFrostBornDL suppresses its rear-hand effect according to its attachment condition.

DarkFrostBornDL highlights blend directly on the armour through opacity-only groups. PNG export uses the committed high-resolution frame for this armour.

Forsaken Warlock of the M4tr1x uses a screenshot-based correction for leftover teal shading on the armour.
