import { ReactElement, RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Big from "big.js";
import { ActionValue } from "mendix";
import { DragDropContainerProps } from "../typings/DragDropProps";
import {
    actionFinished,
    DEFAULT_ROW_SELECTOR,
    DropInfo,
    EASINGS,
    ItemHandle,
    ItemOptions,
    MoveChoice,
    MoveEvent,
    registerItem,
    registerZone,
    ZoneHandle,
    ZoneOptions
} from "./engine";
import { Grip } from "./components/Grip";
import { MoveMenu, MoveMenuItem } from "./components/MoveMenu";
import "./ui/DragDrop.css";

/**
 * A sort value between the neighbours at the drop position: the average of both, one less than the row below,
 * one more than the row above, or 0 in an empty list. Undefined when the rows carry no sort value.
 */
function sortValueBetween(info: DropInfo): Big | undefined {
    const above = info.afterSortValue !== undefined ? new Big(info.afterSortValue) : undefined;
    const below = info.beforeSortValue !== undefined ? new Big(info.beforeSortValue) : undefined;
    if (above && below) {
        return above.plus(below).div(2);
    }
    if (below) {
        return below.minus(1);
    }
    if (above) {
        return above.plus(1);
    }
    return info.emptyTarget ? new Big(0) : undefined;
}

function runRowDrop(action: DragDropContainerProps["onDrop"], info: DropInfo): boolean {
    if (!action || !action.canExecute || action.isExecuting) {
        return false;
    }
    action.execute({
        newIndex: new Big(info.newIndex),
        newSortValue: sortValueBetween(info),
        toZoneKey: info.toZoneKey,
        fromZoneKey: info.fromZoneKey,
        afterKey: info.afterKey,
        beforeKey: info.beforeKey
    });
    return true;
}

function runZoneDrop(action: DragDropContainerProps["onZoneDrop"], info: DropInfo): boolean {
    if (!action || !action.canExecute || action.isExecuting) {
        return false;
    }
    action.execute({
        draggedKey: info.draggedKey,
        fromZoneKey: info.fromZoneKey,
        afterKey: info.afterKey,
        beforeKey: info.beforeKey,
        newIndex: new Big(info.newIndex),
        newSortValue: sortValueBetween(info)
    });
    return true;
}

/**
 * Tells the engine when a drop action stops running, so a preview nothing confirms is undone soon.
 *
 * @param owner the row or drop zone the action belongs to, so the engine knows which drop it was
 */
function useActionFinished(action: ActionValue<any> | undefined, owner: RefObject<HTMLElement | null>): void {
    const executing = !!action && action.isExecuting;
    const wasExecuting = useRef(false);
    useEffect(() => {
        if (wasExecuting.current && !executing) {
            actionFinished(owner.current || undefined);
        }
        wasExecuting.current = executing;
    }, [executing]);
}

const DEFAULT_LABELS: Record<string, string> = {
    nl: "Sleep om de volgorde te wijzigen",
    de: "Ziehen, um die Reihenfolge zu ändern",
    en: "Drag to reorder"
};

const LOCKED_LABELS: Record<string, string> = {
    nl: "Je hebt geen rechten om de volgorde te wijzigen",
    de: "Sie haben keine Berechtigung, die Reihenfolge zu ändern",
    en: "You don't have permission to change the order"
};

const INSTRUCTIONS: Record<string, string> = {
    nl: "Druk op Spatie of Enter om op te pakken en gebruik dan de pijltjestoetsen om te verplaatsen. Shift+F10 opent een menu met meer verplaatsingen.",
    de: "Drücken Sie die Leertaste oder Eingabe zum Aufnehmen und verschieben Sie dann mit den Pfeiltasten. Umschalt+F10 öffnet ein Menü mit weiteren Verschiebungen.",
    en: "Press Space or Enter to pick up, then use the arrow keys to move. Shift+F10 opens a menu with more moves."
};

interface MenuTexts {
    up: string;
    down: string;
    first: string;
    last: string;
    /** {list} is the name of the drop zone. */
    zone: string;
}

const MENU: Record<string, MenuTexts> = {
    nl: {
        up: "Eén omhoog",
        down: "Eén omlaag",
        first: "Helemaal bovenaan",
        last: "Helemaal onderaan",
        zone: "Naar {list}"
    },
    de: {
        up: "Eins nach oben",
        down: "Eins nach unten",
        first: "Ganz nach oben",
        last: "Ganz nach unten",
        zone: "Nach {list}"
    },
    en: { up: "Move up", down: "Move down", first: "Move to top", last: "Move to bottom", zone: "Move to {list}" }
};

type Announcements = Record<MoveEvent["kind"] | "otherList", string>;

/** What a screen reader says while a row moves. {position} and {count} are filled in. */
const ANNOUNCEMENTS: Record<string, Announcements> = {
    nl: {
        lift: "Opgepakt, positie {position} van {count}. Verplaats met de pijltjestoetsen, zet neer met Spatie of Enter, annuleer met Escape.",
        move: "Positie {position} van {count}.",
        drop: "Neergezet op positie {position} van {count}.",
        otherList: "Verplaatst naar {list}, positie {position} van {count}.",
        cancel: "Verplaatsen geannuleerd, terug op positie {position} van {count}.",
        refused: "Het verplaatsen is niet opgeslagen. Terug op positie {position} van {count}."
    },
    de: {
        lift: "Aufgenommen, Position {position} von {count}. Mit den Pfeiltasten verschieben, mit Leertaste oder Eingabe ablegen, mit Escape abbrechen.",
        move: "Position {position} von {count}.",
        drop: "Abgelegt an Position {position} von {count}.",
        otherList: "Nach {list} verschoben, Position {position} von {count}.",
        cancel: "Verschieben abgebrochen, zurück an Position {position} von {count}.",
        refused: "Die Verschiebung wurde nicht gespeichert. Zurück an Position {position} von {count}."
    },
    en: {
        lift: "Picked up, position {position} of {count}. Use the arrow keys to move, Space or Enter to drop, Escape to cancel.",
        move: "Position {position} of {count}.",
        drop: "Dropped at position {position} of {count}.",
        otherList: "Moved to {list}, position {position} of {count}.",
        cancel: "Move cancelled, back at position {position} of {count}.",
        refused: "The move was not saved. Back at position {position} of {count}."
    }
};

/** The language of the user's session, as a two-letter code. */
function language(): string {
    const session = (window as any).mx && (window as any).mx.session;
    const locale = session && session.sessionData && session.sessionData.locale;
    const code: string = (locale && locale.code) || document.documentElement.lang || "en";
    return code.slice(0, 2).toLowerCase();
}

/** A built-in text in the language of the user's session. */
function builtIn<T>(labels: Record<string, T>): T {
    return labels[language()] || labels.en;
}

/** The built-in announcement for a move, in the language of the user's session. */
function describeMove(event: MoveEvent): string {
    const texts = builtIn(ANNOUNCEMENTS);
    const template = event.kind === "drop" && event.otherList ? texts.otherList : texts[event.kind];
    return template
        .replace("{list}", event.list || "?")
        .replace("{position}", String(event.position))
        .replace("{count}", String(event.count));
}

function classes(...names: Array<string | undefined>): string {
    return names.filter(Boolean).join(" ");
}

const warned = new Set<string>();

/** Tells the app's developer, once per page, why a list does not do what they expect. */
function warnOnce(message: string): void {
    if (!warned.has(message)) {
        warned.add(message);
        console.warn(`DragDrop: ${message}`);
    }
}

const NO_ACTION =
    "the new order is not saved. With automatic sequencing, set On drop (Events tab) to 'Save changes', or to a flow that commits the row.";
const NO_ATTRIBUTE = "pick a Sort attribute: without it the widget has no order to change.";
const READ_ONLY =
    "the sort attribute is read-only for this user (access rules, or a data view that is not editable), so the rows cannot be reordered. Give the role write access to it, or use manual sequencing with a microflow.";

/** How long a row's new sort value may take to show up, and its save to finish, before the drop moves on. */
const SAVE_TIMEOUT_MS = 4000;

interface PendingSave {
    value: Big;
    index: number;
    done: () => void;
    /** "set": waiting for the new value to show up; "saving": the action runs. */
    phase: "set" | "saving";
    seenRunning: boolean;
    timer: number;
}

/** Handle role: sits in a row, draws the grip and makes that row draggable. */
function RowHandle(props: DragDropContainerProps): ReactElement {
    const anchor = useRef<HTMLSpanElement>(null);
    const registration = useRef<ItemHandle | null>(null);
    const owner = useRef<HTMLElement | null>(null);
    const instructionsId = useId();
    const [menu, setMenu] = useState<MoveMenuItem[] | null>(null);
    const saving = useRef<PendingSave | null>(null);
    const latest = useRef(props);
    latest.current = props;

    const advanced = props.advanced === "yes";
    const automatic = !advanced || props.sequencing === "automatic";
    const sort = props.sortAttribute;
    const whole = props.dragBy === "row";
    // Without the whole row as a surface the grip is the only way to drag, so it is always shown then. A hidden
    // grip is still there for the keyboard: it shows when it gets the focus.
    const grip = props.showHandle || !whole;
    // Automatic sequencing writes the sort attribute, so a user who may not write it cannot reorder.
    const locked = automatic && !!sort && sort.status === "available" && sort.readOnly;
    const disabled = locked || (advanced && props.disabled ? props.disabled.value === true : false);
    const selector = (advanced && props.rowSelector && props.rowSelector.trim()) || DEFAULT_ROW_SELECTOR;
    const label = locked
        ? builtIn(LOCKED_LABELS)
        : advanced && props.handleLabel && props.handleLabel.value
        ? props.handleLabel.value
        : builtIn(DEFAULT_LABELS);
    if (locked) {
        warnOnce(READ_ONLY);
    }

    /** One row's save is over (done, refused or given up on): the engine can go on. */
    const finishSave = (): void => {
        const current = saving.current;
        if (current) {
            saving.current = null;
            window.clearTimeout(current.timer);
            current.done();
        }
    };

    /** Automatic sequencing: this row gets another sort value, and On drop saves it. */
    const assign = (value: string, index: number, done: () => void): boolean => {
        const attribute = latest.current.sortAttribute;
        const action = latest.current.onDrop;
        if (!attribute || attribute.readOnly || !action || !action.canExecute) {
            return false;
        }
        finishSave();
        saving.current = {
            value: new Big(value),
            index,
            done,
            phase: "set",
            seenRunning: false,
            timer: window.setTimeout(finishSave, SAVE_TIMEOUT_MS)
        };
        attribute.setValue(new Big(value));
        return true;
    };

    const canAssign = automatic && !!sort && !sort.readOnly && !!props.onDrop && props.onDrop.canExecute;

    const options = (): ItemOptions => ({
        group: advanced ? props.group : "default",
        key: advanced && props.itemKey && props.itemKey.value ? props.itemKey.value : "",
        sortValue: sort && sort.value !== undefined ? sort.value.toString() : undefined,
        disabled,
        handle: anchor.current,
        whole,
        optimistic: true,
        animate: props.animateChanges,
        duration: props.duration,
        easing: EASINGS[props.animationFlow],
        drop: automatic
            ? () => {
                  // Reached when the rows cannot be numbered: say why, and let the row slide back.
                  warnOnce(latest.current.sortAttribute ? NO_ACTION : NO_ATTRIBUTE);
                  return false;
              }
            : info => runRowDrop(latest.current.onDrop, info),
        assign: canAssign ? assign : null,
        describe: describeMove
    });

    // The row is rendered by the list around this widget, so it is found in the DOM, not passed in.
    useLayoutEffect(() => {
        const row = anchor.current ? anchor.current.closest<HTMLElement>(selector) : null;
        if (!row) {
            console.warn(`DragDrop: the handle is not inside a row matching "${selector}".`);
            return undefined;
        }
        const handle = registerItem(row, options());
        registration.current = handle;
        owner.current = row;
        return () => {
            handle.unregister();
            registration.current = null;
            owner.current = null;
        };
    }, [selector]);

    useLayoutEffect(() => {
        if (registration.current) {
            registration.current.update(options());
        }
    });

    // A save in two steps: the new value has to show up in this row first, then the action stores it.
    useEffect(() => {
        const current = saving.current;
        if (!current) {
            return;
        }
        const action = props.onDrop;
        if (current.phase === "set") {
            if (sort && sort.value !== undefined && sort.value.eq(current.value) && action && !action.isExecuting) {
                if (!action.canExecute) {
                    finishSave();
                    return;
                }
                current.phase = "saving";
                action.execute({
                    newIndex: new Big(current.index),
                    newSortValue: current.value,
                    toZoneKey: undefined,
                    fromZoneKey: undefined,
                    afterKey: undefined,
                    beforeKey: undefined
                });
            }
            return;
        }
        if (action && action.isExecuting) {
            current.seenRunning = true;
        } else if (current.seenRunning || !action) {
            finishSave();
        }
    });

    useEffect(() => finishSave, []);

    useActionFinished(props.onDrop, owner);

    /** The moves this row can make now, for the menu; null when it cannot be moved now. */
    const openMenu = (): void => {
        const moves = registration.current && !disabled ? registration.current.moveOptions() : null;
        if (!moves || moves.index < 0) {
            return;
        }
        const texts = builtIn(MENU);
        const first = moves.index === 0;
        const last = moves.index === moves.count - 1;
        setMenu([
            { label: texts.up, choice: "up", disabled: first },
            { label: texts.down, choice: "down", disabled: last },
            { label: texts.first, choice: "first", disabled: first },
            { label: texts.last, choice: "last", disabled: last },
            ...moves.zones.map(zone => ({
                label: texts.zone.replace("{list}", zone.label || "?"),
                choice: { zone: zone.el } as MoveChoice,
                disabled: false
            }))
        ]);
    };

    return (
        <>
            <span
                ref={anchor}
                className={classes(
                    "dragdrop-handle",
                    grip ? undefined : "dragdrop-handle--hidden",
                    locked ? "dragdrop-handle--locked" : undefined,
                    props.class
                )}
                style={props.style}
                role="button"
                // Also when the row cannot be moved: a keyboard user then still hears why (the label says so).
                tabIndex={props.tabIndex ?? 0}
                aria-label={label}
                aria-describedby={disabled ? undefined : instructionsId}
                aria-disabled={disabled || undefined}
                aria-pressed={disabled ? undefined : false}
                aria-haspopup={disabled ? undefined : "menu"}
                aria-expanded={disabled ? undefined : menu !== null}
                title={label}
                onKeyDown={event => {
                    const key = event.nativeEvent;
                    // The usual keys for a context menu; Alt+Down as on a menu button.
                    if (
                        key.key === "ContextMenu" ||
                        (key.shiftKey && key.key === "F10") ||
                        (key.altKey && key.key === "ArrowDown")
                    ) {
                        event.preventDefault();
                        event.stopPropagation();
                        openMenu();
                        return;
                    }
                    if (registration.current) {
                        registration.current.keyDown(event.nativeEvent);
                        // A key the drag used is not also a key for the list around it: a Gallery or Data grid 2 moves
                        // the focus to the next row on an arrow key, which would end the drag.
                        if (event.nativeEvent.defaultPrevented) {
                            event.stopPropagation();
                        }
                    }
                }}
                onBlur={() => registration.current && registration.current.focusLost()}
                onClick={event => {
                    // A click without a drag (a drag never ends in a click): the moves as a menu, for whoever does not
                    // drag. It is not the row's click either.
                    event.stopPropagation();
                    if (menu) {
                        setMenu(null);
                    } else {
                        openMenu();
                    }
                }}
                onContextMenu={event => {
                    if (!disabled) {
                        event.preventDefault();
                        openMenu();
                    }
                }}
            >
                <Grip />
                <span id={instructionsId} className="dragdrop-visually-hidden">
                    {builtIn(INSTRUCTIONS)}
                </span>
            </span>
            {menu && anchor.current ? (
                <MoveMenu
                    anchor={anchor.current}
                    label={label}
                    items={menu}
                    onClose={() => setMenu(null)}
                    onChoose={choice => {
                        setMenu(null);
                        if (registration.current) {
                            registration.current.move(choice);
                        }
                    }}
                />
            ) : null}
        </>
    );
}

/** Drop zone role: an area rows of the same group can be dropped in (a lane, a group, an empty list). */
function DropZone(props: DragDropContainerProps): ReactElement {
    const wrapper = useRef<HTMLDivElement>(null);
    const anchor = useRef<HTMLSpanElement>(null);
    const registration = useRef<ZoneHandle | null>(null);
    const owner = useRef<HTMLElement | null>(null);
    const latest = useRef(props);
    latest.current = props;

    const attached = props.zoneTarget === "selector";
    const selector = attached && props.targetSelector ? props.targetSelector.trim() : "";

    const options = (): ZoneOptions => ({
        group: props.group,
        key: props.zoneKey && props.zoneKey.value ? props.zoneKey.value : "",
        label: props.zoneLabel && props.zoneLabel.value ? props.zoneLabel.value : "",
        disabled: props.disabled ? props.disabled.value === true : false,
        optimistic: true,
        animate: props.animateChanges,
        drop: info => runZoneDrop(latest.current.onZoneDrop, info)
    });

    useLayoutEffect(() => {
        let el: HTMLElement | null = null;
        if (!attached) {
            el = wrapper.current;
        } else if (selector && anchor.current) {
            try {
                el = anchor.current.closest<HTMLElement>(selector);
            } catch {
                el = null; // not a valid selector
            }
        }
        if (!el) {
            console.warn(`DragDrop: no element around the drop zone matches "${selector}".`);
            return undefined;
        }
        const handle = registerZone(el, options());
        registration.current = handle;
        owner.current = el;
        return () => {
            handle.unregister();
            registration.current = null;
            owner.current = null;
        };
    }, [attached, selector]);

    useLayoutEffect(() => {
        if (registration.current) {
            registration.current.update(options());
        }
    });

    useActionFinished(props.onZoneDrop, owner);

    if (attached) {
        return <span ref={anchor} className="dragdrop-anchor" aria-hidden="true" />;
    }
    return (
        <div ref={wrapper} className={classes("dragdrop-zone", props.class)} style={props.style}>
            {props.content}
        </div>
    );
}

export function DragDrop(props: DragDropContainerProps): ReactElement {
    // Without the advanced settings the widget is a handle; the drop zone is an advanced role.
    return props.advanced === "yes" && props.role === "zone" ? <DropZone {...props} /> : <RowHandle {...props} />;
}
