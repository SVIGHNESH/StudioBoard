const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const test = require("node:test");
const { publicOrigin } = require("../src/config");
const { join, profile, validPrimitive } = require("../src/socket/validation");

const base = { id: randomUUID(), createdBy: "participant" };
const image = { ...base, type: "image", x: 0, y: 0, width: 10, height: 10 };
const imagePath = `/uploads/${randomUUID()}.png`;

test("images may reference only raster uploads on the configured API origin", () => {
  assert.equal(validPrimitive({ ...image, src: publicOrigin + imagePath }), true);
  for (const src of ["https://example.org" + imagePath, publicOrigin + "/health", publicOrigin + imagePath + "?ref=1"]) {
    assert.equal(validPrimitive({ ...image, src }), false);
  }
});

test("strokes require bounded geometry and reject undeclared fields", () => {
  const stroke = { ...base, type: "pen", points: [{ x: 0, y: -2 }], width: 2, color: "#123456" };
  assert.equal(validPrimitive(stroke), true);
  assert.equal(validPrimitive({ ...stroke, points: [] }), false);
  assert.equal(validPrimitive({ ...stroke, width: -1 }), false);
  assert.equal(validPrimitive({ ...stroke, deleted_at: "yesterday" }), false);
});

test("board joins accept generated links and profile edits contain only display fields", () => {
  const user = { sessionId: "local", name: "Blue Heron", color: "#3178C6" };
  assert.equal(join.safeParse({ boardId: randomUUID(), user }).success, true);
  assert.equal(join.safeParse({ boardId: "board", user }).success, false);
  assert.equal(profile.safeParse({ name: "Blue Heron" }).success, true);
  assert.equal(profile.safeParse(user).success, false);
});
