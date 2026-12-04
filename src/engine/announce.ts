// What a screen reader user is told while moving a row, and where the keyboard focus goes after a drop.
// The engine knows positions, not words: the widget (or the harness) turns a MoveEvent into text in the user's
// language, and the engine puts that text in one live region shared by every list on the page.

import { items } from "./registry";

/** Something happened to a row being moved, reported to `ItemOptions.describe`. */
export interface MoveEvent {
    /**
     * lift: picked up with the keyboard. move: moved to another place with the keyboard. drop: put down at a new
     * place. cancel: put back where it was. refused: the drop was not saved, and the row went back.
     */
    kind: "lift" | "move" | "drop" | "cancel" | "refused";
    /** 1-based place in the list the row is in (or goes to), counting the row itself. */
    position: number;
    /** How many places that list has, the row included. */
    count: number;
    /** True when the row went to, or is over, another list than the one it came from. */
    otherList: boolean;
    /** The name of the drop zone the row is in or goes to (its label, else its key); empty without drop zones. */
    list: string;
}

const REGION_ID = "dragdrop-live-region";

/** The one live region of the page, made the first time something is said. */
function region(): HTMLElement {
    let el = document.getElementById(REGION_ID);
    if (!el) {
        el = document.createElement("div");
        el.id = REGION_ID;
        el.className = "dragdrop-live-region";
        // Assertive: a move is the answer to a key the user just pressed, it must not wait for other speech.
        el.setAttribute("aria-live", "assertive");
        el.setAttribute("aria-atomic", "true");
        el.setAttribute("role", "status");
        // Visually hidden, in case the widget's CSS is not on the page (the harness, a custom theme).
        el.style.cssText =
            "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0;";
        document.body.appendChild(el);
    }
    return el;
}

let clearing = 0;

/** Says `text` to screen readers. The same text twice in a row is said twice (pressing an arrow at the end). */
export function say(text: string | undefined): void {
    if (!text) {
        return;
    }
    const el = region();
    window.clearTimeout(clearing);
    // A change is what a screen reader announces: empty first, then the text on the next task.
    el.textContent = "";
    window.setTimeout(() => {
        el.textContent = text;
        // Cleared again after a while, so a user browsing the page later does not come across an old message.
        clearing = window.setTimeout(() => {
            el.textContent = "";
        }, 7000);
    }, 50);
}

/** Tells the row's widget what happened, and says what it makes of it. */
export function report(row: HTMLElement, event: MoveEvent): void {
    const entry = items.get(row);
    const describe = entry && entry.options.describe;
    if (describe) {
        say(describe(event));
    }
}

/** How long after a keyboard drop the focus is kept on the row's grip while the list re-renders. */
const KEEP_FOCUS_MS = 8000;

let stopKeeping: (() => void) | null = null;

/**
 * After a keyboard drop the list re-renders with the row at its new place. A browser takes the focus away from an
 * element that is moved in the page, so the user would land at the top of the page. For a while after the drop,
 * whenever the focus has fallen back to the page, it goes back to the row's grip. It stops as soon as the user
 * puts the focus or the pointer anywhere else.
 *
 * @param key the row's item key: when the list renders the row as a new element, that is how it is found
 */
export function keepFocus(row: HTMLElement, key: string): void {
    if (stopKeeping) {
        stopKeeping();
    }
    const deadline = Date.now() + KEEP_FOCUS_MS;
    let frame = 0;
    const handleOf = (): HTMLElement | null => {
        const entry = items.get(row);
        if (entry && row.isConnected) {
            return entry.options.handle;
        }
        if (key !== "") {
            for (const other of items.values()) {
                if (other.options.key === key && other.row.isConnected) {
                    return other.options.handle;
                }
            }
        }
        return null;
    };
    const stop = (): void => {
        window.cancelAnimationFrame(frame);
        document.removeEventListener("pointerdown", stop, true);
        if (stopKeeping === stop) {
            stopKeeping = null;
        }
    };
    const check = (): void => {
        const handle = handleOf();
        const active = document.activeElement;
        const lost = !active || active === document.body || active === document.documentElement;
        if (!lost && active !== handle) {
            // The user went elsewhere.
            stop();
            return;
        }
        if (lost && handle && handle.isConnected) {
            handle.focus({ preventScroll: true });
        }
        if (Date.now() > deadline) {
            stop();
            return;
        }
        frame = window.requestAnimationFrame(check);
    };
    document.addEventListener("pointerdown", stop, true);
    stopKeeping = stop;
    frame = window.requestAnimationFrame(check);
}
