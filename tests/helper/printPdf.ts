import type { Page } from "@playwright/test";

/**
 * Helpers for the print pages (`TypstPrintPreview`): read the text of the
 * generated PDF, and stub the browser's print and share calls.
 *
 * On a desktop browser the preview loads the PDF in a hidden `iframe`, and
 * Print calls the iframe's `print()` once that iframe has loaded. Playwright's
 * headless Chromium has no PDF viewer, so the iframe never loads and Print
 * opens the PDF in a new tab instead (`window.open(blobUrl)`). On a touch
 * device that can share files, the button is "Share" and calls
 * `navigator.share({ files })`.
 */

/** Returns the text of each page of a PDF, with whitespace collapsed. */
export async function readPdfPages(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await pdfjs.getDocument({ data: bytes }).promise;
  const pages: string[] = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    const content = await (await pdf.getPage(number)).getTextContent();
    pages.push(
      content.items
        .map((item) => ("str" in item ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " "),
    );
  }
  return pages;
}

/**
 * Returns the text of each page of the PDF that the print preview loaded in
 * its iframe. Wait for the preview first (e.g. for the Print button to be
 * enabled). `iframeSelector` picks the iframe when the page has several.
 */
export async function readPrintedPages(
  page: Page,
  iframeSelector = "iframe",
): Promise<string[]> {
  const bytes = await page.evaluate(async (selector) => {
    const frame = document.querySelector<HTMLIFrameElement>(selector);
    if (!frame?.src) throw new Error(`No PDF iframe matches "${selector}"`);
    return Array.from(
      new Uint8Array(await (await fetch(frame.src)).arrayBuffer()),
    );
  }, iframeSelector);
  return readPdfPages(new Uint8Array(bytes));
}

/** The text of all pages of the printed PDF, joined with spaces. */
export async function readPrintedText(
  page: Page,
  iframeSelector?: string,
): Promise<string> {
  return (await readPrintedPages(page, iframeSelector)).join(" ");
}

/** A recorded print: a `print()` call, or a PDF opened in a new tab. */
export interface PrintCall {
  /**
   * "window" for `window.print()`, "iframe" for an iframe's `print()`, and
   * "new-tab" for `window.open()` of a `blob:` URL (the preview's fallback,
   * which headless Chromium takes).
   */
  target: "window" | "iframe" | "new-tab";
  /** The iframe's title (the print preview uses the document title). */
  title?: string;
  /** The opened URL, for "new-tab". */
  url?: string;
}

/** A recorded `navigator.share()` call; files are described, not copied. */
export interface ShareCall {
  title?: string;
  text?: string;
  url?: string;
  files: { name: string; type: string; size: number }[];
}

interface PrintStubState {
  prints: PrintCall[];
  shares: ShareCall[];
  sharedFiles: File[][];
}

declare global {
  interface Window {
    __e2ePrintStub?: PrintStubState;
  }
}

/**
 * Replaces `window.print()`, every iframe's `print()`, `window.open()` of a
 * `blob:` URL (other URLs still open) and `navigator.share()` with
 * recorders, so no print dialog, PDF tab or share sheet opens. Call it
 * before `page.goto()`. Read the calls with {@link printCalls} and
 * {@link shareCalls}. With `canShare` (default true), `navigator.canShare()`
 * accepts files; on a touch device (`hasTouch` + coarse pointer) the preview
 * then offers "Share". Pass `false` to test the open-in-new-tab fallback.
 *
 * Note: the auto-print pages wait for the print dialog to take focus and
 * then go back; with the stub, they go back after about 3 seconds.
 */
export async function stubWindowPrint(
  page: Page,
  { canShare = true }: { canShare?: boolean } = {},
): Promise<void> {
  await page.addInitScript(
    ({ canShare }) => {
      // Init scripts also run in child frames; record in the top window only.
      if (window !== window.top) return;
      const state: PrintStubState = { prints: [], shares: [], sharedFiles: [] };
      window.__e2ePrintStub = state;

      window.print = () => {
        state.prints.push({ target: "window" });
      };

      const open = window.open.bind(window);
      window.open = (url?: string | URL, ...rest) => {
        if (url && String(url).startsWith("blob:")) {
          state.prints.push({ target: "new-tab", url: String(url) });
          return null;
        }
        return open(url, ...rest);
      };

      // The preview calls `iframe.contentWindow.print()`. Patch that window
      // whenever a script reads it, since the iframe's document is replaced
      // when its PDF loads.
      const descriptor = Object.getOwnPropertyDescriptor(
        HTMLIFrameElement.prototype,
        "contentWindow",
      )!;
      Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", {
        ...descriptor,
        get(this: HTMLIFrameElement) {
          const frameWindow = descriptor.get!.call(this) as Window | null;
          const title = this.title || undefined;
          try {
            if (frameWindow) {
              frameWindow.print = () => {
                state.prints.push({ target: "iframe", title });
              };
            }
          } catch {
            // A cross-origin frame cannot be patched.
          }
          return frameWindow;
        },
      });

      Object.defineProperty(navigator, "canShare", {
        configurable: true,
        value: (data?: ShareData) => canShare && !!data,
      });
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: async (data: ShareData = {}) => {
          const files = data.files ?? [];
          state.sharedFiles.push(files);
          state.shares.push({
            title: data.title,
            text: data.text,
            url: data.url,
            files: files.map(({ name, type, size }) => ({ name, type, size })),
          });
        },
      });
    },
    { canShare },
  );
}

/** The `print()` calls recorded by {@link stubWindowPrint}, oldest first. */
export async function printCalls(page: Page): Promise<PrintCall[]> {
  return page.evaluate(() => window.__e2ePrintStub?.prints ?? []);
}

/** The `navigator.share()` calls recorded by {@link stubWindowPrint}, oldest first. */
export async function shareCalls(page: Page): Promise<ShareCall[]> {
  return page.evaluate(() => window.__e2ePrintStub?.shares ?? []);
}

/**
 * Returns the text of each page of a PDF shared through the stubbed
 * `navigator.share()`: the first file of share call `callIndex`.
 */
export async function readSharedPdfPages(
  page: Page,
  callIndex = 0,
): Promise<string[]> {
  const bytes = await page.evaluate(async (index) => {
    const file = window.__e2ePrintStub?.sharedFiles[index]?.[0];
    if (!file) throw new Error(`Share call ${index} has no file`);
    return Array.from(new Uint8Array(await file.arrayBuffer()));
  }, callIndex);
  return readPdfPages(new Uint8Array(bytes));
}

/** A piece of text in a printed PDF, with its font. */
export interface PdfTextRun {
  text: string;
  /**
   * The id pdf.js gives the run's font: runs in the same font (and weight)
   * share it. The print templates embed a variable font, so the font names
   * don't tell the weights apart; compare the ids of runs instead.
   */
  font: string;
}

/** What the print preview's PDF draws: its text runs and how many images. */
export interface PrintedPdfContent {
  runs: PdfTextRun[];
  images: number;
}

/**
 * Reads the PDF that the print preview loaded in its iframe: its text runs
 * with their fonts (to tell bold text from regular) and the number of images
 * drawn. Wait for the preview first, as for {@link readPrintedPages}.
 */
export async function readPrintedContent(
  page: Page,
  iframeSelector = "iframe",
): Promise<PrintedPdfContent> {
  const bytes = await page.evaluate(async (selector) => {
    const frame = document.querySelector<HTMLIFrameElement>(selector);
    if (!frame?.src) throw new Error(`No PDF iframe matches "${selector}"`);
    return Array.from(
      new Uint8Array(await (await fetch(frame.src)).arrayBuffer()),
    );
  }, iframeSelector);
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise;
  const runs: PdfTextRun[] = [];
  let images = 0;
  for (let number = 1; number <= pdf.numPages; number++) {
    const pdfPage = await pdf.getPage(number);
    const operators = await pdfPage.getOperatorList();
    images += operators.fnArray.filter(
      (fn) =>
        fn === pdfjs.OPS.paintImageXObject ||
        fn === pdfjs.OPS.paintInlineImageXObject,
    ).length;
    const content = await pdfPage.getTextContent();
    for (const item of content.items) {
      if ("str" in item && item.str.trim()) {
        runs.push({ text: item.str, font: item.fontName });
      }
    }
  }
  return { runs, images };
}
