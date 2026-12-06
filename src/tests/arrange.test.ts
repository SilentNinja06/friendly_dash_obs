import { test } from "node:test";
import assert from "node:assert/strict";
import { columnAt, freezeColumns, lastInColumn, moveId, rowSpan, sameArrangement, spanFor, spanOf } from "../core/arrange";

const order = ["a", "b", "c", "d", "hidden"];

test("moveId moves before/after a target and never drops an id", () => {
	assert.deepEqual(moveId(order, "d", "a", false), ["d", "a", "b", "c", "hidden"]);
	assert.deepEqual(moveId(order, "a", "c", true), ["b", "c", "a", "d", "hidden"]);
	assert.deepEqual(moveId(order, "b", null, true), ["a", "c", "d", "hidden", "b"]);
	assert.deepEqual(moveId(order, "b", "gone", false), ["a", "c", "d", "hidden", "b"]);
	assert.deepEqual(moveId(order, "nope", "a", false), order);
	for (const r of [moveId(order, "d", "a", false), moveId(order, "a", null, true)]) assert.deepEqual([...r].sort(), [...order].sort());
});

test("column and span from pointer position (3 columns, 14px gaps, 1000px wide)", () => {
	// tracks: 0–324, 338–662, 676–1000
	assert.equal(columnAt(10, 0, 1000, 14, 3), 1);
	assert.equal(columnAt(500, 0, 1000, 14, 3), 2);
	assert.equal(columnAt(990, 0, 1000, 14, 3), 3);
	assert.equal(columnAt(-50, 0, 1000, 14, 3), 1);
	assert.equal(spanFor(990, 0, 1000, 14, 3, 1), 3);
	assert.equal(spanFor(500, 0, 1000, 14, 3, 2), 1);
	assert.equal(spanFor(100, 0, 1000, 14, 3, 2), 1);
	assert.equal(spanFor(990, 0, 1000, 14, 3, 2), 2);
});

test("spans never run past the last column", () => {
	assert.equal(spanOf({ order, columns: { a: 3 }, spans: { a: 3 } }, "a"), 1);
	assert.equal(spanOf({ order, columns: { a: 2 }, spans: { a: 5 } }, "a"), 2);
});

test("freezing the packed layout keeps cards where they are", () => {
	const m = freezeColumns({ order, columns: {}, spans: { a: 2 } }, { a: 0, b: 340, c: 680, d: 1020 }, 0, 1360, 4);
	assert.deepEqual([m.columns.a, m.columns.b, m.columns.c, m.columns.d], [1, 2, 3, 3]);
	assert.equal(m.spans.a, 1);
	assert.equal(m.columns.hidden, undefined);
});

test("lastInColumn and sameArrangement", () => {
	const m = { order, columns: { a: 1, b: 2, c: 1, d: 2 }, spans: {} };
	assert.equal(lastInColumn(m, ["a", "b", "c"], 1), "c");
	assert.equal(lastInColumn(m, ["a", "b", "c"], 3), null);
	const n = { ...m, order: moveId(order, "hidden", "a", false) };
	assert.ok(sameArrangement(m, n, ["a", "b", "c", "d"]));
	assert.ok(!sameArrangement(m, { ...m, spans: { a: 2 } }, ["a", "b", "c", "d"]));
});

test("rowSpan covers the card plus its gap", () => {
	assert.equal(rowSpan(100, 14, 4), 29);
	assert.equal(rowSpan(0, 14, 4), 4);
});
