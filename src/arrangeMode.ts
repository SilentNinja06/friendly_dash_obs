import { setIcon } from "obsidian";
import {
	MAX_COLS,
	type Arrangement,
	columnAt,
	columnOf,
	copyArrangement,
	freezeColumns,
	lastInColumn,
	moveId,
	rowSpan,
	sameArrangement,
	spanFor,
	spanOf,
} from "./core/arrange";

/**
 * Arrange mode: drag a card's handle to move it, drag its right edge to make it
 * wider or narrower. Edits a copy of the layout and hands it back on Done; the
 * caller saves it the same way the settings tab does. Cancel changes nothing.
 * Shared verbatim by MERIDIAN Dash and the Daily Dashboard.
 */

const ROW_UNIT = 4; // px; must match grid-auto-rows in styles.css

export interface ArrangeCard {
	id: string;
	host: HTMLElement;
	title: string;
}

export interface ArrangeOptions {
	/** The scrolling dashboard root (gets the edit bar and auto-scroll). */
	root: HTMLElement;
	grid: HTMLElement;
	/** The cards on screen, in their current order. */
	cards: ArrangeCard[];
	model: Arrangement;
	/** Whether the grid is already in explicit columns. */
	configured: boolean;
	/** Wide enough for columns. Narrow (phone): reorder only. */
	wide: boolean;
	onDone(model: Arrangement, changed: boolean): void;
	onCancel(): void;
}

/** Pack an explicit-column grid like the default layout: each card takes as many
 * small rows as it is tall, so short cards don't leave gaps beside tall ones.
 * Returns a function that stops watching. Safe to call on any grid; it only has
 * an effect where styles.css makes the grid a column grid. */
export function packGrid(grid: HTMLElement): () => void {
	const gapOf = () => parseFloat(getComputedStyle(grid).columnGap) || 14;
	const fit = (el: HTMLElement) => {
		if (!el.classList.contains("dash-panel")) return;
		el.style.gridRowEnd = `span ${rowSpan(el.offsetHeight, gapOf(), ROW_UNIT)}`;
	};
	const ro = new ResizeObserver((entries) => {
		for (const e of entries) fit(e.target as HTMLElement);
	});
	const watch = () => {
		for (const el of Array.from(grid.children) as HTMLElement[]) if (el.classList.contains("dash-panel")) ro.observe(el);
	};
	watch();
	const mo = new MutationObserver(() => watch());
	mo.observe(grid, { childList: true });
	return () => {
		ro.disconnect();
		mo.disconnect();
		for (const el of Array.from(grid.children) as HTMLElement[]) el.style.gridRowEnd = "";
	};
}

export class ArrangeMode {
	private model: Arrangement;
	private baseline: Arrangement;
	private bar: HTMLElement;
	private guides: HTMLElement | null = null;
	private drop: HTMLElement;
	private ghost: HTMLElement | null = null;
	private unpack: (() => void) | null = null;
	private scrollRaf = 0;
	private scrollDir = 0;
	private cleanups: (() => void)[] = [];
	private visible: string[];

	constructor(private o: ArrangeOptions) {
		this.visible = o.cards.filter((c) => !c.host.hasClass("dash-panel-absent")).map((c) => c.id);
		let model = copyArrangement(o.model);
		if (o.wide && !o.configured) {
			// Freeze where cards sit now, so switching to columns doesn't move them.
			const g = o.grid.getBoundingClientRect();
			const lefts: Record<string, number> = {};
			for (const c of o.cards) if (this.visible.includes(c.id)) lefts[c.id] = c.host.getBoundingClientRect().left;
			const cols = new Set(Object.values(lefts).map((l) => Math.round(l))).size;
			model = freezeColumns(model, lefts, g.left, g.width, Math.min(MAX_COLS, cols));
		}
		this.model = model;
		this.baseline = copyArrangement(model);

		o.root.addClass("dash-arranging");
		this.bar = this.buildBar();
		o.grid.before(this.bar);
		if (o.wide) {
			o.grid.addClass("dash-grid-cols");
			o.grid.style.setProperty("--dash-cols", String(MAX_COLS));
			this.guides = createDiv({ cls: "dash-arrange-guides" });
			o.grid.prepend(this.guides); // behind the cards
			for (let i = 0; i < MAX_COLS; i++) this.guides.createDiv({ cls: "dash-arrange-guide" });
			this.unpack = packGrid(o.grid);
		}
		this.drop = o.grid.createDiv({ cls: "dash-arrange-drop" });
		for (const c of o.cards) this.decorate(c);
		this.apply();

		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") this.cancel();
		};
		document.addEventListener("keydown", onKey);
		this.cleanups.push(() => document.removeEventListener("keydown", onKey));
	}

	destroy(): void {
		for (const f of this.cleanups.splice(0)) f();
		this.unpack?.();
		cancelAnimationFrame(this.scrollRaf);
		this.ghost?.remove();
		this.bar.remove();
		this.guides?.remove();
		this.drop.remove();
		this.o.root.removeClass("dash-arranging");
		for (const c of this.o.cards) c.host.querySelector(":scope > .dash-arrange-overlay")?.remove();
	}

	private done(): void {
		const changed = !sameArrangement(this.model, this.baseline, this.visible);
		this.destroy();
		this.o.onDone(this.model, changed);
	}

	private cancel(): void {
		this.destroy();
		this.o.onCancel();
	}

	private buildBar(): HTMLElement {
		const bar = createDiv({ cls: "dash-arrange-bar" });
		bar.createDiv({
			cls: "dash-arrange-hint",
			text: this.o.wide
				? "Drag a card by its handle to move it, into any column. Drag its right edge to make it wider or narrower."
				: "Drag a card by its handle to move it.",
		});
		const btns = bar.createDiv({ cls: "dash-arrange-btns" });
		btns.createEl("button", { cls: "dash-btn", text: "Cancel" }).addEventListener("click", () => this.cancel());
		btns.createEl("button", { cls: "dash-btn dash-btn-primary", text: "Done" }).addEventListener("click", () => this.done());
		return bar;
	}

	private decorate(c: ArrangeCard): void {
		const overlay = c.host.createDiv({ cls: "dash-arrange-overlay" });
		const grip = overlay.createDiv({ cls: "dash-arrange-grip", attr: { "aria-label": `Move ${c.title}` } });
		setIcon(grip.createSpan({ cls: "dash-arrange-grip-icon" }), "grip-vertical");
		grip.createSpan({ cls: "dash-arrange-grip-title", text: c.title });
		grip.addEventListener("pointerdown", (e) => this.startMove(e, c));
		if (this.o.wide) {
			const edge = overlay.createDiv({ cls: "dash-arrange-resize", attr: { "aria-label": `Resize ${c.title}` } });
			edge.createDiv({ cls: "dash-arrange-resize-bar" });
			edge.addEventListener("pointerdown", (e) => this.startResize(e, c));
		}
	}

	/** Put the cards in model order and columns. */
	private apply(): void {
		const byId = new Map(this.o.cards.map((c) => [c.id, c]));
		const ordered = this.model.order.filter((id) => byId.has(id));
		for (const id of ordered) this.o.grid.insertBefore(byId.get(id)!.host, this.drop);
		if (!this.o.wide) return;
		for (const id of ordered) {
			const h = byId.get(id)!.host;
			h.style.gridColumn = `${columnOf(this.model, id)} / span ${spanOf(this.model, id)}`;
			const label = h.querySelector<HTMLElement>(".dash-arrange-grip-title");
			const span = spanOf(this.model, id);
			if (label) label.dataset.span = span > 1 ? `${span} wide` : "";
		}
	}

	private gap(): number {
		return parseFloat(getComputedStyle(this.o.grid).columnGap) || 14;
	}

	// ------------------------------------------------------------- moving

	private startMove(e: PointerEvent, c: ArrangeCard): void {
		if (e.button !== 0) return;
		e.preventDefault();
		const grip = e.currentTarget as HTMLElement;
		grip.setPointerCapture(e.pointerId);
		c.host.addClass("is-dragging");
		this.ghost = this.o.root.createDiv({ cls: "dash-arrange-ghost", text: c.title });
		let target: { id: string | null; after: boolean; col: number } | null = null;

		const move = (ev: PointerEvent) => {
			this.ghost?.setCssStyles({ left: `${ev.clientX + 12}px`, top: `${ev.clientY + 12}px` });
			target = this.hitTest(ev.clientX, ev.clientY, c.id);
			this.showDrop(target);
			this.autoScroll(ev.clientY);
		};
		const end = (ev: PointerEvent) => {
			grip.removeEventListener("pointermove", move);
			grip.removeEventListener("pointerup", end);
			grip.removeEventListener("pointercancel", end);
			this.stopScroll();
			c.host.removeClass("is-dragging");
			this.ghost?.remove();
			this.ghost = null;
			this.showDrop(null);
			if (ev.type === "pointerup" && target) this.commitMove(c.id, target);
		};
		grip.addEventListener("pointermove", move);
		grip.addEventListener("pointerup", end);
		grip.addEventListener("pointercancel", end);
	}

	/** Where a drop at (x, y) would go: before/after a card, or the end of a column. */
	private hitTest(x: number, y: number, self: string): { id: string | null; after: boolean; col: number } | null {
		const g = this.o.grid.getBoundingClientRect();
		const el = document.elementFromPoint(x, y) as HTMLElement | null;
		const host = el?.closest<HTMLElement>(".dash-panel");
		if (host && host.parentElement === this.o.grid && host.dataset.panel && host.dataset.panel !== self) {
			const r = host.getBoundingClientRect();
			const id = host.dataset.panel;
			return { id, after: y > r.top + r.height / 2, col: columnOf(this.model, id) };
		}
		if (x < g.left || x > g.right) return null;
		if (!this.o.wide) return y > g.bottom - 40 ? { id: null, after: true, col: 1 } : null;
		const col = columnAt(x, g.left, g.width, this.gap(), MAX_COLS);
		const others = this.visible.filter((v) => v !== self);
		const last = lastInColumn(this.model, others, col);
		return { id: last, after: true, col };
	}

	private showDrop(t: { id: string | null; after: boolean; col: number } | null): void {
		this.guides?.querySelectorAll(".dash-arrange-guide").forEach((g, i) => g.toggleClass("is-target", !!t && this.o.wide && i + 1 === t.col));
		if (!t || !t.id) {
			this.drop.removeClass("is-shown");
			return;
		}
		const host = this.o.cards.find((c) => c.id === t.id)?.host;
		if (!host) return void this.drop.removeClass("is-shown");
		const g = this.o.grid.getBoundingClientRect();
		const r = host.getBoundingClientRect();
		const half = this.gap() / 2;
		this.drop.addClass("is-shown");
		this.drop.setCssStyles({
			left: `${r.left - g.left}px`,
			width: `${r.width}px`,
			top: `${(t.after ? r.bottom + half : r.top - half) - g.top - 2}px`,
		});
	}

	private commitMove(id: string, t: { id: string | null; after: boolean; col: number }): void {
		this.model.order = moveId(this.model.order, id, t.id, t.after);
		if (this.o.wide) {
			this.model.columns[id] = t.col;
			this.model.spans[id] = Math.min(spanOf(this.model, id), MAX_COLS - t.col + 1);
		}
		this.apply();
	}

	private autoScroll(y: number): void {
		const r = this.o.root.getBoundingClientRect();
		const zone = 60;
		this.scrollDir = y < r.top + zone ? -1 : y > r.bottom - zone ? 1 : 0;
		if (this.scrollDir && !this.scrollRaf) {
			const step = () => {
				if (!this.scrollDir) {
					this.scrollRaf = 0;
					return;
				}
				this.o.root.scrollTop += this.scrollDir * 12;
				this.scrollRaf = requestAnimationFrame(step);
			};
			this.scrollRaf = requestAnimationFrame(step);
		}
	}

	private stopScroll(): void {
		this.scrollDir = 0;
		cancelAnimationFrame(this.scrollRaf);
		this.scrollRaf = 0;
	}

	// ----------------------------------------------------------- resizing

	private startResize(e: PointerEvent, c: ArrangeCard): void {
		if (e.button !== 0) return;
		e.preventDefault();
		const edge = e.currentTarget as HTMLElement;
		edge.setPointerCapture(e.pointerId);
		c.host.addClass("is-resizing");
		const col = columnOf(this.model, c.id);
		const move = (ev: PointerEvent) => {
			const g = this.o.grid.getBoundingClientRect();
			const span = spanFor(ev.clientX, g.left, g.width, this.gap(), MAX_COLS, col);
			if (span !== spanOf(this.model, c.id)) {
				this.model.spans[c.id] = span;
				this.apply();
			}
		};
		const end = () => {
			edge.removeEventListener("pointermove", move);
			edge.removeEventListener("pointerup", end);
			edge.removeEventListener("pointercancel", end);
			c.host.removeClass("is-resizing");
		};
		edge.addEventListener("pointermove", move);
		edge.addEventListener("pointerup", end);
		edge.addEventListener("pointercancel", end);
	}
}
