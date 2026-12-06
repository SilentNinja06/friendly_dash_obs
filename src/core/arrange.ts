/**
 * Arrange mode, pure part: the maths behind dragging cards to reorder them and
 * dragging their right edge to resize. No DOM here, so it's unit-tested.
 *
 * The layout model is the one the settings already use: an order, plus a column
 * (1–3) and a span (1–3 columns wide) per card. Arrange mode only edits those.
 * Shared verbatim by MERIDIAN Dash and the Daily Dashboard.
 */

export const MAX_COLS = 3;

export interface Arrangement {
	/** Every panel id, in order (including ones hidden or on other tabs). */
	order: string[];
	columns: Record<string, number>;
	spans: Record<string, number>;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function copyArrangement(a: Arrangement): Arrangement {
	return { order: [...a.order], columns: { ...a.columns }, spans: { ...a.spans } };
}

/** Move `id` to just before (or after) `targetId`. Other ids keep their order,
 * and no id is ever dropped. A missing target puts `id` last. */
export function moveId(order: string[], id: string, targetId: string | null, after: boolean): string[] {
	if (!order.includes(id)) return [...order];
	const out = order.filter((x) => x !== id);
	const at = targetId === null ? -1 : out.indexOf(targetId);
	if (at < 0) out.push(id);
	else out.splice(at + (after ? 1 : 0), 0, id);
	return out;
}

export function columnOf(a: Arrangement, id: string): number {
	return clamp(Math.round(a.columns[id] ?? 1), 1, MAX_COLS);
}

export function spanOf(a: Arrangement, id: string): number {
	return clamp(Math.round(a.spans[id] ?? 1), 1, MAX_COLS - columnOf(a, id) + 1);
}

/** The last of `visible` ids (in order) that sits in column `col`, or null. */
export function lastInColumn(a: Arrangement, visible: string[], col: number): string | null {
	let last: string | null = null;
	for (const id of a.order) if (visible.includes(id) && columnOf(a, id) === col) last = id;
	return last;
}

/** Which of `cols` equal columns (separated by `gap`) the x position falls in. */
export function columnAt(x: number, left: number, width: number, gap: number, cols: number): number {
	const track = (width + gap) / cols;
	return clamp(Math.floor((x - left + gap / 2) / track) + 1, 1, cols);
}

/** Span for a card starting at `column` whose right edge is dragged to `x`. */
export function spanFor(x: number, left: number, width: number, gap: number, cols: number, column: number): number {
	return clamp(columnAt(x, left, width, gap, cols) - column + 1, 1, cols - column + 1);
}

/** Turn the default packed layout into explicit columns, from where each card
 * sits on screen right now (`lefts`, in px), so nothing jumps around. Ids not in
 * `lefts` keep whatever column they had. */
export function freezeColumns(a: Arrangement, lefts: Record<string, number>, gridLeft: number, gridWidth: number, visualCols: number): Arrangement {
	const out = copyArrangement(a);
	const n = Math.max(1, visualCols);
	for (const [id, left] of Object.entries(lefts)) {
		out.columns[id] = clamp(Math.floor((left - gridLeft + 2) / (gridWidth / n)) + 1, 1, MAX_COLS);
		out.spans[id] = 1;
	}
	return out;
}

/** Rows a card of height `h` takes in a grid of `unit`-px rows (cards keep a
 * `gap` below them). Lets the column grid pack like the default layout. */
export function rowSpan(h: number, gap: number, unit: number): number {
	return Math.max(1, Math.ceil((h + gap) / unit));
}

/** Same layout? Compares only what's shown: order of `visible`, columns, spans. */
export function sameArrangement(a: Arrangement, b: Arrangement, visible: string[]): boolean {
	const oa = a.order.filter((id) => visible.includes(id)).join("|");
	const ob = b.order.filter((id) => visible.includes(id)).join("|");
	if (oa !== ob) return false;
	return visible.every((id) => columnOf(a, id) === columnOf(b, id) && spanOf(a, id) === spanOf(b, id));
}
