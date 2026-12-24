"use client";

import { useCallback, useEffect, useRef } from "react";
import { TURNSTILE_KEY } from "@/lib/config";

/** What we use of Cloudflare Turnstile. Cloudflare requires its script to come from its own address. */
interface Turnstile {
  render(box: HTMLElement, options: Record<string, unknown>): string;
  reset(id: string): void;
  remove(id: string): void;
}
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}
const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const PATIENCE = 30_000;
/** Cloudflare calls these passing trouble, and its widget tries again by itself, every 8 seconds. */
const PASSING = /^(300|600)/;
const TRIES = 3;

/** The check could not be made. `code` is Cloudflare's, if its script got far enough to give one. */
export class CheckFailed extends Error {
  constructor(readonly code?: string) {
    super("The check that a visitor is a person could not be made.");
  }
}

let loading: Promise<Turnstile> | null = null;
/** Fetched only where somebody can sign in, and once. After a failure the next try starts afresh. */
function load(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new CheckFailed()));
    script.onerror = () => {
      script.remove();
      reject(new CheckFailed());
    };
    document.head.append(script);
  }).catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

type Waiting = { resolve: (token: string) => void; reject: (e: Error) => void };

/** Cloudflare's check that a visitor is a person. Put `box` in the form: it stays empty unless
 *  Cloudflare wants a click. `pass()` gives a fresh token for one request to Supabase, waiting for
 *  it if need be, or throws `CheckFailed`; without a key (`TURNSTILE_KEY`), it gives undefined. */
export function useHumanCheck() {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<{ turnstile: Turnstile; id: string } | null>(null);
  const token = useRef<string | null>(null);
  const asked = useRef(false); // a click is wanted: take as long as you need
  const waiting = useRef<Waiting | null>(null);
  const errors = useRef(0); // in a row

  const settle = useCallback((result: string | CheckFailed) => {
    const waiter = waiting.current;
    waiting.current = null;
    if (typeof result !== "string") waiter?.reject(result);
    else if (waiter) waiter.resolve(result);
    else token.current = result; // kept until the form is sent
  }, []);

  const start = useCallback(async () => {
    try {
      const turnstile = await load();
      if (!box.current || widget.current) return;
      const id = turnstile.render(box.current, {
        sitekey: TURNSTILE_KEY,
        appearance: "interaction-only",
        size: "flexible",
        theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
        "response-field": false,
        callback: (passed: string) => {
          asked.current = false;
          errors.current = 0;
          settle(passed);
        },
        "before-interactive-callback": () => (asked.current = true),
        "expired-callback": () => (token.current = null), // Turnstile gets another by itself
        "error-callback": (code: unknown) => {
          asked.current = false;
          errors.current += 1;
          if (!PASSING.test(String(code)) || errors.current >= TRIES)
            settle(new CheckFailed(String(code)));
          return true; // dealt with: nothing for the browser's log
        },
      });
      widget.current = { turnstile, id };
    } catch {
      settle(new CheckFailed());
    }
  }, [settle]);

  useEffect(() => {
    if (!TURNSTILE_KEY) return;
    void start();
    return () => {
      widget.current?.turnstile.remove(widget.current.id);
      widget.current = null;
      token.current = null;
    };
  }, [start]);

  const pass = useCallback(async (): Promise<string | undefined> => {
    if (!TURNSTILE_KEY) return undefined;
    let passed = token.current;
    token.current = null; // each one works once
    if (!passed) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        passed = await new Promise<string>((resolve, reject) => {
          waiting.current = { resolve, reject };
          timer = setTimeout(() => !asked.current && settle(new CheckFailed()), PATIENCE);
          if (!widget.current) void start(); // the script did not load before
        });
      } finally {
        clearTimeout(timer);
      }
    }
    return passed;
  }, [settle, start]);

  /** After a request: gets the next token ready, in case the form is sent again. */
  const renew = useCallback(() => {
    if (!widget.current) return;
    token.current = null;
    widget.current.turnstile.reset(widget.current.id);
  }, []);

  return { box: TURNSTILE_KEY ? <div ref={box} className="empty:hidden" /> : null, pass, renew };
}
