// Originals may have at most this many pixels (spec I5).
const MAX_PIXELS = 20_000_000;

// Size and brightness, measured on the device; rejects files that do not decode or are
// over MAX_PIXELS. preparePhoto applies the same checks, so attaching a photo needs
// only one decode of the original.
export async function inspectPhoto(file: File) {
  const photo = await createImageBitmap(file);
  try {
    if (photo.width * photo.height > MAX_PIXELS) throw new Error("pixels");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error();
    ctx.drawImage(photo, 0, 0, 32, 32);
    const pixels = ctx.getImageData(0, 0, 32, 32).data;
    let sum = 0;
    for (let i = 0; i < pixels.length; i += 4)
      sum +=
        0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
    return {
      width: photo.width,
      height: photo.height,
      brightness: Math.round((sum / 1024 / 255) * 100),
    };
  } finally {
    photo.close();
  }
}
export async function localComparison(
  files: File[],
  ui: Record<string, string>,
) {
  const lines = [];
  for (const [i, file] of files.entries()) {
    const info = await inspectPhoto(file);
    lines.push(
      `${ui.photo} ${i + 1}: ${info.width} × ${info.height} · ${ui.brightness} ${info.brightness}%`,
    );
  }
  return `${ui.localOnly}\n${lines.join("\n")}\n${ui.localLimit}`;
}

// Camera photos carry their rotation in EXIF. Ask the browser to apply it while decoding;
// older engines reject the option, so decode plainly there.
async function decodeUpright(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return createImageBitmap(file);
  }
}

// The copy that is previewed and uploaded: upright, at most maxEdge pixels on its longer
// side (never enlarged) and re-encoded as JPEG, so EXIF data such as location is gone.
// Rejects originals that do not decode or are over MAX_PIXELS.
export async function preparePhoto(file: File, maxEdge = 1280): Promise<File> {
  const photo = await decodeUpright(file);
  // The size is first known here, so callers need no inspectPhoto pass (a second full
  // decode) before this one.
  if (photo.width * photo.height > MAX_PIXELS) {
    photo.close();
    throw new Error("pixels");
  }
  const canvas = document.createElement("canvas");
  try {
    const scale = Math.min(1, maxEdge / Math.max(photo.width, photo.height));
    canvas.width = Math.max(1, Math.round(photo.width * scale));
    canvas.height = Math.max(1, Math.round(photo.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    // JPEG has no transparency: give transparent PNG/WebP areas white, not black.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
    // The full-size decode is the largest allocation here; free it before encoding.
    photo.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (!blob?.size || (blob.type && blob.type !== "image/jpeg"))
      throw new Error("encode");
    return new File([blob], "photo.jpg", { type: "image/jpeg" });
  } finally {
    photo.close();
    canvas.width = canvas.height = 0;
  }
}

// Words for a photo. Escapes keep the match independent of how an editor normalises
// Devanagari; the model may write फ़ोटो with a separate or a precomposed nukta.
const PHOTO_WORDS = [
  "[Pp]hoto",
  "\u092B\u093C?\u094B\u091F\u094B", // फोटो, फ़ोटो
  "\u095E\u094B\u091F\u094B", // फ़ोटो (precomposed)
  "\u0924\u0938\u094D\u0935\u0940\u0930", // तस्वीर
  "\u091B\u093E\u092F\u093E\u091A\u093F\u0924\u094D\u0930", // छायाचित्र
  "\u091A\u093F\u0924\u094D\u0930", // चित्र
].join("|");
// "Photo 2", "photo2", "फोटो २", "तस्वीर 3": a whole word, an optional space and a digit
// 1-4 (Latin or Devanagari), never part of a longer number such as "Photo 12".
const PHOTO_MENTION = new RegExp(
  `(^|[^\\p{L}\\p{M}\\p{N}])((?:${PHOTO_WORDS})[ \\u00A0]?([1-4\\u0967-\\u096A]))(?!\\p{N})`,
  "gu",
);

export type ReplyPart = string | { text: string; photo: number };

// Splits model text into plain strings and numbered photo mentions (photo is 0-based).
// Nothing else is interpreted: the caller renders every part as a text node.
export function photoMentions(text: string): ReplyPart[] {
  const parts: ReplyPart[] = [];
  let last = 0;
  for (const match of text.matchAll(PHOTO_MENTION)) {
    const start = (match.index ?? 0) + match[1].length;
    if (start > last) parts.push(text.slice(last, start));
    const digit = match[3];
    const value =
      digit >= "1" && digit <= "4"
        ? Number(digit)
        : digit.charCodeAt(0) - 0x0966;
    parts.push({ text: match[2], photo: value - 1 });
    last = start + match[2].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export interface UploadResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
}

// Waiting longer than this without a single uploaded byte means the connection is gone.
const STALL_MS = 20_000;

function uploadError(name: "AbortError" | "TimeoutError" | "NetworkError") {
  const error = new Error(name);
  error.name = name;
  return error;
}

function parseJson<T>(text: string): T | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

// XMLHttpRequest instead of fetch because only XHR reports upload progress. A slow upload
// may take as long as it keeps moving; the answer then has timeoutMs to arrive.
export function sendPhotoQuestion<T>(
  url: string,
  form: FormData,
  opts: {
    signal: AbortSignal;
    timeoutMs: number;
    onProgress?: (fraction: number) => void;
  },
): Promise<UploadResult<T>> {
  const { signal, timeoutMs, onProgress } = opts;
  return new Promise<UploadResult<T>>((resolve, reject) => {
    if (signal.aborted) {
      reject(uploadError("AbortError"));
      return;
    }
    const xhr = new XMLHttpRequest();
    let settled = false;
    let uploaded = false;
    let stallTimer: number | undefined;
    let responseTimer: number | undefined;

    const report = (fraction: number) => {
      try {
        onProgress?.(fraction);
      } catch {
        /* A failing progress display must not break the upload. */
      }
    };
    const cleanup = () => {
      settled = true;
      window.clearTimeout(stallTimer);
      window.clearTimeout(responseTimer);
      signal.removeEventListener("abort", onAbort);
      xhr.onreadystatechange = null;
      xhr.onload = null;
      xhr.onerror = null;
      xhr.onabort = null;
      xhr.upload.onloadstart = null;
      xhr.upload.onprogress = null;
      xhr.upload.onload = null;
    };
    const fail = (
      name: "AbortError" | "TimeoutError" | "NetworkError",
      cancel: boolean,
    ) => {
      if (settled) return;
      cleanup();
      if (cancel) xhr.abort();
      reject(uploadError(name));
    };
    function onAbort() {
      fail("AbortError", true);
    }
    const armStall = () => {
      window.clearTimeout(stallTimer);
      stallTimer = window.setTimeout(
        () => fail("TimeoutError", true),
        STALL_MS,
      );
    };
    // Exactly one onProgress(1): when the body is sent, or when the answer starts to
    // arrive in engines (and test doubles) that never report upload events.
    const finishUpload = () => {
      if (settled || uploaded) return;
      uploaded = true;
      window.clearTimeout(stallTimer);
      responseTimer = window.setTimeout(
        () => fail("TimeoutError", true),
        timeoutMs,
      );
      report(1);
    };

    // Upload listeners must exist before send(), or the browser never fires them.
    xhr.upload.onloadstart = () => {
      if (!settled && !uploaded) armStall();
    };
    xhr.upload.onprogress = (event) => {
      if (settled || uploaded) return;
      armStall();
      if (!event.lengthComputable || event.total <= 0) return;
      if (event.loaded >= event.total) finishUpload();
      else report(event.loaded / event.total);
    };
    xhr.upload.onload = finishUpload;
    xhr.onreadystatechange = () => {
      // Aborts and network errors also reach DONE, but with status 0.
      if (xhr.readyState >= XMLHttpRequest.HEADERS_RECEIVED && xhr.status !== 0)
        finishUpload();
    };
    xhr.onload = () => {
      if (settled) return;
      finishUpload();
      const { status } = xhr;
      const data = parseJson<T>(xhr.responseText);
      cleanup();
      resolve({ ok: status >= 200 && status < 300, status, data });
    };
    xhr.onerror = () => fail("NetworkError", false);
    xhr.onabort = () => fail("AbortError", false);

    try {
      xhr.open("POST", url);
      xhr.withCredentials = true;
      xhr.setRequestHeader("Accept", "application/json");
      signal.addEventListener("abort", onAbort, { once: true });
      armStall();
      xhr.send(form);
    } catch {
      fail("NetworkError", false);
    }
  });
}
