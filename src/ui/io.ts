// Fájlnyitás és -mentés. Tauri alatt natív párbeszédablak + Rust parancsok,
// sima böngészőben (npm run dev) HTML-es tartalék, így a felület Tauri nélkül is kipróbálható.

export interface PickedFile {
  name: string;
  bytes: Uint8Array;
}

export interface Filter {
  name: string;
  extensions: string[];
}

const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
const baseName = (p: string) => p.split(/[\\/]/).pop() || p;

export async function pickFiles(title: string, filters: Filter[], multiple: boolean): Promise<PickedFile[]> {
  if (inTauri) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const { invoke } = await import('@tauri-apps/api/core');
    const sel = await open({ title, filters, multiple });
    if (!sel) return [];
    const paths = Array.isArray(sel) ? sel : [sel];
    const out: PickedFile[] = [];
    for (const path of paths) {
      const data = await invoke<number[]>('read_file', { path });
      out.push({ name: baseName(path), bytes: Uint8Array.from(data) });
    }
    return out;
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = multiple;
    input.accept = filters.flatMap((f) => f.extensions.map((e) => `.${e}`)).join(',');
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      resolve(await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
    };
    input.oncancel = () => resolve([]);
    input.click();
  });
}

/** Igaz, ha a mentés megtörtént. */
export async function saveFile(title: string, defaultName: string, filters: Filter[], data: Uint8Array | string): Promise<boolean> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  if (inTauri) {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { invoke } = await import('@tauri-apps/api/core');
    const path = await save({ title, defaultPath: defaultName, filters });
    if (!path) return false;
    await invoke('write_file', { path, data: Array.from(bytes) });
    return true;
  }
  const url = URL.createObjectURL(new Blob([bytes.slice()]));
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultName;
  document.body.append(a); // egyes motorok csak a dokumentumba illesztett linknél tartják meg a fájlnevet
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

/**
 * Fájlok ablakba húzása. Tauri alatt a webnézet nem kapja meg a HTML5 drop eseményt (a Tauri elfogja),
 * ezért a Tauri saját eseményét használjuk, sima böngészőben a megszokott dragover/drop eseményeket.
 * `hover` jelzi, hogy épp fájl van az ablak fölött (a behúzózóna kiemeléséhez).
 */
export async function onFileDrop(handler: (files: PickedFile[]) => void, hover: (over: boolean) => void): Promise<void> {
  if (inTauri) {
    const { getCurrentWebview } = await import('@tauri-apps/api/webview');
    const { invoke } = await import('@tauri-apps/api/core');
    await getCurrentWebview().onDragDropEvent(async (ev) => {
      const p = ev.payload;
      if (p.type === 'enter' || p.type === 'over') hover(true);
      else if (p.type === 'leave') hover(false);
      else if (p.type === 'drop') {
        hover(false);
        const out: PickedFile[] = [];
        for (const path of p.paths) {
          const data = await invoke<number[]>('read_file', { path });
          out.push({ name: baseName(path), bytes: Uint8Array.from(data) });
        }
        if (out.length > 0) handler(out);
      }
    });
    return;
  }
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  let depth = 0;
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    depth++;
    hover(true);
  });
  window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) hover(false);
  });
  window.addEventListener('dragover', (e) => {
    if (hasFiles(e)) e.preventDefault(); // enélkül a böngésző megnyitná a fájlt
  });
  window.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    hover(false);
    const files = Array.from(e.dataTransfer?.files ?? []);
    const out = await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
    if (out.length > 0) handler(out);
  });
}
