"use client";
import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  SidebarSimple,
  SignOut,
  NotePencil,
  Trash,
  X,
  ClockCounterClockwise,
} from "@phosphor-icons/react";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { LanguageToggle } from "./LanguageToggle";
import { SharedPhoneLock } from "./SharedPhoneLock";
import { handleRouteKey } from "./routeKeys";
import { useSession } from "./SessionContext";
import { useChats, type Message } from "./ChatSession";
import { ConfirmActionDialog } from "./ConfirmActionDialog";

export function Brand({ publicView = false }: { publicView?: boolean }) {
  const { ui, settings } = useLocale();
  return (
    <Link
      className="brand"
      href="/"
      aria-label={publicView ? settings.tenant : ui.brand}
    >
      <span aria-hidden="true" className="field-mark" />
      <span>{publicView ? settings.tenant : ui.brand}</span>
    </Link>
  );
}

type Item = { href: string; label: string; icon: ReactNode };
export function PilotShell({
  items,
  children,
}: {
  items: Item[];
  children: ReactNode;
}) {
  const { ui, t, settings } = useLocale();
  const { session, signOut } = useSession();
  const chats = useChats();
  const router = useRouter();
  const pathname = usePathname();
  const home = pathname === "/home";
  const [collapsed, collapse] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const current = items.find((item) => item.href === pathname);
  // A thread that starts with a problem report never shows the report text as its title.
  const topic = (messages?: Message[]) =>
    messages?.[0]?.sensitive ? ui.reportIssue : messages?.[0]?.content;
  const title = home
    ? topic(chats?.current.messages) || session?.location || ui.chat
    : current?.label;
  function openChat(id?: number) {
    if (id === undefined) chats?.create();
    else chats?.select(id);
    drawer.current?.close();
    if (!home) router.push("/home");
    else
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLTextAreaElement>(".composer textarea")
          ?.focus(),
      );
  }
  const history = chats && (
    <div className="history">
      <div className="history-title">
        <ClockCounterClockwise />
        {ui.history}
      </div>
      <div className="history-list">
        {chats.recent.map((thread) => (
          <button
            key={thread.id}
            type="button"
            aria-current={
              home && thread.id === chats.current.id ? "true" : undefined
            }
            onClick={() => openChat(thread.id)}
          >
            <span>
              {topic(thread.messages) || thread.draft || ui.photos}
            </span>
          </button>
        ))}
      </div>
      <p>{ui.temporary}</p>
    </div>
  );
  const account = (mobile = false) => (
    <div className="account">
      <span className="avatar">{session?.display_name[0]}</span>
      <div
        data-testid={
          mobile
            ? undefined
            : chats
              ? "farmer-session-badge"
              : "ops-session-badge"
        }
      >
        <strong>{session?.display_name}</strong>
        <span>{session?.location}</span>
      </div>
      {chats ? (
        <SharedPhoneLock />
      ) : (
        <button
          className="icon"
          aria-label={ui.signOut}
          title={ui.signOut}
          onClick={() => void signOut()}
        >
          <SignOut />
        </button>
      )}
    </div>
  );
  return (
    <div className={`workspace${collapsed ? " compact" : ""}`}>
      <a className="skip-link" href="#main-content">
        {t.skipToMain}
      </a>
      <div className="rail-brand">
        <Brand />
      </div>
      <div className="rail-links">
        {chats && (
          <button className="new" onClick={() => openChat()} title={ui.new}>
            <NotePencil />
            <span>{ui.new}</span>
          </button>
        )}
        <nav aria-label={t.tabs.ariaLabel} onKeyDown={handleRouteKey}>
          {items.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              title={item.label}
              aria-label={item.label}
              aria-current={item.href === pathname ? "page" : undefined}
            >
              {item.icon}
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>
      </div>
      <div className="rail-extras">
        {history}
        {account()}
      </div>
      <header className="toolbar">
        <button
          type="button"
          className="icon collapse"
          title={ui.sidebar}
          aria-label={ui.sidebar}
          aria-expanded={!collapsed}
          onClick={() => collapse(!collapsed)}
        >
          <SidebarSimple />
        </button>
        <button
          type="button"
          className="icon mobile"
          aria-label={ui.sidebar}
          onClick={() => drawer.current?.showModal()}
        >
          <SidebarSimple />
        </button>
        <span className="toolbar-title">{title}</span>
        {home &&
          chats &&
          (chats.current.messages.length > 0 || chats.current.draft) && (
            <button
              ref={removeButton}
              className="icon"
              title={ui.clear}
              aria-label={ui.clear}
              onClick={() => setConfirm(true)}
            >
              <Trash />
            </button>
          )}
        {chats && <LanguageToggle />}
        {chats && (
          <button
            type="button"
            className="icon quick-new"
            title={ui.new}
            aria-label={ui.new}
            onClick={() => openChat()}
          >
            <NotePencil />
          </button>
        )}
      </header>
      <dialog
        className="drawer"
        aria-label={ui.sidebar}
        ref={drawer}
        onClick={(e) => {
          if (e.target === drawer.current) drawer.current.close();
        }}
      >
        <div className="drawer-body">
          <div className="drawer-head">
            <Brand />
            <button
              type="button"
              className="icon"
              aria-label={t.dialog.cancel}
              onClick={() => drawer.current?.close()}
            >
              <X />
            </button>
          </div>
          {history}
          {account(true)}
        </div>
      </dialog>
      <main tabIndex={-1} id="main-content" className={home ? "home" : "tools"}>
        {!home && (
          <div className="heading-row">
            <h1>{current?.label}</h1>
            <span className="muted">{settings.tenant}</span>
          </div>
        )}
        {children}
      </main>
      {chats && (
        <ConfirmActionDialog
          open={confirm}
          title={ui.clear}
          description={ui.erase}
          confirmLabel={ui.clear}
          cancelLabel={t.dialog.cancel}
          returnFocusTo={removeButton.current}
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            chats.remove();
            setConfirm(false);
          }}
          variant="danger"
        />
      )}
    </div>
  );
}
