import { useEffect, useRef, useState } from "react";

const maxBytes = 256 * 1024;
const bytes = (value) => new TextEncoder().encode(value).length;

// Only the authenticated document route reads bytes. The digest identifies
// this particular response, independently of inventory/index generations.
export async function readSource(key, signal) {
  if (
    !key ||
    key.trim() !== key ||
    /[\\\u0000-\u001f]/.test(key) ||
    key.split("/").some((part) => !part || part === "." || part === "..")
  )
    throw Error("Enter the exact object key from Documents.");
  const query = new URLSearchParams({ objectKey: key });
  const response = await fetch(`/api/documents/object?${query}`, {
    signal,
    redirect: "manual",
    cache: "no-store",
    mode: "same-origin",
  });
  if (response.status !== 200 || !response.body)
    throw Error(
      "Could not open this document. Check the key and sign in again.",
    );
  const type = response.headers
    .get("content-type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
  if (!["text/plain", "text/markdown"].includes(type)) {
    await response.body.cancel();
    throw Error("Choose a plain text or Markdown document.");
  }
  const reader = response.body.getReader();
  const data = new Uint8Array(maxBytes);
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (length + value.length > maxBytes) {
      await reader.cancel();
      throw Error("Choose a document up to 256 KiB.");
    }
    data.set(value, length);
    length += value.length;
  }
  const content = data.subarray(0, length);
  const text = new TextDecoder("utf-8", { fatal: true })
    .decode(content)
    .replace(/\r\n?/g, "\n");
  if (!text.trim() || text.includes("\0"))
    throw Error("Choose a readable UTF-8 document.");
  const digest = await crypto.subtle.digest("SHA-256", content);
  const hash = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return { text, hash };
}

export default function WorldDocumentSource({ revision, onStage }) {
  const [key, setKey] = useState("");
  const [source, setSource] = useState(null);
  const [label, setLabel] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const request = useRef(null);
  const preview = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  function reset() {
    request.current?.abort();
    setLoading(false);
    setError("");
    setNotice("");
    setSource(null);
    setLabel("");
    setExcerpt("");
  }
  async function open() {
    reset();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    try {
      const result = await readSource(key, controller.signal);
      if (!controller.signal.aborted) setSource(result);
    } catch (e) {
      if (!controller.signal.aborted) setError(e.message);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  const valid =
    label.trim() &&
    bytes(label.trim()) <= 500 &&
    !label.includes("\0") &&
    excerpt.trim() &&
    bytes(excerpt) <= 4000 &&
    source?.text.includes(excerpt);
  function stage() {
    if (!valid) return;
    onStage({
      id: `source-${crypto.randomUUID()}`,
      kind: "source",
      label: label.trim(),
      evidenceStatus: "reported",
      attributes: { description: excerpt, documentSHA256: source.hash },
    });
    reset();
    setKey("");
    setNotice(
      "Source staged. Review the proposed changes and save a draft when ready.",
    );
  }
  return (
    <details
      className="wb-document-source"
      onToggle={(e) => {
        if (!e.currentTarget.open) {
          reset();
          setKey("");
        }
      }}
    >
      <summary>Import a source document</summary>
      <div className="wb-draft-fields">
        <p>
          Open a UTF-8 plain text or Markdown file up to 256 KiB. Only the
          title, chosen passage and file digest enter the draft. Closing this
          panel clears the preview.
        </p>
        <label>
          Document object key
          <input
            placeholder="notes/chronicle.md"
            autoComplete="off"
            value={key}
            onChange={(e) => {
              reset();
              setKey(e.target.value);
            }}
          />
        </label>
        {!source && (
          <button type="button" disabled={loading || !key} onClick={open}>
            {loading ? "Opening document…" : "Preview document"}
          </button>
        )}
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {source && (
          <>
            <label>
              Private document preview
              <textarea
                ref={preview}
                rows={7}
                spellCheck={false}
                defaultValue={source.text}
              />
            </label>
            <p>
              Trim this private copy or select a passage. The file stays
              unchanged. Only text from the original can be staged.
            </p>
            <button
              type="button"
              onClick={() => {
                preview.current.value = source.text;
                preview.current.focus();
                setError("");
              }}
            >
              Reset preview
            </button>
            <button
              type="button"
              onClick={() => {
                const field = preview.current;
                const selected = field.value.slice(
                  field.selectionStart,
                  field.selectionEnd,
                );
                if (!selected.trim()) {
                  setError("Select a passage in the preview first.");
                  return;
                }
                setError("");
                setExcerpt(selected);
              }}
            >
              Use selected text
            </button>
            <label>
              Source title
              <input value={label} onChange={(e) => setLabel(e.target.value)} />
            </label>
            {bytes(label.trim()) > 500 && (
              <p role="alert">Use a title up to 500 bytes.</p>
            )}
            <label>
              Passage to share
              <textarea
                spellCheck={false}
                value={excerpt}
                onChange={(e) => setExcerpt(e.target.value)}
              />
            </label>
            <p>
              {bytes(excerpt)} of 4,000 bytes. Choose or paste an exact passage.
            </p>
            {excerpt && !source.text.includes(excerpt) && (
              <p role="alert">This passage differs from the original file.</p>
            )}
            <p>
              Document SHA-256 · <code>{source.hash}</code>
            </p>
            <p>
              Stage as a reported source at revision {revision}. Offline writing
              can retain it on this device. Saving the proposal shares it with
              world members.
            </p>
            <button type="button" disabled={!valid} onClick={stage}>
              Stage source for review
            </button>
          </>
        )}
      </div>
    </details>
  );
}
