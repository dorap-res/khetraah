"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowClockwise,
  ArrowUp,
  CalendarBlank,
  ChatCircleText,
  Check,
  ClipboardText,
  CloudSun,
  Copy,
  Drop,
  Flag,
  Microphone,
  PencilSimple,
  ShieldCheck,
  SpeakerHigh,
  SpeakerSlash,
  Stop,
  UsersThree,
  Wallet,
  X,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useWeather } from "@/components/Weather";
import { CrewShortcut } from "@/components/CrewShortcut";
import { ChatCrew, Receipt } from "@/components/ChatCrew";
import {
  DropOverlay,
  PhotoPicker,
  PhotoStrip,
  ReplyText,
  usePhotoDrop,
} from "@/components/ChatPhotos";
import {
  useChats,
  type Ask,
  type CrewDraft,
  type CrewReceipt,
  type Message,
  type NextStep,
  type ReportDraft,
  type ReportReceipt,
} from "@/components/ChatSession";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import { VoiceReadbackBar, useReadback } from "@/components/VoiceReadbackBar";
import type { Ticket } from "@/components/CrewDesk";
import { Notice, type NoticeAction } from "@/components/chat/Notice";
import { Progress } from "@/components/chat/Progress";
import { QuickReplies, type QuickReply } from "@/components/chat/QuickReplies";
import { ReportReceiptCard, ReportTask } from "@/components/chat/ReportTask";
import { JumpToLatest, useStickToBottom } from "@/components/chat/JumpToLatest";
import { VoiceMeter } from "@/components/chat/VoiceMeter";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { apiFetch, withDeadline } from "@/lib/api";
import { usePilotMutation } from "@/hooks/usePilotMutation";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useDictation } from "@/lib/i18n/accessibility";
import { dateLabel, workDay } from "@/lib/crewPlan";
import {
  readPlan,
  reportDetail,
  wantsCancel,
  wantsCrew,
  wantsReport,
  wantsSection,
  wantsStatus,
  wantsWeather,
} from "@/lib/chatActions";
import { suggestionsFrom } from "@/lib/chatSuggestions";
import { plainReply, shortDay, speakable, spokenDate } from "@/lib/chatFormat";
import {
  localComparison,
  preparePhoto,
  sendPhotoQuestion,
} from "@/lib/chatPhotos";
import { formatInrFromPaise, formatStatusLabel } from "@/lib/i18n";

type Action = "record" | "send" | number;
// Who wrote the text decides what it may do. Only typed or spoken words and the app's own
// shortcuts can open a local task. Model suggestions only ever ask the model again.
type Origin = "typed" | "shortcut" | "suggestion";
type Job = { text: string; files: File[]; spoken: boolean; keep: boolean };
// Every retry goes back through begin(), so photo batches ask for consent again.
type Retry =
  | { kind: "send"; shortcut?: string; origin?: Origin }
  | { kind: "record" }
  | { kind: "listen"; index: number }
  | { kind: "report"; text: string };
type Failure = { text: string; retry?: Retry; tone?: "warn" };
type Reply = { reply?: unknown; suggestions?: unknown };

const CLOSE_TASK =
  /^(?:cancel(?: it)?(?:\s+(?:करो|करें|कर दो|करा))?|stop|no|never ?mind|रद्द(?:\s+(?:करा|करें|करो|कर|कर दो|कर दें))?|नहीं|नाही|नको|रोकें|रोको|थांबा|बस|बंद करो|बंद करा|राहू द्या|राहू दे|रहने दो|रहने दीजिए|कैंसल(?:\s+(?:करो|करें|कर दो))?)[.!।]?$/iu;
// The index the review dialog uses for "Hear details". Messages start at 0.
const DETAILS = -1;

export default function Home() {
  const chats = useChats()!;
  const { locale } = useLocale();
  return <Chat key={`${chats.current.id}:${locale}`} />;
}

// Touch devices: programmatic focus pops the keyboard over the answer.
function useCoarsePointer() {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(pointer: coarse)");
    const sync = () => setCoarse(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return coarse;
}

// The newest real turn. The outgoing copy is inert and has no tabindex, so it never matches.
function lastTurn() {
  const turns = document.querySelectorAll<HTMLElement>(
    ".conversation > article[tabindex]",
  );
  return turns[turns.length - 1] ?? null;
}

function Chat() {
  const {
    current: { draft, messages, images, plan, report, voice },
    update,
    consent,
    setConsent,
    muted,
    setMuted,
  } = useChats()!;
  const { locale, settings, ui, t } = useLocale();
  const router = useRouter();
  const { requestJson, busy } = usePilotMutation();
  const weather = useWeather();
  const { isBrowserOnline } = useOnlineStatus();
  const coarse = useCoarsePointer();
  const local = settings.provider === "ollama_local";
  const forecastIntent = settings.weather && wantsWeather(draft);
  const [pending, setPending] = useState<{ action: Action; job?: Job }>();
  const [cancelItem, setCancelItem] = useState<CrewReceipt>();
  const [progress, setProgress] = useState("");
  const [started, setStarted] = useState(0);
  const [upload, setUpload] = useState<number>();
  const [outgoing, setOutgoing] = useState<{ text: string; files: File[] }>();
  const [error, setError] = useState<Failure>();
  const [copied, setCopied] = useState<number>();
  // A card submitting its own request; the composer must not change that draft meanwhile.
  const [taskBusy, setTaskBusy] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const sendButton = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const request = useRef<AbortController | null>(null);
  const listened = useRef<number>(undefined);
  const alive = useRef(true);
  const quiet = useRef(muted);
  const stick = useStickToBottom([messages, progress, plan, report]);
  const statusId = useId();
  const refocus = useRef<(() => HTMLElement | null) | null>(null);
  const revealResult = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      request.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (copied === undefined) return;
    const timer = window.setTimeout(() => setCopied(undefined), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  function fail(status?: number, reason = ui.failed, retry?: Retry) {
    if (status === 401) {
      window.location.replace("/start?reason=auth_required");
      return;
    }
    if (status === 403) {
      setConsent("");
      setError({ text: ui.needConsent, retry });
      return;
    }
    setError({ text: reason, retry });
  }
  function focusComposer() {
    if (!coarse) input.current?.focus();
  }
  function write(value: string, spoken = false) {
    update({ draft: value, voice: spoken });
    setError(undefined);
    // After dictation on a phone, offer Send instead of raising the keyboard.
    if (spoken && coarse)
      requestAnimationFrame(() => sendButton.current?.focus());
    else input.current?.focus();
  }
  const mic = useDictation(
    locale,
    (text) => write([draft.trim(), text].filter(Boolean).join(" "), true),
    (status, reason) =>
      reason === "no_speech"
        ? setError({
            text: ui.noSpeech,
            tone: "warn",
            retry: { kind: "record" },
          })
        : fail(status, ui.micError, { kind: "record" }),
  );
  // Automatic readback fails quietly; the Listen button stays available.
  const speech = useReadback((status, auto) => {
    if (auto) return;
    const index = listened.current;
    fail(
      status,
      ui.voiceError,
      index === undefined || index < 0 ? undefined : { kind: "listen", index },
    );
  });
  const recording = mic.phase === "recording";
  const listening = mic.phase !== "idle";
  const staging = progress === ui.preparing;
  const sending = !!progress && !staging;
  const waiting = !!progress || busy || taskBusy || listening;
  const empty = !messages.length && !sending;
  const photoTurn = images.length > 0;
  const task = !!plan || !!report;
  const askingPhotos =
    pending?.action === "send" && !!pending.job?.files.length;
  const canSend =
    photoTurn ||
    (!!draft.trim() &&
      (settings.enabled ||
        forecastIntent ||
        task ||
        wantsCrew(draft) ||
        wantsStatus(draft) ||
        wantsReport(draft)));
  // Offline, only local task steps can proceed. Everything else stays in the composer.
  const blocked = !isBrowserOnline && !task;
  const question = draft.trim() || (photoTurn ? ui.compare : "");
  const drop = usePhotoDrop((files) => void addPhotos(files), waiting || task);
  // After every commit: if the control the farmer used is gone, move focus as settle() asked.
  useLayoutEffect(() => {
    if (revealResult.current && !waiting) {
      revealResult.current = false;
      const turn = lastTurn();
      if (turn) stick.reveal(turn);
    }
    const pick = refocus.current;
    if (!pick || waiting || document.querySelector("dialog[open]")) return;
    refocus.current = null;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    pick()?.focus({ preventScroll: true });
  });

  function user(
    content: string,
    local: boolean,
    spoken: boolean,
    extra: Partial<Message> = {},
  ): Message {
    return {
      role: "user",
      content,
      locale,
      local,
      voice: spoken || undefined,
      ...extra,
    };
  }
  function answer(
    content: string,
    local = false,
    extra: Partial<Message> = {},
  ): Message {
    return { role: "assistant", content, locale, local, ...extra };
  }
  // Tasks close unless passed on. Shortcut turns keep the farmer's unsent draft.
  function append(
    turns: Message[],
    tasks: { plan?: CrewDraft; report?: ReportDraft } = {},
    keep = false,
  ) {
    update({
      messages: [...messages, ...turns],
      ...(keep ? {} : { draft: "", voice: false, images: [] }),
      plan: tasks.plan,
      report: tasks.report,
    });
    stick.toBottom();
  }
  // Model replies are shown with their Markdown formatting. The app's own prompts,
  // receipts and local results are plain text.
  function modelReply(message: Message) {
    return message.role === "assistant" && !message.local;
  }
  // A model reply is spoken without stars, hashes or bullets, and each list item is a
  // sentence of its own. Everything else is read as written.
  function forSpeech(message: Message): Message {
    return modelReply(message)
      ? { ...message, content: speakable(message.content) }
      : message;
  }
  // Receipts read only the status sentence, date, count and estimate. Never names, ids
  // or the farmer's report text.
  function readable(message: Message): Message {
    const item = message.receipt;
    if (!item) return forSpeech(message);
    // Every word in the answer's own language, even after the farmer switches language.
    const words = settings.locales[message.locale]?.ui ?? ui;
    const said = message.content.trim();
    const lead = /[.।?!]$/u.test(said) ? said : `${said}.`;
    return {
      ...message,
      content: `${lead} ${words.workDate}: ${spokenDate(item.day, message.locale)}. ${words.crewCount}: ${item.count}. ${words.estimate}: ${formatInrFromPaise(item.total, message.locale)}.`,
    };
  }
  // The chip, starter or button the farmer used is about to disappear. After the next
  // commit, move focus to the next choice, the composer (pointer devices) or the result.
  function settle(target: "next" | "result") {
    if (target === "result") revealResult.current = true;
    refocus.current = () => {
      if (target === "next") {
        const chip = document.querySelector<HTMLElement>(
          ".reply-tray .quick-reply:not(:disabled)",
        );
        if (chip) return chip;
        if (!coarse) return input.current;
      }
      return lastTurn();
    };
  }
  // Only model replies and the app's own prompts play by themselves, and only after a
  // spoken turn with hosted voice. Receipts, lookups, report text and on-device speech are
  // always tap-to-listen.
  function speakReply(
    message: Message,
    index: number,
    spoken: boolean,
    permission = consent,
  ) {
    if (!spoken || quiet.current || !alive.current || !permission) return;
    if (speech.available(message.locale) === "hosted")
      void speech.play(index, forSpeech(message), permission, true);
  }

  function continuePlan(
    text: string,
    patch: Partial<CrewDraft> | undefined,
    spoken: boolean,
    keep = false,
  ) {
    if (plan?.uncertain) {
      append(
        [
          user(text, true, spoken),
          answer(ui.checkBeforeRetry, true, { next: ["status"] }),
        ],
        { plan },
        keep,
      );
      return;
    }
    const parsed = patch ? { ...plan, ...patch } : readPlan(text, plan);
    const voiced = spoken || (keep && !!plan?.voice);
    const next: CrewDraft = { ...parsed, voice: voiced || undefined };
    const unchanged =
      !!plan &&
      !patch &&
      next.count === plan.count &&
      next.day === plan.day &&
      next.crewId === plan.crewId;
    const ask: Ask | undefined = !next.count
      ? "count"
      : !next.day
        ? "day"
        : undefined;
    const reply = unchanged
      ? answer(ui.planNoChange, true, {
          next: settings.enabled ? ["ask"] : undefined,
          forward: text,
        })
      : answer(
          ask === "count"
            ? ui.askCount
            : ask === "day"
              ? ui.askDay
              : ui.reviewHint,
          true,
          { ask },
        );
    append([user(text, true, spoken), reply], { plan: next }, keep);
    speakReply(reply, messages.length + 1, voiced);
  }
  function finishPlan(
    receipt?: CrewReceipt,
    uncertain = false,
    said?: { text: string; spoken: boolean },
  ) {
    setError(undefined);
    speech.stop();
    settle("result");
    const message = answer(
      receipt ? ui.submitted : uncertain ? ui.checkBeforeRetry : ui.notSent,
      true,
      receipt
        ? { receipt, next: ["status", "plan"] }
        : { next: uncertain ? ["status"] : ["plan"] },
    );
    if (said) append([user(said.text, true, said.spoken), message]);
    else append([message], {}, true);
  }
  function startReport(
    text: string,
    spoken: boolean,
    keep = false,
    crewId?: string,
  ) {
    // Detailed words become an editable draft. The app's own shortcut never pre-fills one.
    const detailed = !keep && reportDetail(text);
    const reply = answer(
      detailed ? ui.reportCheck : ui.askReport,
      true,
      detailed ? {} : { ask: "report" },
    );
    append(
      [user(text, true, spoken, { sensitive: true }), reply],
      {
        report: {
          summary: detailed ? text.trim().slice(0, 1000) : "",
          crewId,
          voice: spoken || undefined,
        },
      },
      keep,
    );
    speakReply(reply, messages.length + 1, spoken);
  }
  // Deleting data and loans are done on their own screens. The app answers with its own
  // words and a link there; the model never sees these requests.
  function showSection(
    text: string,
    section: "privacy" | "finance",
    spoken: boolean,
  ) {
    const reply = answer(
      section === "privacy" ? ui.goPrivacy : ui.goFinance,
      true,
      { next: [section] },
    );
    append([user(text, true, spoken), reply]);
    speakReply(reply, messages.length + 1, spoken);
  }
  function continueReport(text: string, spoken: boolean, keep = false) {
    if (!report) return;
    if (report.uncertain) {
      append(
        [
          user(text, true, spoken, { sensitive: true }),
          answer(ui.reportUncertain, true),
        ],
        { report },
        keep,
      );
      return;
    }
    const summary = [report.summary.trim(), text.trim()]
      .filter(Boolean)
      .join("\n")
      .slice(0, 1000);
    const voiced = spoken || (keep && !!report.voice);
    const reply = answer(ui.reportAdded, true);
    append(
      [user(text, true, spoken, { sensitive: true }), reply],
      { report: { ...report, summary, voice: voiced || undefined } },
      keep,
    );
    speakReply(reply, messages.length + 1, voiced);
  }
  function finishReport(
    receipt?: ReportReceipt,
    uncertain = false,
    said?: { text: string; spoken: boolean },
  ) {
    setError(undefined);
    speech.stop();
    settle("result");
    const message = answer(
      receipt
        ? t.labour.grievanceSentBanner
        : uncertain
          ? ui.reportUnverified
          : ui.reportClosed,
      true,
      receipt ? { report: receipt, sensitive: true } : {},
    );
    if (said)
      append([
        user(said.text, true, said.spoken, { sensitive: true }),
        message,
      ]);
    else append([message], {}, true);
  }
  function openWeather(text: string, spoken: boolean, keep: boolean) {
    const next = readPlan(text, plan);
    weather.open({
      day: next.day,
      workers: next.count,
      crewId: next.crewId,
      apply: (date) => {
        const ask: Ask | undefined = next.count ? undefined : "count";
        const voiced = spoken || (keep && !!plan?.voice);
        const reply = answer(next.count ? ui.reviewHint : ui.askCount, true, {
          ask,
        });
        append(
          [user(text, true, spoken), reply],
          { plan: { ...next, day: date, voice: voiced || undefined } },
          keep,
        );
        speakReply(reply, messages.length + 1, voiced);
      },
    });
  }
  async function lookup(
    text: string,
    spoken: boolean,
    keep: boolean,
    origin: Origin,
  ) {
    const controller = new AbortController();
    request.current = controller;
    const retry: Retry = {
      kind: "send",
      shortcut: keep ? text : undefined,
      origin,
    };
    setOutgoing({ text, files: [] });
    setStarted(performance.now());
    setProgress(ui.checking);
    // Show the outgoing turn and its progress even if the farmer had scrolled back.
    stick.toBottom();
    try {
      const res = await apiFetch("/api/v1/labour/dispatches", {
        cache: "no-store",
        signal: withDeadline(controller.signal, 12000),
      });
      if (!res.ok) {
        fail(res.status, ui.queueError, retry);
        return;
      }
      const items: Ticket[] = await res.json();
      if (controller.signal.aborted) return;
      const cancel = wantsCancel(text);
      const open = items.filter(
        (ticket) => ticket.status === "AWAITING_PROVIDER_ACCEPTANCE",
      );
      const last = cancel
        ? open.length === 1
          ? open[0]
          : undefined
        : items[0];
      const summary = cancel
        ? last
          ? ui.selectCancel
          : open.length
            ? ui.choosePending
            : ui.noPending
        : last
          ? `${ui.latest}: ${formatStatusLabel(last.status, t)}`
          : ui.noRequests;
      const reply = answer(summary, true, {
        next: cancel && last ? undefined : last ? ["plan", "report"] : ["plan"],
      });
      if (cancel && open.length > 1) {
        reply.chooseRequest = true;
        reply.next = undefined;
      }
      if (last)
        reply.receipt = {
          id: last.dispatch_id,
          status: last.status,
          day: last.work_date,
          crew: last.crew_name,
          count: last.workers_allocated,
          total: last.total_wage_paise,
          crewId: last.crew_id,
        };
      if (last) revealResult.current = true;
      // A lookup never closes a draft the farmer is still deciding about.
      append([user(text, true, spoken), reply], { plan, report }, keep);
    } catch {
      if (!controller.signal.aborted) fail(undefined, ui.queueError, retry);
    } finally {
      if (alive.current && request.current === controller) {
        setProgress("");
        setOutgoing(undefined);
      }
    }
  }
  // Originals only need to decode. Size limits apply to the re-encoded copies we upload,
  // so ordinary phone photos fit. A bad file is left out instead of failing the batch.
  async function addPhotos(batch: File[]) {
    if (waiting || task || !batch.length) return;
    const limits = settings.photos;
    if (images.length + batch.length > limits.count) {
      setError({ text: ui.photoLimit });
      return;
    }
    setStarted(performance.now());
    setProgress(ui.preparing);
    setError(undefined);
    const ready: File[] = [];
    let skipped = 0;
    try {
      for (const file of batch) {
        try {
          if (!limits.formats.includes(file.type)) throw new Error("format");
          const copy = await preparePhoto(file);
          if (copy.size > limits.fileBytes) throw new Error("size");
          ready.push(copy);
        } catch {
          skipped++;
        }
        if (!alive.current) return;
      }
      const all = [...images, ...ready];
      if (all.reduce((sum, file) => sum + file.size, 0) > limits.totalBytes) {
        setError({ text: ui.photoLimit });
        return;
      }
      if (ready.length) update({ images: all });
      if (skipped)
        setError(
          ready.length
            ? { text: ui.photoSkipped, tone: "warn" }
            : { text: ui.badPhoto },
        );
    } finally {
      if (alive.current) setProgress("");
    }
  }
  async function ask(permission: string, job: Job) {
    const controller = new AbortController();
    request.current = controller;
    const photo = job.files.length > 0;
    const offline = photo && !settings.vision;
    const retry: Retry = job.keep
      ? { kind: "send", shortcut: job.text, origin: "suggestion" }
      : { kind: "send" };
    const failure = photo ? ui.photoFailed : ui.failed;
    setOutgoing({ text: job.text, files: job.files });
    setStarted(performance.now());
    setUpload(undefined);
    stick.toBottom();
    setProgress(offline ? ui.comparing : photo ? ui.uploading : ui.thinking);
    const turn = user(job.text, offline, job.spoken, {
      images: photo ? job.files : undefined,
    });
    // An answer never closes a draft the farmer is still working on.
    const tasks = { plan, report };
    try {
      if (offline) {
        const result = await localComparison(job.files, ui);
        if (!controller.signal.aborted)
          append([turn, answer(result, true)], tasks, job.keep);
        return;
      }
      const context = JSON.stringify({
        locale,
        consent_id: permission,
        messages: [...messages.filter((m) => !m.local), turn]
          .slice(-11)
          .map(({ role, content }) => ({ role, content })),
      });
      let ok: boolean;
      let status: number;
      let data: Reply | null;
      if (photo) {
        const body = new FormData();
        body.set("context", context);
        job.files.forEach((file, i) =>
          body.append("files", file, `photo-${i + 1}`),
        );
        setUpload(0);
        ({ ok, status, data } = await sendPhotoQuestion<Reply>(
          "/api/v1/assistant/photos",
          body,
          {
            signal: controller.signal,
            timeoutMs: local ? 65000 : 45000,
            onProgress: (fraction) => {
              if (!alive.current || controller.signal.aborted) return;
              if (fraction < 1) setUpload(fraction);
              else {
                setUpload(undefined);
                setProgress(ui.comparing);
              }
            },
          },
        ));
      } else {
        const response = await apiFetch("/api/v1/assistant/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: context,
          signal: withDeadline(controller.signal, local ? 65000 : 28000),
        });
        ok = response.ok;
        status = response.status;
        data = ok ? await response.json() : null;
      }
      if (controller.signal.aborted) return;
      if (!ok) {
        const reasons: Record<number, string> = {
          413: ui.photoLimit,
          415: ui.badPhoto,
          429: ui.rateLimited,
          503: ui.serviceUnavailable,
          504: ui.timedOut,
        };
        fail(status, reasons[status] ?? failure, retry);
        return;
      }
      const reply = typeof data?.reply === "string" ? data.reply.trim() : "";
      if (!reply) {
        fail(undefined, failure, retry);
        return;
      }
      // Text inside a photo could steer suggestions, so photo answers never offer any.
      const message = answer(reply, false, {
        suggestions: photo ? undefined : suggestionsFrom(data?.suggestions),
      });
      append([turn, message], tasks, job.keep);
      speakReply(
        message,
        messages.length + 1,
        job.spoken,
        photo ? consent : permission,
      );
    } catch {
      if (!controller.signal.aborted) fail(undefined, failure, retry);
    } finally {
      if (alive.current && request.current === controller) {
        setProgress("");
        setUpload(undefined);
        setOutgoing(undefined);
        focusComposer();
      }
    }
  }
  async function run(action: Action, permission: string, job?: Job) {
    setError(undefined);
    if (typeof action === "number") {
      listened.current = action;
      await speech.play(action, readable(messages[action]), permission);
      return;
    }
    speech.stop();
    if (action === "record") {
      await mic.start(permission);
      return;
    }
    await ask(
      permission,
      job ?? { text: question, files: images, spoken: voice, keep: false },
    );
  }
  function begin(
    action: Action,
    shortcut?: string,
    origin: Origin = shortcut ? "shortcut" : "typed",
  ) {
    if (waiting || pending) return;
    if (typeof action === "number") {
      const mode = speech.available(messages[action]?.locale ?? locale);
      if (mode === "none") return;
      // On-device speech shares nothing with KhetRaah or Sarvam, so it needs no permission.
      if (mode === "device") {
        setError(undefined);
        listened.current = action;
        void speech.play(action, readable(messages[action]), "");
        return;
      }
    } else if (action === "record" && !settings.voice) return;
    let job: Job | undefined;
    if (action === "send") {
      const text = (shortcut ?? question).trim();
      if (!text || text.length > 2500) return;
      setError(undefined);
      speech.stop();
      const keep = !!shortcut;
      const spoken = !keep && voice;
      const files = keep ? [] : images;
      job = { text, files, spoken, keep };
      if (origin !== "suggestion") {
        // 1. An open task owns the farmer's words, apart from close words and forecasts.
        if (task && !files.length) {
          if (
            plan &&
            !plan.uncertain &&
            ((!keep && forecastIntent) || shortcut === ui.weather)
          ) {
            openWeather(text, spoken, keep);
            return;
          }
          if (CLOSE_TASK.test(text.normalize("NFC"))) {
            const said = { text, spoken };
            if (plan) finishPlan(undefined, !!plan.uncertain, said);
            else finishReport(undefined, !!report?.uncertain, said);
            return;
          }
          if (
            plan?.uncertain &&
            (shortcut === ui.checkStatus ||
              shortcut === ui.requests ||
              (!keep && wantsStatus(text)))
          ) {
            if (isBrowserOnline) void lookup(text, spoken, keep, origin);
            return;
          }
          if (plan) continuePlan(text, undefined, spoken, keep);
          else continueReport(text, spoken, keep);
          return;
        }
        // 2. Reports first, so a complaint is never mistaken for a crew request.
        const reporting =
          shortcut === ui.reportIssue || (!keep && wantsReport(text));
        if (reporting && files.length) {
          setError({
            text: ui.reportNoPhotos,
            tone: "warn",
            retry: { kind: "report", text },
          });
          return;
        }
        if (!files.length) {
          if (reporting) {
            startReport(text, spoken, keep);
            return;
          }
          if ((!keep && forecastIntent) || shortcut === ui.weather) {
            openWeather(text, spoken, keep);
            return;
          }
          if (
            shortcut === ui.planCrew ||
            shortcut === ui.planAnother ||
            (!keep && wantsCrew(text))
          ) {
            continuePlan(text, undefined, spoken, keep);
            return;
          }
          if (
            shortcut === ui.requests ||
            shortcut === ui.checkStatus ||
            (!keep && wantsStatus(text))
          ) {
            if (!isBrowserOnline) return;
            void lookup(text, spoken, keep, origin);
            return;
          }
          const section = keep ? null : wantsSection(text);
          if (section) {
            showSection(text, section, spoken);
            return;
          }
        }
      }
      if (!settings.enabled || (files.length && !settings.vision)) {
        if (files.length) void ask("", job);
        else setError({ text: ui.unavailable });
        return;
      }
      if (!isBrowserOnline) return;
    }
    trigger.current = document.activeElement as HTMLElement;
    // Photos require an affirmative batch-specific choice even after chat consent.
    if (consent && !job?.files.length) void run(action, consent, job);
    else setPending({ action, job });
  }
  function retry(again: Retry) {
    setError(undefined);
    if (again.kind === "send") begin("send", again.shortcut, again.origin);
    else if (again.kind === "record") begin("record");
    else if (again.kind === "listen") begin(again.index);
    // The farmer chose to report without the attached photos.
    else startReport(again.text, voice);
  }
  async function grant() {
    if (!pending || busy) return;
    const { action, job } = pending;
    const photos = action === "send" && !!job?.files.length;
    try {
      const base = settings.consent;
      const result = await requestJson<{ consent_id: string }>(
        "/api/v1/consents",
        {
          ...base,
          locale,
          field_scope: photos ? ["messages", "images"] : base.field_scope,
        },
      );
      if (!alive.current) return;
      setPending(undefined);
      if (!result.ok || !result.data?.consent_id) {
        fail(result.status);
        return;
      }
      if (!photos) setConsent(result.data.consent_id);
      await run(action, result.data.consent_id, job);
    } catch {
      setPending(undefined);
      fail();
    }
  }
  async function cancelRequest() {
    if (!cancelItem || busy) return;
    try {
      const result = await requestJson<Ticket>(
        `/api/v1/labour/dispatches/${cancelItem.id}/cancel`,
        {},
      );
      if (!alive.current) return;
      if (!result.ok || result.data?.status !== "CANCELLED") {
        fail(result.status, ui.queueError);
        return;
      }
      const ticket = result.data;
      settle("result");
      append(
        [
          answer(formatStatusLabel(ticket.status, t), true, {
            receipt: { ...cancelItem, status: ticket.status },
            next: ["plan"],
          }),
        ],
        {},
        true,
      );
    } catch {
      setError({ text: ui.checkBeforeRetry });
    } finally {
      setCancelItem(undefined);
    }
  }
  async function copy(index: number) {
    const turn = messages[index];
    try {
      await navigator.clipboard.writeText(
        modelReply(turn) ? plainReply(turn.content) : turn.content,
      );
      setCopied(index);
    } catch {
      setError({ text: ui.copyError });
    }
  }
  function pickDate() {
    const field = document.getElementById(
      "chat-plan-day",
    ) as HTMLInputElement | null;
    if (!field || field.disabled) return;
    field.focus();
    try {
      field.showPicker?.();
    } catch {
      /* Some browsers only open the picker from the field itself. */
    }
  }
  function closeTask() {
    if (plan) finishPlan(undefined, !!plan.uncertain);
    else if (report) finishReport(undefined, !!report.uncertain);
  }
  // The open draft's first missing slot decides the chips, so they stay right after the
  // farmer fills a field directly. Answers patch the draft; nothing is parsed from them.
  function taskChips(): QuickReply[] {
    if (!plan || plan.uncertain) return [];
    if (!plan.count)
      return [2, 3, 4, 5].map((n) => {
        const label = `${n} ${ui.workersWord}`;
        return {
          key: `count-${n}`,
          label,
          onSelect: () => {
            settle("next");
            continuePlan(label, { count: n }, false, true);
          },
        };
      });
    if (!plan.day) {
      const days: [string, string, number][] = [
        ["today", ui.today, 0],
        ["tomorrow", ui.tomorrow, 1],
        ["dayAfter", ui.dayAfter, 2],
      ];
      return [
        ...days.map(([key, label, offset]) => {
          const day = workDay(offset);
          return {
            key,
            label,
            detail: shortDay(day, locale),
            onSelect: () => {
              settle("next");
              continuePlan(label, { day }, false, true);
            },
          };
        }),
        {
          key: "pick",
          label: ui.pickDate,
          icon: <CalendarBlank />,
          onSelect: pickDate,
        },
      ];
    }
    return [];
  }
  function nextSteps(turn: Message): QuickReply[] {
    if (turn.suggestions)
      return turn.suggestions.map((text) => ({
        key: `say-${text}`,
        label: text,
        lang: turn.locale,
        onSelect: () => {
          settle("next");
          begin("send", text, "suggestion");
        },
      }));
    const steps: Record<NextStep, QuickReply | null> = {
      status: {
        key: "status",
        label: ui.checkStatus,
        icon: <ClipboardText />,
        onSelect: () => {
          settle("next");
          begin("send", ui.checkStatus);
        },
      },
      plan: {
        key: "plan",
        label: turn.receipt ? ui.planAnother : ui.planCrew,
        icon: <UsersThree />,
        onSelect: () => {
          settle("next");
          begin("send", turn.receipt ? ui.planAnother : ui.planCrew);
        },
      },
      weather: settings.weather
        ? {
            key: "weather",
            label: ui.weather,
            icon: <CloudSun />,
            onSelect: () => {
              settle("next");
              begin("send", ui.weather);
            },
          }
        : null,
      report: {
        key: "report",
        label: ui.reportIssue,
        icon: <Flag />,
        onSelect: () => {
          setError(undefined);
          speech.stop();
          settle("next");
          startReport(ui.reportIssue, false, true, turn.receipt?.crewId);
        },
      },
      privacy: {
        key: "privacy",
        label: t.tabs.privacy,
        icon: <ShieldCheck />,
        onSelect: () => router.push("/privacy"),
      },
      finance: {
        key: "finance",
        label: t.tabs.finance,
        icon: <Wallet />,
        onSelect: () => router.push("/finance"),
      },
      // The farmer's own words, sent to the model only because the farmer asked.
      ask:
        turn.forward && settings.enabled
          ? {
              key: "ask",
              label: ui.askInstead,
              icon: <ChatCircleText />,
              onSelect: () => {
                settle("next");
                begin("send", turn.forward, "suggestion");
              },
            }
          : null,
    };
    return (turn.next ?? [])
      .map((step) => steps[step])
      .filter((step): step is QuickReply => !!step);
  }
  const idle = !waiting && !pending;
  const tray = idle && !photoTurn ? taskChips() : [];
  const readAloud = (() => {
    const mode = speech.available(locale);
    return {
      available: mode === "device" || (mode === "hosted" && !!consent),
      playing: speech.playing === DETAILS,
      loading: speech.loading && speech.playing === DETAILS,
      toggle: (text: string) => {
        if (speech.playing === DETAILS) {
          speech.stop();
          return;
        }
        listened.current = DETAILS;
        void speech.play(
          DETAILS,
          answer(text, true),
          mode === "hosted" ? consent : "",
        );
      },
    };
  })();
  const notice: NoticeAction[] = [];
  if (error?.retry) {
    const again = error.retry;
    notice.push({
      label: again.kind === "report" ? ui.reportIssue : t.offline.retryButton,
      icon: again.kind === "report" ? <Flag /> : <ArrowClockwise />,
      primary: true,
      onClick: () => {
        if (again.kind === "record")
          document.querySelector<HTMLElement>(".composer .speak")?.focus();
        else settle("next");
        retry(again);
      },
    });
    if (again.kind === "send" && !again.shortcut && draft.trim())
      notice.push({
        label: ui.editMessage,
        icon: <PencilSimple />,
        onClick: () => {
          setError(undefined);
          input.current?.focus();
        },
      });
  }
  // One status line above the textarea. It stays visible on phones, unlike captions.
  const status = recording
    ? mic.meter
      ? ui.pauseToFinish
      : ui.micHint
    : mic.phase === "starting"
      ? ui.micStarting
      : mic.phase === "transcribing"
        ? ui.transcribing
        : photoTurn
          ? settings.vision
            ? ui.photoHint
            : ui.localLimit
          : voice && draft.trim()
            ? muted
              ? ui.micHint
              : `${ui.micHint} · ${ui.spokenHint}`
            : "";
  return (
    <>
      <div
        className={empty ? "chat-stage fresh" : "chat-stage"}
        {...drop.handlers}
      >
        <DropOverlay visible={drop.dragging} />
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
            ref={stick.ref}
          >
            {messages.map((turn, index) => {
              const last = index === messages.length - 1;
              const chips = last && idle && !photoTurn ? nextSteps(turn) : [];
              const mode =
                turn.role === "assistant"
                  ? speech.available(turn.locale)
                  : "none";
              return (
                <article
                  className={turn.role}
                  key={index}
                  tabIndex={-1}
                  data-voice={turn.voice ? "true" : undefined}
                >
                  {turn.role === "assistant" && (
                    <div className="byline">
                      <span className="field-mark" />
                      {ui.brand}
                    </div>
                  )}
                  {turn.images && <PhotoStrip files={turn.images} />}
                  {turn.role === "assistant" && !turn.local ? (
                    <ReplyText
                      text={turn.content}
                      lang={turn.locale}
                      files={messages[index - 1]?.images}
                    />
                  ) : (
                    <p lang={turn.locale}>
                      {turn.voice && (
                        <Microphone className="turn-voice" aria-hidden="true" />
                      )}
                      {turn.content}
                    </p>
                  )}
                  {turn.images && !task && (
                    <button
                      className="reuse"
                      type="button"
                      disabled={waiting || photoTurn}
                      onClick={() => {
                        update({ images: turn.images });
                        focusComposer();
                      }}
                    >
                      {ui.reuse}
                    </button>
                  )}
                  {turn.receipt && <Receipt item={turn.receipt} />}
                  {turn.report && <ReportReceiptCard item={turn.report} />}
                  {turn.chooseRequest && (
                    <Link href="/work" className="btn btn-secondary">
                      {ui.requests}
                    </Link>
                  )}
                  {turn.receipt?.status === "AWAITING_PROVIDER_ACCEPTANCE" &&
                    last &&
                    !sending && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={waiting}
                        onClick={(event) => {
                          trigger.current = event.currentTarget;
                          setCancelItem(turn.receipt);
                        }}
                      >
                        {ui.cancelCrew}
                      </button>
                    )}
                  {chips.length > 0 && (
                    <QuickReplies
                      label={turn.suggestions ? ui.suggested : ui.nextSteps}
                      items={chips}
                      disabled={waiting}
                    />
                  )}
                  {turn.role === "assistant" && (
                    <div className="reply-actions">
                      {mode !== "none" && (
                        <VoiceReadbackBar
                          active={speech.playing === index}
                          loading={speech.loading}
                          disabled={waiting}
                          mode={mode}
                          onClick={() => begin(index)}
                        />
                      )}
                      <button type="button" onClick={() => void copy(index)}>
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
              );
            })}
            {plan && (
              <ChatCrew
                plan={plan}
                change={(next) => update({ plan: next })}
                finish={finishPlan}
                disabled={waiting}
                readAloud={readAloud}
                onBusy={setTaskBusy}
              />
            )}
            {report && (
              <ReportTask
                draft={report}
                change={(next) => update({ report: next })}
                finish={finishReport}
                disabled={waiting}
                onBusy={setTaskBusy}
              />
            )}
            {sending && outgoing && (
              <>
                <article className="user" inert>
                  {outgoing.files.length > 0 && (
                    <PhotoStrip files={outgoing.files} />
                  )}
                  <p>{outgoing.text}</p>
                </article>
                <Progress
                  label={progress}
                  startedAt={started}
                  percent={upload}
                  hint={ui.stillWorking}
                />
              </>
            )}
          </div>
        )}
        {!empty && (
          <JumpToLatest
            visible={!stick.atBottom}
            onClick={() => stick.toBottom(true)}
            onJumped={() => lastTurn()?.focus({ preventScroll: true })}
          />
        )}
        <div className="dock">
          {!isBrowserOnline && (
            <Notice tone="warn" live="status">
              {ui.offlineChat}
            </Notice>
          )}
          {error && (
            <Notice
              tone={error.tone ?? "error"}
              live={error.tone ? "status" : "alert"}
              actions={notice}
              onDismiss={() => {
                settle("next");
                setError(undefined);
              }}
            >
              {error.text}
            </Notice>
          )}
          {staging && <Progress label={progress} startedAt={started} />}
          {task && idle && (
            <div className="reply-tray">
              <div className="task-mode">
                <span>
                  {ui.replyingTo}:{" "}
                  <strong>{plan ? ui.planCrew : ui.reportIssue}</strong>
                </span>
                <button
                  type="button"
                  className="icon"
                  aria-label={t.dialog.cancel}
                  title={t.dialog.cancel}
                  onClick={closeTask}
                >
                  <X />
                </button>
              </div>
              {tray.length > 0 && (
                <QuickReplies label={ui.suggested} items={tray} />
              )}
            </div>
          )}
          <form
            className={`composer${recording ? " recording" : ""}`}
            data-phase={mic.phase}
            onSubmit={(e) => {
              e.preventDefault();
              begin("send");
            }}
          >
            {!sending && photoTurn && (
              <PhotoStrip
                files={images}
                onRemove={
                  waiting
                    ? undefined
                    : (i) => {
                        update({ images: images.filter((_, j) => i !== j) });
                        setError(undefined);
                      }
                }
              />
            )}
            {status && (
              <div
                className="composer-status"
                id={statusId}
                role={listening ? "status" : undefined}
              >
                {recording && (
                  <>
                    <VoiceMeter source={mic.meter} deadline={mic.deadline} />
                    <RecordingTime />
                  </>
                )}
                <span>{status}</span>
              </div>
            )}
            <textarea
              ref={input}
              aria-label={ui.input}
              aria-describedby={status ? statusId : undefined}
              placeholder={
                recording
                  ? ui.listening
                  : mic.phase === "starting"
                    ? ui.micStarting
                    : mic.phase === "transcribing"
                      ? ui.transcribing
                      : photoTurn
                        ? ui.photoQuestion
                        : plan
                          ? ui.followUp
                          : report
                            ? ui.reportFollowUp
                            : settings.enabled
                              ? ui.input
                              : ui.planInput
              }
              rows={2}
              maxLength={2500}
              readOnly={waiting}
              value={sending ? "" : draft}
              onPaste={(e) => {
                if (e.clipboardData.files.length) {
                  e.preventDefault();
                  void addPhotos(Array.from(e.clipboardData.files));
                }
              }}
              onChange={(e) => {
                setError(undefined);
                update({
                  draft: e.target.value,
                  voice: voice && !!e.target.value.trim(),
                });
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
              {!task && !listening && (
                <PhotoPicker
                  disabled={waiting || images.length >= settings.photos.count}
                  add={addPhotos}
                />
              )}
              {settings.voice && (
                <button
                  type="button"
                  className="speak"
                  aria-pressed={recording}
                  aria-label={
                    recording
                      ? `${ui.stopRecording} – ${ui.listening}`
                      : `${ui.speak} – ${ui.record}`
                  }
                  disabled={(waiting && !recording) || blocked}
                  onClick={() => (recording ? mic.stop() : begin("record"))}
                >
                  {recording ? (
                    <>
                      <Stop weight="fill" />
                      {ui.stopRecording}
                    </>
                  ) : (
                    <>
                      <Microphone />
                      {ui.speak}
                    </>
                  )}
                </button>
              )}
              {local && settings.enabled && !listening && (
                <span className="composer-note">{ui.localMode}</span>
              )}
              {listening ? (
                <button
                  type="button"
                  className="icon"
                  aria-label={t.dialog.cancel}
                  onClick={mic.cancel}
                >
                  <X />
                </button>
              ) : (
                settings.voice && (
                  <button
                    type="button"
                    className="icon mute"
                    aria-label={ui.mute}
                    title={ui.mute}
                    aria-pressed={muted}
                    onClick={() => {
                      quiet.current = !muted;
                      setMuted(!muted);
                      speech.stop();
                    }}
                  >
                    {muted ? <SpeakerSlash /> : <SpeakerHigh />}
                  </button>
                )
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
                  ref={sendButton}
                  className="icon send"
                  aria-label={photoTurn ? ui.compare : ui.send}
                  disabled={
                    waiting || !canSend || blocked || draft.length > 2500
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
          {!waiting && !task && !photoTurn && draft && (
            <CrewShortcut text={draft} />
          )}
          {empty && !draft && !photoTurn && (
            <div className="starters">
              <button
                type="button"
                disabled={waiting}
                onClick={() => {
                  settle("next");
                  begin("send", ui.planCrew);
                }}
              >
                <UsersThree />
                {ui.planCrew}
              </button>
              <button
                type="button"
                disabled={waiting || blocked}
                onClick={() => {
                  settle("next");
                  begin("send", ui.requests);
                }}
              >
                <ClipboardText />
                {ui.requests}
              </button>
              {settings.weather && (
                <button
                  type="button"
                  disabled={waiting}
                  onClick={() => {
                    settle("next");
                    begin("send", ui.weather);
                  }}
                >
                  <CloudSun />
                  {ui.weather}
                </button>
              )}
              <button
                type="button"
                disabled={waiting}
                onClick={() => {
                  settle("next");
                  begin("send", ui.reportIssue);
                }}
              >
                <Flag />
                {ui.reportIssue}
              </button>
              {settings.enabled && (
                <button
                  type="button"
                  disabled={waiting}
                  onClick={() => write(ui.prompt)}
                >
                  <Drop />
                  {ui.water}
                </button>
              )}
            </div>
          )}
          {!settings.enabled && empty && (
            <div className="service-note" role="status">
              {local ? ui.localOffline : ui.unavailable}
            </div>
          )}
          {settings.enabled && !status && (
            <p className="caption">{ui.notice}</p>
          )}
        </div>
      </div>
      <ConfirmActionDialog
        open={!!cancelItem}
        title={ui.cancelCrew}
        description={ui.cancelNote}
        details={
          cancelItem
            ? [
                {
                  label: ui.reference,
                  value: `${cancelItem.crew} · ${dateLabel(cancelItem.day, locale)} · ${cancelItem.id.slice(0, 8)}`,
                },
              ]
            : []
        }
        confirmLabel={ui.cancelCrew}
        cancelLabel={t.dialog.cancel}
        pending={busy}
        returnFocusTo={trigger.current}
        onCancel={() => setCancelItem(undefined)}
        onConfirm={cancelRequest}
      />
      <ConfirmActionDialog
        open={!!pending}
        title={
          local ? ui.localTitle : askingPhotos ? ui.photoTitle : ui.consentTitle
        }
        description={
          local
            ? askingPhotos
              ? ui.localPhotos
              : ui.localConsent
            : askingPhotos
              ? ui.photoConsent
              : ui.consent
        }
        confirmLabel={ui.allow}
        cancelLabel={t.dialog.cancel}
        variant="primary"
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
  return (
    <span className="recording-time" aria-hidden="true">
      0:{String(seconds).padStart(2, "0")}
    </span>
  );
}
