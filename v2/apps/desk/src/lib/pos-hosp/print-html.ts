/**
 * Print an 80mm KOT / receipt slip through a hidden iframe.
 * Never use window.open(..., "noopener") — Chrome returns null and the slip never prints.
 */
export function printHtml(html: string, title = "Hotel OS print"): void {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("title", title);
  iframe.setAttribute("aria-hidden", "true");
  Object.assign(iframe.style, {
    position: "fixed",
    right: "0",
    bottom: "0",
    width: "0",
    height: "0",
    border: "0",
    opacity: "0",
    pointerEvents: "none",
  });
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    const blob = new Blob([html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const w = window.open(url, "_blank");
    if (w) {
      w.addEventListener("load", () => {
        w.focus();
        w.print();
      });
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  let printed = false;
  const run = () => {
    if (printed) return;
    printed = true;
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      /* Esc / F10 listeners live on the desk window — never leave keyboard focus in the print frame. */
      window.focus();
      window.setTimeout(() => iframe.remove(), 1500);
    }
  };

  if (iframe.contentDocument?.readyState === "complete") {
    window.setTimeout(run, 50);
  } else {
    iframe.addEventListener("load", () => window.setTimeout(run, 50), { once: true });
    window.setTimeout(run, 300);
  }
}

export function escapeHtml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
