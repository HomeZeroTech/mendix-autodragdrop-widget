import { KeyboardEvent as ReactKeyboardEvent, ReactElement, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MoveChoice } from "../engine";

export interface MoveMenuItem {
    label: string;
    choice: MoveChoice;
    disabled: boolean;
}

interface MoveMenuProps {
    /** The grip the menu belongs to: the menu opens next to it, and the focus goes back to it. */
    anchor: HTMLElement;
    label: string;
    items: MoveMenuItem[];
    onChoose: (choice: MoveChoice) => void;
    onClose: () => void;
}

/**
 * The moves of a row as a menu, for whoever does not drag (WCAG 2.5.7): a click on the grip opens it, and it also
 * gives keyboard users moves to other lists. It follows the WAI-ARIA menu pattern: the arrow keys, Home and End go
 * through the items, Enter or Space chooses, Escape and Tab close it.
 */
/** Closes the menu that is open now: only one is open on the page at a time. */
let closeOpenMenu: (() => void) | null = null;

export function MoveMenu(props: MoveMenuProps): ReactElement {
    const menu = useRef<HTMLDivElement>(null);
    const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
    const latest = useRef(props);
    latest.current = props;

    // Below the grip, or above it when there is no room below; fixed, so a list that clips its rows does not cut it.
    useLayoutEffect(() => {
        const grip = props.anchor.getBoundingClientRect();
        const box = menu.current ? menu.current.getBoundingClientRect() : { width: 0, height: 0 };
        const below = grip.bottom + 4;
        const top =
            below + box.height > window.innerHeight && grip.top - 4 - box.height > 0
                ? grip.top - 4 - box.height
                : below;
        const left = Math.max(4, Math.min(grip.left, window.innerWidth - box.width - 4));
        setPlace({ left, top });
    }, [props.anchor]);

    useEffect(() => {
        // Another row's menu that is still open goes first.
        if (closeOpenMenu) {
            closeOpenMenu();
        }
        const closeThis = (): void => latest.current.onClose();
        closeOpenMenu = closeThis;
        const outside = (event: Event): void => {
            const target = event.target as Node;
            if (menu.current && !menu.current.contains(target) && !latest.current.anchor.contains(target)) {
                latest.current.onClose();
            }
        };
        // The page moved under the menu: it would point at the wrong row.
        const moved = (event: Event): void => {
            if (!menu.current || !menu.current.contains(event.target as Node)) {
                latest.current.onClose();
            }
        };
        // Escape closes the menu wherever the focus is, before the page or the list around it sees the key.
        const escape = (event: KeyboardEvent): void => {
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                latest.current.onClose();
                latest.current.anchor.focus({ preventScroll: true });
            }
        };
        // The focus left the menu (Tab, a click elsewhere, a screen reader moving on): it closes.
        const left = (event: FocusEvent): void => {
            const next = event.relatedTarget as Node | null;
            if (next && menu.current && !menu.current.contains(next)) {
                latest.current.onClose();
            }
        };
        const el = menu.current;
        document.addEventListener("pointerdown", outside, true);
        window.addEventListener("keydown", escape, true);
        if (el) {
            el.addEventListener("focusout", left);
        }
        window.addEventListener("scroll", moved, true);
        window.addEventListener("resize", moved);
        return () => {
            if (closeOpenMenu === closeThis) {
                closeOpenMenu = null;
            }
            document.removeEventListener("pointerdown", outside, true);
            window.removeEventListener("keydown", escape, true);
            if (el) {
                el.removeEventListener("focusout", left);
            }
            window.removeEventListener("scroll", moved, true);
            window.removeEventListener("resize", moved);
        };
    }, []);

    // The first item gets the focus once the menu is placed: a hidden element cannot take it.
    const placed = place !== null;
    useEffect(() => {
        const first =
            placed && menu.current
                ? menu.current.querySelector<HTMLElement>("[role='menuitem']:not([aria-disabled='true'])")
                : null;
        if (first) {
            first.focus({ preventScroll: true });
        }
    }, [placed]);

    const close = (): void => {
        props.onClose();
        props.anchor.focus({ preventScroll: true });
    };

    const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
        const all = menu.current ? Array.from(menu.current.querySelectorAll<HTMLElement>("[role='menuitem']")) : [];
        const enabled = all.filter(item => item.getAttribute("aria-disabled") !== "true");
        const at = enabled.indexOf(document.activeElement as HTMLElement);
        let next: HTMLElement | undefined;
        switch (event.key) {
            case "ArrowDown":
                next = enabled[(at + 1) % enabled.length];
                break;
            case "ArrowUp":
                next = enabled[(at - 1 + enabled.length) % enabled.length];
                break;
            case "Home":
                next = enabled[0];
                break;
            case "End":
                next = enabled[enabled.length - 1];
                break;
            case "Escape":
            case "Tab":
                event.preventDefault();
                close();
                break;
            default:
                return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (next) {
            next.focus();
        }
    };

    return createPortal(
        <div
            ref={menu}
            className="dragdrop-menu"
            role="menu"
            aria-label={props.label}
            style={place ? { left: place.left, top: place.top } : { left: 0, top: 0, visibility: "hidden" }}
            onKeyDown={onKeyDown}
        >
            {props.items.map((item, i) => (
                <div
                    key={i}
                    className="dragdrop-menu-item"
                    role="menuitem"
                    tabIndex={-1}
                    aria-disabled={item.disabled || undefined}
                    onClick={event => {
                        event.stopPropagation();
                        if (!item.disabled) {
                            props.anchor.focus({ preventScroll: true });
                            props.onChoose(item.choice);
                        }
                    }}
                    onKeyDown={event => {
                        if ((event.key === "Enter" || event.key === " ") && !item.disabled) {
                            event.preventDefault();
                            event.stopPropagation();
                            props.anchor.focus({ preventScroll: true });
                            props.onChoose(item.choice);
                        }
                    }}
                >
                    {item.label}
                </div>
            ))}
        </div>,
        document.body
    );
}
