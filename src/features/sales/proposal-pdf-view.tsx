import { useEffect, useRef, useState } from "react";
import type { ProposalVersion } from "../../../shared/proposals";
import { T } from "../../app/copy";
import { ErrorText, LoadingSkeleton } from "../../components/shared";
import { proposalExport } from "../documents/export/proposal-export";

// FLOW-419: the current version as a PDF, every page, scrolling vertically and
// as wide as the page's content area. The source is the version's stored PDF,
// else the PDF made in the browser from its .docx (FLOW-402).

export type ProposalPdf = { blob: Blob; url: string; fileName: string };

// The version's PDF, fetched (or made) once per version. The blob URL backs the
// Open button and the view, and is released when the version changes.
export function useProposalPdf(eventTitle: string, version: ProposalVersion | undefined) {
  const [state, setState] = useState<{ versionId: string; pdf?: ProposalPdf; error?: string } | null>(null);
  const versionId = version?.id;
  // The signed links change on every reload; the version's files don't.
  const source = useRef(version);
  source.current = version;
  useEffect(() => {
    const current = source.current;
    if (!versionId || !current) return;
    let live = true;
    let url = "";
    setState({ versionId });
    proposalExport({ eventTitle, version: current.number, docx: current.docx, pdf: current.pdf }, "pdf")
      .then(({ blob, fileName }) => {
        url = URL.createObjectURL(blob);
        if (live) setState({ versionId, pdf: { blob, url, fileName } });
        else URL.revokeObjectURL(url);
      })
      .catch(() => {
        if (live) setState({ versionId, error: "This version's PDF couldn't be shown. Download it instead." });
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [versionId, eventTitle]);
  const mine = state?.versionId === versionId ? state : null;
  return { pdf: mine?.pdf ?? null, error: mine?.error ?? "", loading: Boolean(versionId) && !mine?.pdf && !mine?.error };
}

export function ProposalPdfView({ pdf, error, loading }: { pdf: ProposalPdf | null; error: string; loading: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [renderError, setRenderError] = useState("");
  const [pages, setPages] = useState(0);
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const measure = () => setWidth((current) => {
      const next = Math.floor(element.clientWidth);
      // Small changes (a scrollbar appearing) don't redraw every page.
      return Math.abs(next - current) > 24 ? next : current;
    });
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [pdf]);
  useEffect(() => {
    const element = container.current;
    if (!pdf || !element || !width) return;
    let cancelled = false;
    setRenderError("");
    (async () => {
      const pdfjs = await import("pdfjs-dist");
      if (!pdfjs.GlobalWorkerOptions.workerSrc) {
        const { default: workerUrl } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      }
      const document = await pdfjs.getDocument({ data: new Uint8Array(await pdf.blob.arrayBuffer()) }).promise;
      try {
        if (cancelled) return;
        setPages(document.numPages);
        const canvases: HTMLCanvasElement[] = [];
        const ratio = window.devicePixelRatio || 1;
        for (let number = 1; number <= document.numPages && !cancelled; number += 1) {
          const page = await document.getPage(number);
          const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
          const canvas = window.document.createElement("canvas");
          canvas.className = "proposal-pdf-page";
          canvas.width = Math.floor(viewport.width * ratio);
          canvas.height = Math.floor(viewport.height * ratio);
          canvas.style.width = `${Math.floor(viewport.width)}px`;
          canvas.style.height = `${Math.floor(viewport.height)}px`;
          canvas.setAttribute("role", "img");
          canvas.setAttribute("aria-label", `Page ${number} of ${document.numPages}`);
          await page.render({ canvasContext: canvas.getContext("2d")!, viewport, transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0] }).promise;
          canvases.push(canvas);
        }
        if (!cancelled) element.replaceChildren(...canvases);
      } finally {
        await document.destroy();
      }
    })().catch(() => {
      if (!cancelled) setRenderError("This version's PDF couldn't be shown. Download it instead.");
    });
    return () => { cancelled = true; };
  }, [pdf, width]);
  return (
    <div className="proposal-pdf" aria-label="Proposal PDF" aria-busy={loading} data-pages={pages || undefined}>
      {loading && <LoadingSkeleton />}
      <ErrorText message={error || renderError} />
      {loading && <p className="muted"><T id="proposal-page.pdf.loading">Loading the proposal…</T></p>}
      <div ref={container} className="proposal-pdf-pages" />
    </div>
  );
}
