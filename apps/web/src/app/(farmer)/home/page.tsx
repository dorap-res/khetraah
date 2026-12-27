"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Check,
  Copy,
  Drop,
  Grains,
  Microphone,
  Stop,
  Warehouse,
  X,
} from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { crewHint, crewTarget } from "@/lib/crewPlan";
import { CrewShortcut } from "@/components/CrewShortcut";
import { useChats, type Message } from "@/components/ChatSession";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { apiFetch } from "@/lib/api";
import { usePilotMutation } from "@/hooks/usePilotMutation";
import { useDictation } from "@/lib/i18n/accessibility";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import { VoiceReadbackBar, useReadback } from "@/components/VoiceReadbackBar";

type Action = "record" | "send" | number;
export default function Home() {
  const chats = useChats()!;
  const { locale } = useLocale();
  // Changing threads or language aborts pending speech and requests, not the saved draft.
  return <Chat key={`${chats.current.id}:${locale}`} />;
}

function Chat() {
  const {
    current: { draft, messages },
    update,
    consent,
    setConsent,
  } = useChats()!;
  const { locale, settings, ui, t } = useLocale();
  const router = useRouter();
  const localCrew = !settings.enabled ? crewHint(draft) : null;
  const { requestJson, busy } = usePilotMutation();
  const [pending, setPending] = useState<Action>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<number>();
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const request = useRef<AbortController | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      request.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages, sending]);
  useEffect(() => {
    if (copied === undefined) return;
    const timer = window.setTimeout(() => setCopied(undefined), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  function fail(status?: number, reason = ui.failed) {
    if (status === 401) {
      window.location.replace("/start?reason=auth_required");
      return;
    }
    if (status === 403) {
      setConsent("");
      setError(ui.needConsent);
      return;
    }
    setError(reason);
  }
  function write(value: string) {
    update({ draft: value });
    input.current?.focus();
  }
  const mic = useDictation(
    locale,
    (text) => write([draft.trim(), text].filter(Boolean).join(" ")),
    (status) => fail(status, ui.micError),
  );
  const speech = useReadback((status) => fail(status, ui.voiceError));
  const recording = mic.phase === "recording";
  const waiting = sending || busy || mic.phase !== "idle";
  const empty = !messages.length && !sending;
  async function run(action: Action, permission: string) {
    setError("");
    if (typeof action === "number") {
      await speech.play(action, messages[action], permission);
      return;
    }
    speech.stop();
    if (action === "record") {
      await mic.start(permission);
      return;
    }
    const turns: Message[] = [
      ...messages,
      { role: "user", content: draft.trim(), locale },
    ];
    const controller = new AbortController();
    request.current = controller;
    setSending(true);
    // Keep the draft until the reply arrives, including across navigation or Stop.
    try {
      const result = await apiFetch("/api/v1/assistant/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locale,
          consent_id: permission,
          messages: turns
            .slice(-11)
            .map(({ role, content }) => ({ role, content })),
        }),
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(28000),
        ]),
      });
      if (controller.signal.aborted) return;
      if (!result.ok) {
        fail(result.status);
        return;
      }
      const { reply } = await result.json();
      if (!controller.signal.aborted)
        update({
          messages: [...turns, { role: "assistant", content: reply, locale }],
          draft: "",
        });
    } catch {
      if (!controller.signal.aborted) fail();
    } finally {
      if (alive.current && request.current === controller) {
        setSending(false);
        input.current?.focus();
      }
    }
  }
  function begin(action: Action) {
    if (action === "send" && localCrew) {
      router.push(crewTarget(localCrew));
      return;
    }
    if (
      !settings.enabled ||
      pending !== undefined ||
      waiting ||
      (action === "send" && (!draft.trim() || draft.length > 2500))
    )
      return;
    trigger.current = document.activeElement as HTMLElement;
    if (consent) void run(action, consent);
    else setPending(action);
  }
  async function grant() {
    if (pending === undefined || busy) return;
    try {
      const result = await requestJson<{ consent_id: string }>(
        "/api/v1/consents",
        { ...settings.consent, locale },
      );
      if (!alive.current) return;
      setPending(undefined);
      if (!result.ok || !result.data?.consent_id) {
        fail(result.status);
        return;
      }
      setConsent(result.data.consent_id);
      await run(pending, result.data.consent_id);
    } catch {
      setPending(undefined);
      fail();
    }
  }
  async function copy(index: number) {
    try {
      await navigator.clipboard.writeText(messages[index].content);
      setCopied(index);
    } catch {
      setError(ui.copyError);
    }
  }
  const starters = [
    { icon: <Drop />, label: ui.water, text: ui.prompt },
    { icon: <Grains />, label: ui.harvest, text: ui.harvestPrompt },
    { icon: <Warehouse />, label: ui.storage, text: ui.storagePrompt },
  ];
  return (
    <>
      <div className={empty ? "chat-stage fresh" : "chat-stage"}>
        {empty ? (
          <section className="intro">
            <div className="landscape" aria-hidden="true" />
            <span className="mobile-wordmark">{ui.brand}</span>
            <h1>{ui.question}</h1>
          </section>
        ) : (
          <div
            role="log"
            aria-label={ui.chat}
            className="conversation"
            ref={log}
          >
            {messages.map((turn, index) => (
              <article className={turn.role} key={index}>
                {turn.role === "assistant" && (
                  <div className="byline">
                    <span className="field-mark" />
                    {ui.brand}
                  </div>
                )}
                <p lang={turn.locale}>{turn.content}</p>
                {turn.role === "assistant" && (
                  <div className="reply-actions">
                    <VoiceReadbackBar
                      active={speech.playing === index}
                      loading={speech.loading}
                      disabled={waiting || !settings.enabled}
                      onClick={() => begin(index)}
                    />
                    <button onClick={() => void copy(index)}>
                      {copied === index ? (
                        <>
                          <Check />
                          {ui.copied}
                        </>
                      ) : (
                        <>
                          <Copy />
                          {ui.copy}
                        </>
                      )}
                    </button>
                  </div>
                )}
              </article>
            ))}
            {sending && (
              <>
                <article className="user">
                  <p>{draft}</p>
                </article>
                <div className="byline">
                  <span className="field-mark" />
                  {ui.thinking}
                </div>
              </>
            )}
          </div>
        )}
        <div className="dock">
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault();
              begin("send");
            }}
          >
            <textarea
              ref={input}
              aria-label={ui.input}
              placeholder={
                recording
                  ? ui.listening
                  : mic.phase !== "idle"
                    ? t.dialog.processing
                    : settings.enabled
                      ? ui.input
                      : ui.planInput
              }
              rows={2}
              maxLength={2500}
              readOnly={waiting}
              value={sending ? "" : draft}
              onChange={(e) => {
                setError("");
                update({ draft: e.target.value });
              }}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  begin("send");
                }
              }}
            />
            <div className="composer-tools">
              <button
                type="button"
                className="speak"
                aria-pressed={recording}
                aria-label={recording ? ui.listening : ui.record}
                disabled={!settings.enabled || (waiting && !recording)}
                onClick={() => (recording ? mic.stop() : begin("record"))}
              >
                {recording ? (
                  <>
                    <Stop weight="fill" />
                    {ui.stopRecording} <RecordingTime />
                  </>
                ) : (
                  <>
                    <Microphone />
                    {ui.speak}
                  </>
                )}
              </button>
              {mic.phase !== "idle" ? (
                <button
                  type="button"
                  aria-label={t.dialog.cancel}
                  className="icon"
                  onClick={mic.cancel}
                >
                  <X />
                </button>
              ) : (
                <span className="composer-note">
                  {settings.locales[locale].nativeLabel}
                </span>
              )}
              {sending ? (
                <button
                  type="button"
                  className="icon send"
                  aria-label={ui.cancelReply}
                  onClick={() => request.current?.abort()}
                >
                  <Stop weight="fill" />
                </button>
              ) : (
                <button
                  className="icon send"
                  aria-label={localCrew ? ui.reviewPlan : ui.send}
                  disabled={
                    (!settings.enabled && !localCrew) ||
                    waiting ||
                    !draft.trim() ||
                    draft.length > 2500
                  }
                >
                  <ArrowUp weight="bold" />
                </button>
              )}
            </div>
          </form>
          {draft.length > 2500 && (
            <p role="alert" className="field-error">
              {ui.tooLong}
            </p>
          )}
          {!waiting && (
            <CrewShortcut text={draft || messages.at(-2)?.content || ""} />
          )}
          {!settings.enabled && (
            <div className="service-note" role="status">
              {ui.unavailable}
            </div>
          )}
          {settings.enabled && empty && !draft && (
            <div className="starters">
              {starters.map((item) => (
                <button
                  type="button"
                  key={item.label}
                  disabled={waiting}
                  onClick={() => write(item.text)}
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
            </div>
          )}
          {settings.enabled && (
            <p className="caption">
              {mic.phase !== "idle" ? ui.micHint : ui.notice}
            </p>
          )}
        </div>
      </div>
      <ConfirmActionDialog
        open={pending !== undefined}
        title={ui.consentTitle}
        description={ui.consent}
        confirmLabel={ui.allow}
        cancelLabel={t.dialog.cancel}
        pending={busy}
        returnFocusTo={trigger.current}
        onCancel={() => setPending(undefined)}
        onConfirm={grant}
      />
    </>
  );
}

function RecordingTime() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = performance.now();
    const timer = window.setInterval(
      () => setSeconds(Math.floor((performance.now() - started) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, []);
  return <span aria-hidden="true">0:{String(seconds).padStart(2, "0")}</span>;
}
