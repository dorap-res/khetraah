"use client";
import Image from "next/image";
import {
  Camera,
  CaretLeft,
  CaretRight,
  Images,
  X,
} from "@phosphor-icons/react";
import {
  Fragment,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type DragEventHandler,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { photoMentions } from "@/lib/chatPhotos";
import { replyBlocks, type ReplyLine, type ReplyList } from "@/lib/chatFormat";

// Stable keys per File, so removing photo 2 keeps the other previews (and their URLs) as
// they are. The same File twice in one list still gets two distinct keys.
const fileIds = new WeakMap<File, number>();
let lastFileId = 0;
function fileKeys(files: File[]): string[] {
  const seen = new Map<File, number>();
  return files.map((file) => {
    let id = fileIds.get(file);
    if (id === undefined) {
      id = ++lastFileId;
      fileIds.set(file, id);
    }
    const repeat = seen.get(file) ?? 0;
    seen.set(file, repeat + 1);
    return `${id}.${repeat}`;
  });
}

// One object URL per photo, shared by every preview that shows it (a strip, the viewer and
// its thumbnails) and revoked as soon as the last of them unmounts. Private media never
// goes through the image optimizer.
const previewUrls = new Map<File, { url: string; users: number }>();
function acquireUrl(file: File) {
  let entry = previewUrls.get(file);
  if (!entry) {
    entry = { url: URL.createObjectURL(file), users: 0 };
    previewUrls.set(file, entry);
  }
  entry.users += 1;
  return entry.url;
}
function releaseUrl(file: File) {
  const entry = previewUrls.get(file);
  if (!entry) return;
  entry.users -= 1;
  if (entry.users > 0) return;
  previewUrls.delete(file);
  URL.revokeObjectURL(entry.url);
}
function usePreviewUrl(file: File) {
  // A URL that another preview already holds can be shown on the first frame.
  const [url, setUrl] = useState(() => previewUrls.get(file)?.url ?? "");
  useEffect(() => {
    setUrl(acquireUrl(file));
    return () => releaseUrl(file);
  }, [file]);
  return url;
}

function Preview({
  file,
  label,
  fill = false,
}: {
  file: File;
  label: string;
  fill?: boolean;
}) {
  const url = usePreviewUrl(file);
  if (!url) return null;
  // Not draggable: a dragged preview would come back in as a new attachment.
  return fill ? (
    <Image
      unoptimized
      fill
      src={url}
      alt={label}
      loading="eager"
      draggable={false}
    />
  ) : (
    <Image
      unoptimized
      src={url}
      alt={label}
      width={112}
      height={112}
      draggable={false}
    />
  );
}

type Viewing = { index: number; opener: HTMLElement | null };

// Clicks on a modal dialog's ::backdrop target the dialog itself, outside its box.
function onBackdrop(event: {
  target: EventTarget;
  currentTarget: Element;
  clientX: number;
  clientY: number;
}) {
  if (event.target !== event.currentTarget) return false;
  const box = event.currentTarget.getBoundingClientRect();
  return (
    event.clientX < box.left ||
    event.clientX > box.right ||
    event.clientY < box.top ||
    event.clientY > box.bottom
  );
}

export function PhotoStrip({
  files,
  onRemove,
}: {
  files: File[];
  onRemove?: (index: number) => void;
}) {
  const { ui } = useLocale();
  const [viewing, setViewing] = useState<Viewing>();
  const root = useRef<HTMLDivElement>(null);
  const refocus = useRef<number | undefined>(undefined);
  // After a removal keep the keyboard on the strip instead of dropping focus on the page.
  useEffect(() => {
    const index = refocus.current;
    refocus.current = undefined;
    if (index === undefined) return;
    const buttons =
      root.current?.querySelectorAll<HTMLElement>(".remove-photo") ?? [];
    if (buttons.length) buttons[Math.min(index, buttons.length - 1)].focus();
  }, [files]);
  const remove = (index: number) => {
    if (files.length > 1) refocus.current = index;
    // The last photo takes the strip with it, so continue from the gallery button.
    else
      root.current
        ?.closest("form")
        ?.querySelector<HTMLElement>(".photo-add")
        ?.focus();
    onRemove?.(index);
  };
  if (!files.length) return null;
  const keys = fileKeys(files);
  return (
    <div className="photo-strip" role="group" aria-label={ui.photos} ref={root}>
      {files.map((file, i) => (
        <div className="photo-tile" key={keys[i]}>
          <button
            type="button"
            aria-label={`${ui.photo} ${i + 1}`}
            aria-haspopup="dialog"
            onClick={(event) =>
              setViewing({ index: i, opener: event.currentTarget })
            }
          >
            <Preview file={file} label={`${ui.photo} ${i + 1}`} />
            <span aria-hidden="true">{i + 1}</span>
          </button>
          {onRemove && (
            <button
              className="remove-photo"
              type="button"
              aria-label={`${ui.removePhoto} ${i + 1}`}
              onClick={() => remove(i)}
            >
              <X />
            </button>
          )}
        </div>
      ))}
      <PhotoViewer
        files={files}
        index={viewing?.index ?? 0}
        open={!!viewing}
        onIndex={(index) => setViewing((now) => now && { ...now, index })}
        onClose={() => setViewing(undefined)}
        returnFocusTo={viewing?.opener}
      />
    </div>
  );
}

// Evaluated after mount, so server and first client render agree.
function useCoarsePointer() {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(pointer: coarse)");
    const sync = () => setCoarse(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return coarse;
}

// One file input serves both buttons. The camera only differs by the capture hint.
export function PhotoPicker({
  disabled,
  add,
}: {
  disabled: boolean;
  add: (files: File[]) => void;
}) {
  const { ui, settings } = useLocale();
  const picker = useRef<HTMLInputElement>(null);
  const camera = useCoarsePointer();
  const choose = (capture: boolean) => {
    const input = picker.current;
    if (!input) return;
    if (capture) input.setAttribute("capture", "environment");
    else input.removeAttribute("capture");
    input.click();
  };
  return (
    <>
      <input
        type="file"
        ref={picker}
        hidden
        multiple
        accept={settings.photos.formats.join(",")}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          // Choosing the same photo again must fire another change.
          event.target.value = "";
          if (files.length) add(files);
        }}
      />
      <button
        type="button"
        className="icon photo-add"
        disabled={disabled}
        title={ui.addPhotos}
        aria-label={ui.addPhotos}
        onClick={() => choose(false)}
      >
        <Images />
      </button>
      {camera && (
        <button
          type="button"
          className="icon photo-camera"
          disabled={disabled}
          title={ui.takePhoto}
          aria-label={ui.takePhoto}
          onClick={() => choose(true)}
        >
          <Camera />
        </button>
      )}
    </>
  );
}

// Mounted only while open, so its thumbnails never count as attached photos.
export function PhotoViewer({
  files,
  index,
  onIndex,
  open,
  onClose,
  returnFocusTo,
}: {
  files: File[];
  index: number;
  onIndex: (i: number) => void;
  open: boolean;
  onClose: () => void;
  // Where focus returns on close. Defaults to whatever had focus when it opened.
  returnFocusTo?: HTMLElement | null;
}) {
  if (!open || !files.length || typeof document === "undefined") return null;
  const current = Math.min(
    Math.max(0, Math.trunc(index) || 0),
    files.length - 1,
  );
  // In <body>, so no strip, card or composer styles reach into the viewer.
  return createPortal(
    <ViewerDialog
      files={files}
      index={current}
      onIndex={onIndex}
      onClose={onClose}
      returnFocusTo={returnFocusTo ?? null}
    />,
    document.body,
  );
}

function ViewerDialog({
  files,
  index,
  onIndex,
  onClose,
  returnFocusTo,
}: {
  files: File[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  returnFocusTo: HTMLElement | null;
}) {
  const { ui, t } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(returnFocusTo);
  const swipe = useRef<{ id: number; x: number; y: number } | null>(null);
  const pressedBackdrop = useRef(false);
  const titleId = useId();
  const keys = fileKeys(files);
  const last = files.length - 1;
  const several = files.length > 1;

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    const active = document.activeElement;
    if (
      !opener.current &&
      active instanceof HTMLElement &&
      active !== document.body &&
      !node.contains(active)
    )
      opener.current = active;
    if (!node.open) {
      try {
        node.showModal();
      } catch {
        node.setAttribute("open", "");
      }
      // The dialog itself takes focus, so arrow keys work at once and Enter cannot
      // close it by accident.
      node.focus();
    }
    return () => {
      // Unmounting removes the dialog from the top layer, but the browser does not move
      // focus back by itself.
      const target = opener.current;
      if (target?.isConnected) target.focus({ preventScroll: true });
    };
  }, []);

  const go = (next: number) => {
    if (next < 0 || next > last || next === index) return;
    onIndex(next);
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDialogElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const node = dialog.current;
    // Keep Tab inside the viewer, like the other dialogs in the app.
    if (event.key === "Tab" && node) {
      const controls = Array.from(node.querySelectorAll<HTMLElement>("button"));
      const first = controls[0];
      const end = controls[controls.length - 1];
      const active = document.activeElement;
      if (!first) return;
      if (event.shiftKey && (active === first || active === node)) {
        event.preventDefault();
        end.focus();
      } else if (!event.shiftKey && active === end) {
        event.preventDefault();
        first.focus();
      }
      return;
    }
    const step =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    const next = index + step;
    if (next < 0 || next > last) return;
    onIndex(next);
    // Focus follows the selection when it was on a thumbnail.
    const active = document.activeElement;
    if (
      active instanceof HTMLElement &&
      active.classList.contains("viewer-thumb")
    )
      node?.querySelectorAll<HTMLElement>(".viewer-thumb")[next]?.focus();
  };
  // While the viewer is open nothing can be dropped, and a stray file must not make the
  // browser open it in place of the chat.
  const blockDrag = (event: ReactDragEvent<HTMLDialogElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.type === "dragenter" || event.type === "dragover")
      event.dataTransfer.dropEffect = "none";
  };

  return (
    <dialog
      ref={dialog}
      className="photo-viewer"
      aria-labelledby={titleId}
      tabIndex={-1}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // Closed by the browser without a cancel we could prevent: follow along.
      onClose={() => {
        if (!dialog.current?.open) onClose();
      }}
      // A tap on the backdrop closes. Both press and release must land there, so a drag
      // that starts on the photo and ends outside it does not.
      onPointerDown={(event) => {
        pressedBackdrop.current = onBackdrop(event);
      }}
      onClick={(event) => {
        const close = pressedBackdrop.current && onBackdrop(event);
        pressedBackdrop.current = false;
        if (close) onClose();
      }}
      onKeyDown={onKeyDown}
      onDragEnter={blockDrag}
      onDragOver={blockDrag}
      onDragLeave={blockDrag}
      onDrop={blockDrag}
    >
      <div className="viewer-head">
        <h2 id={titleId} className="viewer-title" aria-live="polite">
          {ui.photo} {index + 1} / {files.length}
        </h2>
        <button
          type="button"
          className="icon viewer-close"
          aria-label={t.dialog.cancel}
          title={t.dialog.cancel}
          onClick={onClose}
        >
          <X />
        </button>
      </div>
      <div
        className="viewer-stage"
        onPointerDown={(event) => {
          if (event.pointerType === "mouse") return;
          // A second finger means a pinch, not a swipe.
          swipe.current = swipe.current
            ? null
            : { id: event.pointerId, x: event.clientX, y: event.clientY };
        }}
        onPointerUp={(event) => {
          const start = swipe.current;
          if (!start || start.id !== event.pointerId) return;
          swipe.current = null;
          const dx = event.clientX - start.x;
          const dy = event.clientY - start.y;
          if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.5)
            go(index + (dx < 0 ? 1 : -1));
        }}
        onPointerCancel={() => {
          swipe.current = null;
        }}
      >
        <Preview
          key={keys[index]}
          file={files[index]}
          label={`${ui.photo} ${index + 1}`}
          fill
        />
        {several && (
          <>
            <button
              type="button"
              className="viewer-nav viewer-prev"
              aria-label={ui.previousPhoto}
              title={ui.previousPhoto}
              aria-disabled={index === 0}
              onClick={() => go(index - 1)}
            >
              <CaretLeft weight="bold" />
            </button>
            <button
              type="button"
              className="viewer-nav viewer-next"
              aria-label={ui.nextPhoto}
              title={ui.nextPhoto}
              aria-disabled={index === last}
              onClick={() => go(index + 1)}
            >
              <CaretRight weight="bold" />
            </button>
          </>
        )}
      </div>
      {several && (
        <div className="viewer-thumbs" role="group" aria-label={ui.photos}>
          {files.map((file, i) => (
            <button
              key={keys[i]}
              type="button"
              className="viewer-thumb"
              aria-pressed={i === index}
              aria-label={`${ui.photo} ${i + 1}`}
              onClick={() => go(i)}
            >
              <Preview file={file} label="" />
              <span aria-hidden="true">{i + 1}</span>
            </button>
          ))}
        </div>
      )}
    </dialog>
  );
}

function hasFiles(transfer: DataTransfer | null) {
  return !!transfer && Array.from(transfer.types).includes("Files");
}

// Files dragged anywhere over the chat stage. Only file drags count; text keeps its native
// drop into the composer.
export function usePhotoDrop(
  onFiles: (files: File[]) => void,
  disabled: boolean,
): {
  dragging: boolean;
  handlers: {
    onDragEnter: DragEventHandler;
    onDragOver: DragEventHandler;
    onDragLeave: DragEventHandler;
    onDrop: DragEventHandler;
  };
} {
  const [over, setOver] = useState(false);
  // dragenter for a child arrives before dragleave for its parent, so a counter stays
  // above zero while the pointer moves within the stage and the overlay does not flicker.
  const depth = useRef(0);
  useEffect(() => {
    const reset = () => {
      depth.current = 0;
      setOver(false);
    };
    // Outside the stage a released file would make the browser open it and lose the chat.
    const guard = (event: DragEvent) => {
      if (event.defaultPrevented || !hasFiles(event.dataTransfer)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
    };
    const dropped = (event: DragEvent) => {
      guard(event);
      reset();
    };
    window.addEventListener("dragover", guard);
    window.addEventListener("drop", dropped);
    window.addEventListener("dragend", reset);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("dragover", guard);
      window.removeEventListener("drop", dropped);
      window.removeEventListener("dragend", reset);
      window.removeEventListener("blur", reset);
    };
  }, []);
  return {
    dragging: over && !disabled,
    handlers: {
      onDragEnter: (event) => {
        if (!hasFiles(event.dataTransfer)) return;
        event.preventDefault();
        depth.current += 1;
        setOver(true);
      },
      onDragOver: (event) => {
        if (!hasFiles(event.dataTransfer)) return;
        // Always claim the drag, so the browser never opens the file itself.
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? "none" : "copy";
      },
      onDragLeave: (event) => {
        if (!hasFiles(event.dataTransfer)) return;
        depth.current = Math.max(0, depth.current - 1);
        if (!depth.current) setOver(false);
      },
      onDrop: (event) => {
        if (!hasFiles(event.dataTransfer)) return;
        event.preventDefault();
        depth.current = 0;
        setOver(false);
        if (disabled) return;
        const files = Array.from(event.dataTransfer.files);
        if (files.length) onFiles(files);
      },
    },
  };
}

// Sits over .chat-stage (position: relative) and never takes the pointer, so the drag keeps
// targeting the stage underneath.
export function DropOverlay({ visible }: { visible: boolean }) {
  const { ui } = useLocale();
  if (!visible) return null;
  return (
    <div className="drop-overlay" aria-hidden="true">
      <Images weight="duotone" />
      <span>{ui.dropPhotos}</span>
    </div>
  );
}

type ShowPhoto = (index: number, opener: HTMLElement) => void;
type Mentions = { count: number; show: ShowPhoto };

// Only "Photo N" mentions of a photo in this turn become buttons that open it in the
// viewer. A button's name is the model's own words, such as "फोटो २" or "चित्र 1", so
// voice control and screen readers use what is on screen.
function ReplyWords({ text, count, show }: { text: string } & Mentions) {
  return (
    <>
      {photoMentions(text).map((part, i) => {
        if (typeof part === "string") return part;
        if (part.photo >= count) return part.text;
        const photo = part.photo;
        return (
          <button
            key={i}
            type="button"
            className="photo-ref"
            aria-haspopup="dialog"
            onClick={(event) => show(photo, event.currentTarget)}
          >
            {part.text}
          </button>
        );
      })}
    </>
  );
}

// The lines of one paragraph or list item, with line breaks between them.
function ReplyLines({ lines, ...mentions }: { lines: ReplyLine[] } & Mentions) {
  return (
    <>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {line.map((span, j) =>
            span.strong ? (
              <strong key={j}>
                <ReplyWords text={span.text} {...mentions} />
              </strong>
            ) : (
              <ReplyWords key={j} text={span.text} {...mentions} />
            ),
          )}
        </Fragment>
      ))}
    </>
  );
}

function ReplyListView({ list, ...mentions }: { list: ReplyList } & Mentions) {
  const items = list.items.map((item, i) => (
    <li key={i}>
      <ReplyLines lines={item.lines} {...mentions} />
      {item.lists.map((sub, j) => (
        <ReplyListView key={j} list={sub} {...mentions} />
      ))}
    </li>
  ));
  if (list.kind === "ul") return <ul>{items}</ul>;
  const names = [
    list.devanagari && "devanagari",
    list.start + list.items.length > 10 && "wide",
  ].filter(Boolean);
  return (
    <ol
      start={list.start === 1 ? undefined : list.start}
      className={names.length ? names.join(" ") : undefined}
    >
      {items}
    </ol>
  );
}

// Model text becomes paragraphs, lists and bold words (see replyBlocks), always as text
// nodes and never as HTML. Text with nothing left to show after the Markdown is removed
// stays as written, so an answer never renders empty.
export function ReplyText({
  text,
  lang,
  files,
}: {
  text: string;
  lang: string;
  files?: File[];
}) {
  const [viewing, setViewing] = useState<Viewing>();
  const blocks = useMemo(() => replyBlocks(text), [text]);
  const mentions: Mentions = {
    count: files?.length ?? 0,
    show: (index, opener) => setViewing({ index, opener }),
  };
  return (
    <>
      <div className="reply-text" lang={lang}>
        {blocks.length ? (
          blocks.map((block, i) =>
            block.kind === "p" ? (
              <p key={i}>
                <ReplyLines lines={block.lines} {...mentions} />
              </p>
            ) : (
              <ReplyListView key={i} list={block} {...mentions} />
            ),
          )
        ) : (
          <p>
            <ReplyWords text={text} {...mentions} />
          </p>
        )}
      </div>
      {files && (
        <PhotoViewer
          files={files}
          index={viewing?.index ?? 0}
          open={!!viewing}
          onIndex={(index) => setViewing((now) => now && { ...now, index })}
          onClose={() => setViewing(undefined)}
          returnFocusTo={viewing?.opener}
        />
      )}
    </>
  );
}
