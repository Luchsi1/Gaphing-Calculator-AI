// Dateien und Zwischenablage über Browser-Funktionen (laufen auch in der Tauri-Webansicht; ohne Zusatz-Plugins).
export function downloadBlob(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 2000);
}

export const downloadText = (name: string, text: string, mime = "text/plain"): void =>
  downloadBlob(name, new Blob([text], { type: `${mime};charset=utf-8` }));

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export async function copyImage(blob: Blob): Promise<boolean> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ [blob.type || "image/png"]: blob })]);
    return true;
  } catch {
    return false;
  }
}

/** Öffnet den Dateiwähler und liefert Name und Text der gewählten Datei (null bei Abbruch). */
export function pickTextFile(accept = ".json,application/json"): Promise<{ name: string; text: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.style.display = "none";
    let done = false;
    const finish = (v: { name: string; text: string } | null): void => {
      if (done) return;
      done = true;
      input.remove();
      resolve(v);
    };
    input.addEventListener("change", () => {
      const f = input.files && input.files[0];
      if (!f) return finish(null);
      f.text().then((text) => finish({ name: f.name, text }), () => finish(null));
    });
    input.addEventListener("cancel", () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}

/** Dateiname ohne Sonderzeichen */
export const safeFileName = (name: string, ext: string): string => {
  const base = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/\s+/g, " ").trim().slice(0, 60) || "Projekt";
  return `${base}.${ext}`;
};
