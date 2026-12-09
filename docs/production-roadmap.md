# StudioBoard production roadmap

## First release

Build for a small design team reviewing a mockup together.
A designer uploads an image, invites a reviewer, marks the areas that need work, and returns the next day to see which comments are still open.
Treat that audience as a hypothesis and watch three teams run a real review before expanding the feature set.

The current app already supports shared drawing, image annotation, live presence, global undo, and PNG export.
Drawings and undo history live in server memory, uploads live on local disk, and a board link grants editing access.
These constraints determine the order of work.

## 1. Save one private board end to end

Keep React, Vite, TypeScript, Express, and Socket.IO.
Use Supabase Auth for identity, Postgres for boards and edits, and private object storage for images.
Start with a signed-in owner who can create, name, close, and reopen a board from a recent-boards list.
Store stable asset IDs in the board so an expired download URL never breaks a saved image.
Review the inactive Supabase adapter before reuse, especially its service-role credentials and updates scoped only by drawing ID.
Review the 16 images already tracked in Git before using repository content in a public demo.

**Release test.** Create a board with a drawing and an image, wait for the saved indicator, restart the API, and reopen it in a fresh browser session.
The same account sees the original positions and image, and a second account cannot open either using copied URLs.

## 2. Make sharing and reconnects trustworthy

Give owners revocable invitations with editor or viewer access.
Enforce membership on board reads, socket joins, edits, exports that read stored data, and image access.
Apply role changes to connected sessions and define how quickly previously issued image URLs expire.
Enforce private bucket access through board membership policies. [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control)

Give each edit a client-generated operation ID and each committed board change a server-assigned revision.
Commit the edit and revision in one transaction before acknowledging it.
On reconnect, retry pending edits by ID and load missed revisions or a fresh snapshot.
Keep cursors ephemeral and make pending, saved, and disconnected states visible.
Socket.IO preserves message order but defaults to at-most-once delivery. [Socket.IO delivery guarantees](https://socket.io/docs/v4/delivery-guarantees/)

**Release test.** Disconnect an editor after a write commits but before its acknowledgement arrives.
After reconnect, two browsers must show the same board with exactly one copy of the edit.
A viewer cannot mutate the board, and a revoked editor loses access while their tab is still open.

## 3. Finish the design-review workflow

Add comments pinned to positions on an image, replies, and a resolved state.
Keep the pin attached when its image moves or resizes.
Make global undo explicit in the toolbar so collaborators know whose change they are reversing.
Support keyboard navigation through comments and tools, visible focus, touch selection, and a usable 2D board when WebGL is unavailable.

**Release test.** Each pilot team uploads its own mockup, invites a reviewer, resolves a pinned comment, and reopens the review the next day without developer assistance.
Observe where people hesitate and fix the most frequent blocker before adding more tools.

## 4. Earn a public launch

Automate clean installs, production builds, lint, dependency audits, authorization checks, and the two-browser collaboration flow in CI.
Deploy staging with HTTPS, a static frontend, and one long-running Socket.IO service in the database region.
Track save latency, rejected writes, reconnect recovery, upload failures, and storage per team.
Keep board text, images, and invitation tokens out of logs.
Exercise database and image restores together, rehearse a release rollback, and verify deletion removes board access and schedules associated assets for cleanup.

**Proposed launch targets.** Test 20 collaborators on one board containing 2,000 objects.
Target under 250 ms from a completed edit to its appearance on a peer at the 95th percentile in the test region.
Require zero lost acknowledged edits across API process restarts and a successful restore of a board with all its images.
Record the device, network conditions, and measured results before publishing performance claims.

## First implementation ticket

Deliver owner sign-in and one durable rectangle on a private board.
Include a versioned database migration, board-scoped authorization, a save acknowledgement, and an automated restart-and-reopen test.
This ticket proves the storage and identity model before applying it to uploads, invitations, or comments.

Revisit multi-server fan-out when measured traffic exceeds the single-service target.
Consider offline collaboration when pilot teams need to edit through extended disconnections.
