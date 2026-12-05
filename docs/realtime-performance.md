# StudioBoard rendering and sync

This document explains how the board paints and how edits travel between clients.
It covers the rework that removed the input lag, the numbers measured for it, and the limits that remain.
Read it before changing anything in `client/src/lib/sceneRenderer.ts`, `client/src/lib/boardSync.ts`, or `server/src/socket/handlers.ts`.

## Why the old version lagged

- Every pointer move set React state and redrew every primitive on the board.
- Pen points were copied on each move, and points were dropped when several moves landed in one render.
- A drag sent the whole primitive, including every stroke point, on each move.
- The server echoed each edit back to its sender, so a shape snapped backwards under latency.
- Each pointer move during a drag became its own undo step, so one drag could fill the 256-step history.
- Deletes waited for the server before disappearing.
- A collaborator's stroke only appeared when they lifted the pen.
- Remote cursors updated every 120 ms through React state.
- The viewport lived in React state, so panning and zooming re-rendered the component tree.
- The 3D layer rebuilt all of its geometry on every pan and zoom, and three.js shipped in the main bundle.
- The socket started on long polling, and the board waited for a `POST /boards` round trip before it painted.

## Rendering

### Two canvases

`Canvas.tsx` stacks two canvases of the same size.
The `scene` canvas holds committed primitives.
The input canvas sits on top, receives pointer events, and shows what is still being drawn: the local draft and collaborators' drafts.
Drawing a stroke therefore costs the same on an empty board and a crowded one.

### SceneRenderer

`SceneRenderer` owns both canvases and paints outside React.
It subscribes to `boardStore`, `viewStore`, image loads, and font loads, and paints at most once per animation frame.
It remembers what the scene canvas currently shows and picks the cheapest way to reach the new state.

| Change | What gets painted |
| --- | --- |
| Primitives appended | Only the new primitives, on top of what is there |
| One primitive changed | Cached layer below, the changed primitive, cached layer above |
| Pan | Existing pixels shifted, then only the exposed strips |
| Zoom on a dense view | Last sharp frame scaled, exposed margins painted for real, sharp repaint 120 ms after the zoom stops |
| Anything else | Full repaint of the primitives that intersect the viewport |

A view counts as dense when more than 8,000 stroke points are visible (`HEAVY_SCENE_POINTS`).
A zoom preview is abandoned for a sharp repaint once it is scaled past 2x in either direction (`MAX_PREVIEW_ZOOM`).
The below and above layers are released after 4 seconds without use (`CACHE_IDLE_MS`).
Pan offsets are rounded to whole device pixels so shifted pixels line up exactly with repainted ones.

### Primitives

`geometry.ts` computes a conservative bounding box per primitive and caches it by object identity.
`render.ts` caches a `Path2D` per stroke, keyed by its points array.
Both caches rely on primitives being immutable: an edit creates a new object, and moving a stroke keeps the same points array.
Strokes are drawn as quadratic curves through segment midpoints.
A stroke carries an optional `x` and `y` offset, so moving it never rewrites or resends its points.
3D shapes are skipped here and drawn by `Canvas3D`.

### Viewport

`viewStore` holds `{ scale, offsetX, offsetY }` outside React.
The renderer, the grid, the 3D layer, remote cursors, the text editor, and the selection overlay each subscribe to it directly.
Panning and zooming do not render any React component.
Scale is clamped between 0.2 and 5.

### 3D layer

`Canvas3D` is loaded with `React.lazy` and mounted only when the board has a 3D shape.
It keeps one mesh per shape and rebuilds a mesh only when that shape's kind, color, or size changes.
The production build puts three.js in its own chunk: 472 kB next to a 292 kB main bundle.

## Input

`useCanvas.ts` keeps the active gesture in a ref, not in state.
A gesture is one of pan, pinch, draw, drag, or erase.

- Pen input reads `getCoalescedEvents()` so fast strokes keep every sample.
- Points closer than 1.2 screen pixels are skipped while drawing.
- On commit a stroke is simplified with Ramer-Douglas-Peucker at 0.35 screen pixels and rounded to two decimals.
- A stroke splits into a new primitive at 4,000 points.
- A drag computes the position from a snapshot taken at pointer down, so it cannot drift.
- Shapes with no size are discarded instead of being created.
- The wheel listener is registered as non-passive so the browser's own zoom can be prevented.
- New text stays a local draft until it is committed with content, so empty boxes never reach the board or the undo history.

## Sync

`BoardSync` in `client/src/lib/boardSync.ts` is the only code that talks to the socket.
`useSocket` creates one per board and `Board.tsx` passes its methods down.

### Edits apply locally first

`create`, `update`, and `remove` change the local store at once and then send the edit.
The server confirms each edit through a Socket.IO acknowledgement callback.
It broadcasts the edit to everyone else in the room and never echoes it to the sender.

### Unconfirmed fields stay local

For each primitive, `BoardSync` tracks the fields it has written and not yet had acknowledged.
When a remote update arrives for that primitive, those fields keep their local value.
The local write reaches the server after the remote one, so it wins there too, and both sides end up equal.
If the server refuses an edit, the acknowledgement carries the server's version of the primitive, or null, and the client adopts it.

### Updates are coalesced

Updates to the same primitive are merged and sent at most every 16 ms.
Only fields that actually changed are sent.
A 150-step drag of a 400-point stroke sent 1,984 kB before and 26 kB after.

### One undo step per gesture

An update inside a drag, resize, or typing session is sent with `transient: true`.
The gesture ends with a non-transient update, which may carry no changes.
The server merges transient updates that share the key `socketId:primitiveId` into one history entry.
The entry keeps the state from before the gesture and the state at its end.

### Drafts

While a primitive is being drawn, the client streams it on the `DRAFT` event at most every 33 ms.
The first message carries the whole primitive.
Later messages for a stroke carry only the points added since.
A cancelled draft sends `clear`.
The server relays drafts to the room and never stores them.
The finished primitive arrives through the normal create, and the store drops the matching draft.
A user's drafts are dropped when they leave.

### Offline and reconnect

Edits made while the socket is not joined go into an outbox.
After the next join the server sends `BOARD_SYNC` with its full state.
The client loads that state, then replays unacknowledged edits, queued updates, and the outbox on top of it.
A replayed create is skipped if the server already has that id, and an update or delete is skipped if the primitive no longer exists.
While out of sync the board shows a status message, and it clears on rejoin.

### Undo and redo

History is global and lives on the server.
Undo and redo restore a primitive to a recorded state whatever it looks like now.
The result is broadcast to everyone, including the sender, as a full replacement.

### Events

Event names are the keys of `SOCKET_EVENTS` in `client/src/lib/constants.ts` and `server/src/socket/events.ts`.
Payload types are in `shared/types/events.ts`.

| Event | Direction | Payload | Notes |
| --- | --- | --- | --- |
| `JOIN` | client to server | `{ boardId, user }` | Sent on every connect |
| `BOARD_SYNC` | server to client | `{ primitives, users }` | Answer to a join |
| `PRIMITIVE_CREATE` | client to server | primitive | Acknowledged |
| `PRIMITIVE_UPDATE` | client to server | `{ id, changes, transient? }` | Acknowledged |
| `PRIMITIVE_DELETE` | client to server | `{ id }` | Acknowledged |
| `PRIMITIVE_CREATED` | server to clients | primitive | Not sent to the author, except on undo and redo |
| `PRIMITIVE_UPDATED` | server to clients | `{ id, changes?, primitive?, sessionId? }` | `primitive` replaces the whole object, `changes` is merged |
| `PRIMITIVE_DELETED` | server to clients | `{ id }` | |
| `DRAFT` | both | whole primitive, `{ id, points }`, or `{ id, clear }` | Relayed, never stored |
| `CURSOR_MOVE` / `CURSOR_MOVED` | both | `{ x, y }` | Volatile, sent at most every 33 ms |
| `UNDO` / `REDO` | client to server | none | |

An acknowledgement is `{ ok: true }` or `{ ok: false, primitive }`.

The client and the server must be deployed together.
An older client still expects its own edits echoed back.

### Transport

The socket tries WebSocket first and falls back to polling.
The board id is generated in the browser and written to the URL, so the first paint does not wait for the server.
Uploaded images are served with a one-year immutable cache header.

## Remote cursors

`RemoteCursors` writes positions straight to the DOM through refs.
Each cursor eases toward its latest position in an animation frame loop with a 45 ms time constant.
Cursor positions are sent at most every 33 ms, with a trailing send so the final position always arrives.

## Measurements

The test board had 400 strokes and 60,000 points on a 2088 x 1305 canvas.
Each figure is the average time in milliseconds for one input event, including the paint it caused.

| Action | Before | After, same method | After, without direct readback |
| --- | --- | --- | --- |
| Draw | 56 | 3.1 | 4.8 |
| Move a stroke | 124 | 35 | 6.8 |
| Pan | 58 | 9.5 | 6.0 |
| Zoom | 58 | 22 | 4.0 |

Read these with the following in mind.

- Input was synthetic pointer and wheel events, not a person drawing.
- `requestAnimationFrame` was replaced by a shim, because the test browser was not producing frames.
- These are not real frame timings.
- The "same method" columns force painting by reading a pixel back from the canvas after each event.
- Repeated readbacks make Chrome move a canvas to software rendering, which inflates the move and zoom figures in the new build.
- The last column forces painting through a bitmap copy instead, which leaves the canvas on the GPU.
- The old build was not measured with that second method.

Correctness checks run against the same build:

- The append, pan, and full repaint paths match a full repaint pixel for pixel.
- The single-primitive path differs from a full repaint by 4 pixels with a maximum channel difference of 8.
- A stroke crossing the canvas edge after a pan can differ by a few low-alpha pixels.
- A settled zoom preview matches a full repaint pixel for pixel.

## Checking it by hand

1. Start the stack and open the same board link in two browser windows.
2. Draw in one window and confirm the stroke appears in the other while it is still being drawn.
3. Drag a shape, then undo once, and confirm it returns to where the drag started.
4. Type into a text box, click away, then undo once, and confirm the whole edit is reverted.
5. Stop the network in one window, draw and move things, restore the network, and confirm both windows match.
6. On a crowded board, pan and zoom, and confirm the board sharpens right after a zoom stops.

Before opening a pull request, run `npx tsc -b`, `npx eslint .`, and `npm run build` in `client`, and `npm test` in `server`.

## Known limits

- Boards live in server memory, so a server restart clears them.
- After a restart, a reconnecting client only brings back the edits the server had not yet acknowledged.
- Conflicts resolve per field, and the last write to reach the server wins.
- Undo is global, so it can revert another person's latest action.
- A zoom preview on a dense board is slightly soft until it settles.
- The server disconnects a socket that sends more than 300 packets in a second.
- The renderer and `BoardSync` have no automated tests yet, only the manual and scripted checks described above.

## Features to add next

`production-roadmap.md` already plans saved boards, sign-in, invitations with roles, and pinned comments.
Saved boards come first, because a restart currently wipes every board.

Ideas beyond the roadmap:

- **Selection:** multi-select with a marquee, copy, paste, duplicate, the Delete key, layer order, locking, and snapping guides.
- **Drawing tools:** stroke width and fill controls, sticky notes, stylus pressure, and text wrapping and alignment.
- **Navigation:** space to pan, zoom buttons, fit to content, and a minimap.
- **Collaboration:** follow a collaborator, a laser pointer, per-user undo, and version history.
- **Images and export:** paste from the clipboard, SVG and PDF export, and 3D shapes in exports.
- **Look:** dark mode.

The tool store already has a `strokeWidth` value, but nothing in the interface changes it.
