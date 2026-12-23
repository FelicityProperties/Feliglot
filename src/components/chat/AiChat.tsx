"use client";

import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import "./ai-chat.css";

// The AI chat: the navy and gold FP button the other Felicity sites have, and the window it opens. The answers come from
// POST /api/chat; the conversation lives in this component only (nothing is stored in the browser or on the server).

export type AiChatCopy = {
  /** After the name on the button: "AI chat". */
  label: string;
  subtitle: string;
  hello: string;
  starters: readonly string[];
  placeholder: string;
  send: string;
  close: string;
  fresh: string;
  typing: string;
  /** Under the box: it is an AI, who gets the messages. */
  note: string;
  privacy: string;
  error: string;
  limit: string;
};

type Message = { role: "user" | "assistant"; content: string };
/** What the page says in place of an answer; never sent back to the AI. */
type Notice = "error" | "limit" | null;

const MAX_CHARS = 1000;
const HISTORY = 12;

/** Links in an answer: this site's own pages and our WhatsApp. Any other address stays plain text. */
function withLinks(text: string): ReactNode[] {
  return text.split(/(https?:\/\/[^\s<>"'）)\]،。，]+)/g).map((part, i) => {
    if (i % 2 === 0) return part;
    const end = /[.,;:!?]+$/.exec(part)?.[0] ?? "";
    const href = end ? part.slice(0, -end.length) : part;
    let url: URL;
    try {
      url = new URL(href);
    } catch {
      return part;
    }
    const own = url.host.replace(/^www\./, "") === location.host.replace(/^www\./, "");
    if (!own && url.host !== "wa.me") return part;
    return (
      <span key={i}>
        <a href={own ? url.pathname + url.search + url.hash : url.href} {...(own ? {} : { target: "_blank", rel: "noopener noreferrer" })}>
          {url.host.replace(/^www\./, "") + (url.pathname === "/" ? "" : url.pathname)}
        </a>
        {end}
      </span>
    );
  });
}

export function AiChat({
  name,
  copy,
  dir = "ltr",
  lang,
  privacyHref = "/privacy",
  help,
}: {
  name: string;
  copy: AiChatCopy;
  dir?: "ltr" | "rtl";
  /** The page's language, for the answer when the visitor's own message doesn't show one. */
  lang: string;
  privacyHref?: string;
  /** A way to reach a person, under the box. */
  help?: ReactNode;
}) {
  const path = usePathname() ?? "/";
  const id = useId();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const log = useRef<HTMLDivElement>(null);
  /** Counts conversations, so an answer to one that was cleared is dropped. */
  const run = useRef(0);

  useEffect(() => {
    if (!open) return;
    // On a phone the keyboard would cover the greeting: the box takes the focus only where there is a mouse.
    if (window.matchMedia("(hover: hover)").matches) box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      launcher.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (open) log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [open, messages, busy, notice]);

  async function ask(question: string) {
    const content = question.trim().slice(0, MAX_CHARS);
    if (!content || busy) return;
    // A question that got no answer is asked again together with this one, so the turns keep alternating.
    const last = messages.at(-1);
    const next: Message[] =
      last?.role === "user" ? [...messages.slice(0, -1), { role: "user", content: `${last.content}\n${content}`.slice(-MAX_CHARS) }] : [...messages, { role: "user", content }];
    const mine = ++run.current;
    setMessages(next);
    setNotice(null);
    setText("");
    setBusy(true);
    let answer: string | null = null;
    let failed: Notice = "error";
    try {
      // The newest turns only, starting with one of the visitor's.
      const recent = next.slice(-HISTORY);
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: recent[0].role === "assistant" ? recent.slice(1) : recent, path, lang }),
      });
      if (res.status === 429) failed = "limit";
      if (res.ok) {
        const data = (await res.json()) as { reply?: unknown };
        if (typeof data.reply === "string" && data.reply) answer = data.reply;
      }
    } catch {}
    if (mine !== run.current) return;
    setBusy(false);
    if (answer) setMessages([...next, { role: "assistant", content: answer }]);
    else setNotice(failed);
  }

  function startAgain() {
    run.current++;
    setMessages([]);
    setNotice(null);
    setBusy(false);
    box.current?.focus();
  }

  return (
    <div className="aic" data-open={open || undefined}>
      {!open && (
        <button ref={launcher} type="button" className="aic-launcher" aria-haspopup="dialog" aria-expanded={false} dir={dir} onClick={() => setOpen(true)}>
          {/* eslint-disable-next-line @next/next/no-img-element -- one small file, the same everywhere */}
          <img src="/brand/felicity-emblem.png" alt="" width={38} height={38} />
          <span className="aic-text">
            <b dir="ltr">{name}</b> · {copy.label}
          </span>
        </button>
      )}
      {open && (
        <section role="dialog" aria-labelledby={`${id}-name`} className="aic-panel" dir={dir}>
          <header className="aic-head">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/felicity-emblem.png" alt="" width={38} height={38} />
            <div className="aic-title">
              <h2 id={`${id}-name`}>
                <span dir="ltr">{name}</span>
              </h2>
              <p>{copy.subtitle}</p>
            </div>
            <button
              type="button"
              className="aic-icon"
              aria-label={copy.close}
              onClick={() => {
                setOpen(false);
                requestAnimationFrame(() => launcher.current?.focus());
              }}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          </header>
          <div ref={log} className="aic-log" role="log" aria-live="polite" tabIndex={0}>
            <p className="aic-bubble">{copy.hello}</p>
            {messages.length === 0 && (
              <div className="aic-starters">
                {copy.starters.map((s) => (
                  <button key={s} type="button" onClick={() => ask(s)}>
                    {s}
                  </button>
                ))}
              </div>
            )}
            {messages.map((m, i) => (
              <p key={i} dir="auto" className={m.role === "user" ? "aic-bubble aic-mine" : "aic-bubble"}>
                {m.role === "assistant" ? withLinks(m.content) : m.content}
              </p>
            ))}
            {busy && (
              <p className="aic-bubble aic-typing" role="status" aria-label={copy.typing}>
                <i />
                <i />
                <i />
              </p>
            )}
            {notice && <p className="aic-bubble">{notice === "limit" ? copy.limit : copy.error}</p>}
          </div>
          <form
            className="aic-form"
            method="post"
            onSubmit={(e) => {
              e.preventDefault();
              ask(text);
            }}
          >
            <textarea
              ref={box}
              dir="auto"
              rows={1}
              maxLength={MAX_CHARS}
              value={text}
              aria-label={copy.placeholder}
              placeholder={copy.placeholder}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                ask(text);
              }}
            />
            <button type="submit" aria-label={copy.send} disabled={busy || !text.trim()}>
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path d="M12 19V5M6 11l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </form>
          <p className="aic-note">
            {copy.note} <a href={privacyHref}>{copy.privacy}</a>
            {messages.length > 0 && (
              <>
                {" · "}
                <button type="button" onClick={startAgain}>
                  {copy.fresh}
                </button>
              </>
            )}
            {help && <span className="aic-help">{help}</span>}
          </p>
        </section>
      )}
    </div>
  );
}
