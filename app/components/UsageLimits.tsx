"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { apiRequest, errorMessage } from "../../lib/api-client";
import type { GroqLimitBucket, LimitsResponse } from "../../lib/types";
import { useRequest } from "./hooks";
import { CloseIcon, LimitsIcon } from "./icons";

const PANEL_ID = "limits-panel";

const numbers = new Intl.NumberFormat("en-US");
const n = (value: number) => numbers.format(value);

/** Groq requests in one hallucination check: claims, verdicts, and relevance. */
const REQUESTS_PER_CHECK = 3;

function duration(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
}

function ago(iso: string, now: number): string {
  const seconds = Math.round((now - Date.parse(iso)) / 1000);
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  return `at ${new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

function longDate(isoDate: string): string {
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
}

/** A Groq window refills continuously and is full again once its reset time passes. */
function current(bucket: GroqLimitBucket, now: number) {
  const resetsAt = bucket.resetsAt ? Date.parse(bucket.resetsAt) : null;
  const full = bucket.remaining >= bucket.limit || (resetsAt !== null && resetsAt <= now);
  return {
    remaining: full ? bucket.limit : bucket.remaining,
    limit: bucket.limit,
    refill: full ? "Full" : resetsAt === null ? "Refilling" : `Full again in ${duration(resetsAt - now)}`,
    low: !full && bucket.remaining < bucket.limit * 0.2,
  };
}

function Gauge({ label, value, limit, unit, children }: {
  label: string;
  value: number;
  limit?: number;
  unit?: "left" | "used";
  children?: ReactNode;
}) {
  return (
    <li>
      <p data-role="gauge-label">{label}</p>
      <p data-role="gauge-value">
        <strong>{n(value)}</strong>
        {limit !== undefined ? <span> of {n(limit)} {unit}</span> : null}
      </p>
      {limit !== undefined ? (
        <meter min={0} max={limit} value={value} aria-label={`${label}: ${n(value)} of ${n(limit)} ${unit}`} />
      ) : null}
      {children ? <p data-role="gauge-note"><small>{children}</small></p> : null}
    </li>
  );
}

/**
 * The rail's foot: the limits seal beside the stack it watches, as one button (just the
 * seal, top right, on a phone). The seal's needle shows Groq's requests left today and a
 * crimson pip marks a problem. It opens a native popover (Escape or a click outside
 * closes it), rendered into <body> so the rail's styles don't reach it.
 */
export default function UsageLimits({ services }: { services: string[] }) {
  const panel = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [limits, setLimits] = useState<LimitsResponse | null>(null);
  const [error, setError] = useState("");
  const [groqError, setGroqError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const { busy: loading, run: runLoad } = useRequest();
  const { busy: checking, run: runCheck } = useRequest();

  const refresh = useCallback(async () => {
    try {
      setLimits(await runLoad((signal) => apiRequest<LimitsResponse>("/api/limits", { signal })));
      setNow(Date.now());
      setError("");
    } catch (failure) {
      if (failure instanceof Error && failure.name === "AbortError") return;
      setError(errorMessage(failure));
    }
  }, [runLoad]);

  // Once on load, so the seal's needle and pip mean something before it's opened.
  useEffect(() => {
    setMounted(true);
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const element = panel.current;
    if (!mounted || !element) return;
    const onToggle = (event: Event) => {
      const opened = (event as ToggleEvent).newState === "open";
      // Always open at the top, not wherever it was last scrolled to.
      if (opened) element.scrollTop = 0;
      setOpen(opened);
    };
    element.addEventListener("toggle", onToggle);
    return () => element.removeEventListener("toggle", onToggle);
  }, [mounted]);

  // Fresh numbers every time it opens; the countdowns tick while it's open.
  useEffect(() => {
    if (!open) return;
    void refresh();
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, [open, refresh]);

  async function checkGroq() {
    setGroqError("");
    try {
      setLimits(await runCheck((signal) => apiRequest<LimitsResponse>("/api/limits", { method: "POST", signal })));
      setNow(Date.now());
    } catch (failure) {
      if (failure instanceof Error && failure.name === "AbortError") return;
      setGroqError(errorMessage(failure));
    }
  }

  const groq = limits?.groq;
  const pinecone = limits?.pinecone;
  const plan = pinecone?.plan;

  // The seal follows the chat model's daily requests, the limit a demo runs into first.
  const primary = groq?.readings.find((reading) => reading.model === groq.models[0]);
  const today = primary?.requestsPerDay ? current(primary.requestsPerDay, now) : null;
  const attention = Boolean(limits && (!limits.groq.configured || limits.pinecone.error || today?.low));
  const sealLabel = `Limits${today ? `: ${n(today.remaining)} of ${n(today.limit)} Groq requests left today` : ""}${attention ? ". Needs attention." : ""}`;

  const panelContent = (
    <div id={PANEL_ID} ref={panel} popover="auto" role="dialog" aria-labelledby="limits-title" data-role="limits-panel">
      <header>
        <h2 id="limits-title">Limits</h2>
        <button type="button" onClick={() => void refresh()} disabled={loading || checking}>
          {loading ? "Refreshing…" : "Refresh"}
        </button>
        <button type="button" data-role="icon-button" popoverTarget={PANEL_ID} popoverTargetAction="hide" aria-label="Close limits">
          <CloseIcon size={18} />
        </button>
      </header>
      <p data-role="note">
        What&apos;s left of the free Groq and Pinecone plans{limits ? `, updated ${ago(limits.checkedAt, now)}` : ""}.
      </p>

      {error ? <p role="alert">Couldn&apos;t load the limits: {error}</p> : null}
      {!limits && loading ? <p role="status">Reading the limits…</p> : null}

      {groq ? (
        <>
          <h3>Groq · the AI</h3>
          {!groq.configured ? (
            <p role="alert">No Groq API key is set (GROQ_API_KEY or GROQ_API_KEY_2), so chat and checks can&apos;t run.</p>
          ) : null}
          {groq.models.map((model) => {
            const reading = groq.readings.find((item) => item.model === model);
            const requests = reading?.requestsPerDay ? current(reading.requestsPerDay, now) : null;
            const tokens = reading?.tokensPerMinute ? current(reading.tokensPerMinute, now) : null;
            const published = groq.published[model];
            return (
              <div key={model} data-role="limits-group">
                {groq.models.length > 1 ? <p data-role="gauge-label"><code>{model}</code></p> : null}
                {reading && (requests || tokens) ? (
                  <>
                    <ul data-role="gauges">
                      {requests ? (
                        <Gauge label="Requests today" value={requests.remaining} limit={requests.limit} unit="left">
                          {requests.low ? <strong>Running low. </strong> : null}
                          About {n(Math.floor(requests.remaining / REQUESTS_PER_CHECK))} checks · {requests.refill}
                        </Gauge>
                      ) : null}
                      {tokens ? (
                        <Gauge label="Tokens this minute" value={tokens.remaining} limit={tokens.limit} unit="left">
                          {tokens.low ? <strong>Running low. </strong> : null}
                          {tokens.refill}
                        </Gauge>
                      ) : null}
                    </ul>
                    <p data-role="note">
                      <small>Live from Groq for <code>{model}</code>, read {ago(reading.observedAt, now)}.</small>
                    </p>
                  </>
                ) : (
                  <p data-role="note">
                    No live reading for <code>{model}</code> yet. Groq reports what&apos;s left with every answer;
                    ask something in Chat, or check now.
                  </p>
                )}
                <details>
                  <summary>Free plan limits</summary>
                  <dl>
                    {published ? (
                      <>
                        <dt>Requests</dt>
                        <dd>{n(published.requestsPerMinute)} a minute · {n(published.requestsPerDay)} a day</dd>
                        <dt>Tokens</dt>
                        <dd>{n(published.tokensPerMinute)} a minute · {n(published.tokensPerDay)} a day</dd>
                      </>
                    ) : (
                      <>
                        <dt>Limits</dt>
                        <dd>
                          In the{" "}
                          <a href="https://console.groq.com/settings/limits" target="_blank" rel="noreferrer">Groq console</a>
                        </dd>
                      </>
                    )}
                    <dt>Uses</dt>
                    <dd>A chat answer is 1 request; a check, or each batch item, about {REQUESTS_PER_CHECK}.</dd>
                  </dl>
                </details>
              </div>
            );
          })}
          {groq.configured ? (
            <p data-role="limits-actions">
              <button type="button" onClick={() => void checkGroq()} disabled={checking}>
                {checking ? "Checking…" : "Check Groq now"}
              </button>
              <small>Uses one tiny request{groq.models.length > 1 ? " per model" : ""}.</small>
            </p>
          ) : null}
          {groqError ? <p role="alert">Couldn&apos;t check Groq: {groqError}</p> : null}
        </>
      ) : null}

      {pinecone && plan ? (
        <>
          <h3>Pinecone · document search</h3>
          {pinecone.usage ? (
            <>
              <ul data-role="gauges" data-columns="3">
                <Gauge label="Indexes" value={pinecone.usage.indexesInProject} limit={plan.indexes} unit="used" />
                <Gauge label="Namespaces" value={pinecone.usage.namespaces.length} limit={plan.namespacesPerIndex} unit="used" />
                <Gauge label="Records" value={pinecone.usage.totalRecords} />
              </ul>
              <p data-role="note">
                <small>
                  {pinecone.usage.namespaces.length === 0
                    ? "Nothing stored yet"
                    : pinecone.usage.namespaces.map((item) => `${n(item.records)} ${item.label}`).join(" · ")}{" "}
                  in <code>{pinecone.index}</code>, read {ago(limits.checkedAt, now)}.
                </small>
              </p>
            </>
          ) : null}
          {pinecone.error ? <p role="alert">Couldn&apos;t read Pinecone: {pinecone.error.message}</p> : null}
          {!pinecone.connected && !pinecone.error ? (
            <p data-role="note">
              This computer uses local ChromaDB, which has no plan limits. Pinecone&apos;s apply once{" "}
              <code>PINECONE_API_KEY</code> is set, as on Vercel.
            </p>
          ) : null}
          <details>
            <summary>{plan.plan} plan limits</summary>
            <dl>
              <dt>Storage</dt>
              <dd>{n(plan.storageGb)} GB · {plan.region}</dd>
              <dt>Reads</dt>
              <dd>{n(plan.readUnitsPerMonth)} units a month</dd>
              <dt>Writes</dt>
              <dd>{n(plan.writeUnitsPerMonth)} units a month</dd>
              <dt>Embedding</dt>
              <dd>
                {n(plan.embeddingTokensPerMonth)} tokens a month
                {plan.embeddingTokensNote ? <small> ({plan.embeddingTokensNote.toLowerCase()})</small> : null}
              </dd>
              <dt>Indexes</dt>
              <dd>{n(plan.indexes)}, up to {n(plan.namespacesPerIndex)} namespaces each</dd>
              <dt>Monthly use</dt>
              <dd>
                Reads, writes, tokens, and storage are only in the{" "}
                <a href="https://app.pinecone.io/" target="_blank" rel="noreferrer">Pinecone console</a> (Usage).
              </dd>
            </dl>
          </details>
        </>
      ) : null}

      {limits ? (
        <p data-role="note">
          <small>Published limits checked {longDate(limits.publishedAsOf)}. Live numbers are always current.</small>
        </p>
      ) : null}
    </div>
  );

  return (
    <div data-role="rail-foot">
      <button
        type="button"
        data-role="limits-trigger"
        popoverTarget={PANEL_ID}
        aria-label={sealLabel}
        data-open={open || undefined}
        data-attention={attention || undefined}
      >
        <span data-role="limits-seal">
          <LimitsIcon size={24} fraction={today ? today.remaining / today.limit : null} />
        </span>
        <span data-role="stack">
          {services.map((service) => <span key={service}>{service}</span>)}
        </span>
      </button>
      {mounted ? createPortal(panelContent, document.body) : null}
    </div>
  );
}
