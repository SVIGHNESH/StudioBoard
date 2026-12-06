# Studio Board

Real-time collaborative whiteboard with live cursors, global undo/redo, and image upload + annotation.

## Project Structure

```
client/   React + Vite frontend
server/   Express + Socket.IO backend
shared/   Shared TypeScript types
uploads/  Uploaded images (local disk)
```

## Quick Start

Local development uses in-memory boards and needs no credentials.
To configure another host, copy `.env.example` to `.env` at the project root.
Set `VITE_SERVER_URL` to the public API origin and `CLIENT_ORIGINS` to the comma-separated frontend origins.
Development binds to loopback by default.
Opening the API root redirects to the first configured frontend origin.

## Install

```sh
npm ci
npm --prefix server ci
npm --prefix client ci
npm --prefix shared ci
```

## Run

```
npm run dev
```

Server runs at `http://localhost:3001`, client at `http://localhost:5173`.

## Build

```
npm run build
```

## Motivation

Studio Board was built to explore what it takes to make real-time collaboration feel instant. Most whiteboard tools either feel laggy under multi-user load or hide their sync model behind a heavy framework — this project is an attempt to build a lean, transparent stack (Socket.IO + a shared primitive model + global undo/redo) where the collaboration mechanics are easy to read, easy to extend, and fast enough to be genuinely useful for brainstorming, teaching, and remote design reviews.

## Architecture

- Client (Vite + React) renders the canvas, handles tools, and manages local state.
- Server (Express + Socket.IO) syncs primitives, cursors, and global undo/redo.
- Shared package provides TypeScript types for primitives and socket payloads.
- Uploads are stored on the server disk and served from `/uploads`.

## Functionality

- Real-time multi-user drawing with live cursors and presence.
- A shared board name that everyone on the board can edit.
- Tools: select, pen, line, rect, ellipse, arrow, text.
- Global undo/redo across all users.
- Image upload (button or drag/drop) with resize/rotate/select support.
- Export board to PNG with optional grid.

## Usage

1. Start the app with `npm run dev` and open `http://localhost:5173` in your browser.
2. Share the generated board URL with collaborators.
   Anyone with that URL can edit the board and use its shared undo history.
3. Pick a tool from the island at the bottom of the screen, or press its key:
   - **Select** (`V`) - click to select, drag to move, use handles to resize/rotate, `Del` to remove.
   - **Pen** (`P`) - freehand draw.
   - **Line / Arrow / Rectangle / Ellipse** (`L` / `A` / `R` / `O`) - click and drag to create.
   - **Text** (`T`) - click to place a text box and type.
   - The ink button sets colour (`1`-`8`) and stroke width (`[` / `]`).
4. Everything else is in the command palette (`Ctrl/Cmd+K` or `/`), and `?` lists every shortcut.
5. Add images from the palette ("Add image") or by drag-and-dropping a file onto the canvas.
   Images are downscaled client-side to stay under 1MB.
6. Use **Undo/Redo** (or `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z`).
   History is global, so undo affects the latest action across all users.
7. Scroll or hold `Space` and drag to pan, and `Ctrl/Cmd+Scroll` or pinch to zoom.
   `F` fits the board to the screen and `0` returns to 100%.
8. Export the board to PNG with `Ctrl/Cmd+S`, or pick "Export PNG with grid" in the palette.

## Contributing

Contributions are welcome. Studio Board has three workspaces (`client`, `server`, `shared`) and changes often touch more than one — please keep them in sync.

1. Fork the repo and create a feature branch off `main` (`feat/<short-name>` or `fix/<short-name>`).
2. Follow the install steps above and verify `npm run dev` starts the client and server.
3. If you add or change a primitive, tool, or socket event:
   - Update the types in `shared/` first so client and server stay aligned.
   - Emit and handle events on both sides; preserve the global undo/redo contract.
4. Test multi-user behavior with at least two browser windows — verify live cursors, presence, and undo/redo across clients before opening a PR.
5. For image upload changes, confirm the 1MB downscale path and that uploads still serve correctly from `/uploads`.
6. Run `npm run build` in each workspace and make sure there are no type errors.
7. Open a PR describing the change, the tools/events affected, and how you tested it. Screenshots or short clips help for canvas-visible changes.

Please avoid committing `server/uploads/` contents, local `.env` files, or build output.

## Notes

- Images are uploaded to `server/uploads` and served from `/uploads`.
- Client-side uploads are downscaled to stay under 1MB (PNG preserved only when transparency exists).
- Restarting the server clears drawings, presence, and undo history.
- The server accepts generated UUID board links.
- Each server process supports 64 in-memory boards.
  Each board holds up to 4,096 drawings or 4 MiB of drawing data, with up to 256 recent undo actions within a 2 MiB history limit.
- Only PNG and JPEG uploads are served, under generated filenames.
  People with the image URL can read it.
  The local upload directory has a 256 MiB storage budget.
