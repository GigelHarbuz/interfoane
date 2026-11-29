/* GFileBrowser 1.1 — reads file_table.json and renders the archive. */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const svg = (body) =>
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" ' +
    'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + body + "</svg>";

  const ICONS = {
    folder: svg('<path d="M3 6.5h6.2l1.9 2.1H21v10.9H3z"/>'),
    image: svg('<rect x="3.5" y="5" width="17" height="14" rx="1"/><circle cx="8.5" cy="9.5" r="1.4"/><path d="M3.5 16l4.5-4 4 3.5 3-2.5 5.5 4.5"/>'),
    video: svg('<rect x="3" y="5.5" width="18" height="13" rx="1.5"/><path d="M10 9.2l5 2.8-5 2.8z" fill="currentColor" stroke="none"/>'),
    audio: svg('<path d="M9 17.6V6.2l9-1.7v11.4"/><circle cx="6.4" cy="18" r="2.7" fill="currentColor" stroke="none"/><circle cx="15.4" cy="16.1" r="2.7" fill="currentColor" stroke="none"/>'),
    text: svg('<path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4"/><path d="M9 11.5h6M9 15h6M9 18.5h3"/>'),
    pdf: svg('<path d="M6 3.5h8l4 4v13H6z" fill="var(--icon-soft)"/><path d="M14 3.5v4h4"/><path d="M9 11.5h6M9 15h6M9 18.5h3"/>'),
    other: svg('<path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4"/>'),
    file: svg('<path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4"/>')
  };

  const CATS = {
    image: "jpg jpeg png gif webp avif svg bmp ico tif tiff heic heif",
    video: "mp4 webm ogv mov m4v mkv avi wmv flv",
    audio: "mp3 wav ogg oga m4a flac aac opus wma aiff",
    text: "txt md markdown log csv tsv json xml yml yaml html htm css js mjs ts jsx tsx py java c cpp h hpp cs go rs rb php sh bat ps1 ini cfg toml sql srt vtt",
    pdf: "pdf",
    other: ""
  };

  const EXT_TO_CAT = new Map();
  for (const [cat, exts] of Object.entries(CATS)) {
    for (const ext of exts.split(" ").filter(Boolean)) EXT_TO_CAT.set(ext, cat);
  }

  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const VERSION = "1.1";

  const state = {
    manifest: null,
    root: null,
    folders: new Map(),
    files: [],
    folder: "",
    query: "",
    limit: 150,
    currentList: [],
    viewerFiles: [],
    viewerIndex: -1,
    textAbort: null
  };

  const viewer = $("viewer");
  const viewerBody = $("viewerBody");
  const searchInput = $("searchInput");
  let searchTimer = 0;

  /* ---------- helpers ---------- */

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function fmtBytes(n) {
    n = Number(n) || 0;
    if (n <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let i = 0;
    let v = n;
    while (v >= 1024 && i < units.length - 1) {
      v /= 1024;
      i += 1;
    }
    const digits = i === 0 || v >= 100 ? 0 : 1;
    return `${v.toFixed(digits).replace(/\.0$/, "")} ${units[i]}`;
  }

  function fmtCount(n, word) {
    return `${Number(n).toLocaleString()} ${Number(n) === 1 ? word : word + "s"}`;
  }

  function parseDate(value) {
    if (!value) return null;
    const d = typeof value === "number" ? new Date(value * 1000) : new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function fmtDate(value) {
    const d = parseDate(value);
    if (!d) return "\u2014";
    return `${String(d.getDate()).padStart(2, "0")} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  }

  function fmtDateTime(value) {
    const d = parseDate(value);
    if (!d) return "";
    return `${fmtDate(value)}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  function typeLabel(file) {
    return file.ext ? file.ext.slice(0, 5).toUpperCase() : "FILE";
  }

  function fileUrl(file) {
    const raw = String(file.stored || file.name || "");
    return "files/" + raw.replace(/\\/g, "/").split("/").map(encodeURIComponent).join("/");
  }

  function hashFor(path) {
    return "#/" + String(path || "").split("/").filter(Boolean).map(encodeURIComponent).join("/");
  }

  function pathFromHash() {
    let raw = location.hash || "";
    if (raw.startsWith("#")) raw = raw.slice(1);
    if (raw.startsWith("/")) raw = raw.slice(1);
    if (!raw) return "";
    try {
      return raw.split("/").filter(Boolean).map(decodeURIComponent).join("/");
    } catch (_) {
      return "";
    }
  }

  function isTyping(target) {
    return Boolean(target && target.closest && target.closest("input, textarea, select, [contenteditable='true']"));
  }

  /* ---------- manifest ---------- */

  async function loadManifest() {
    if (window.GFB_FILE_TABLE) return window.GFB_FILE_TABLE;
    let fetchError = null;
    try {
      const res = await fetch("file_table.json", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      fetchError = err;
    }

    // file_table.js is written alongside the JSON so the page also works from file://
    try {
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "file_table.js?v=" + Date.now();
        script.onload = resolve;
        script.onerror = () => reject(new Error("file_table.js not found"));
        document.head.append(script);
      });
      if (window.GFB_FILE_TABLE) return window.GFB_FILE_TABLE;
    } catch (_) {
      // fall through to the original error
    }
    throw fetchError || new Error("file_table.json could not be loaded");
  }

  function normalize(raw) {
    if (!raw || typeof raw !== "object") throw new Error("The index is empty.");
    if (!raw.root || typeof raw.root !== "object") throw new Error("The index has no folder tree.");

    const folders = new Map();
    const treeFiles = [];

    function fileFrom(node, parentPath) {
      const name = String(node.name != null ? node.name : (node.path ? String(node.path).split("/").pop() : "Untitled"));
      let path = node.path != null ? String(node.path) : (parentPath ? parentPath + "/" + name : name);
      path = path.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      const stored = String(node.stored != null ? node.stored : name).replace(/\\/g, "/");
      let ext = node.ext != null ? String(node.ext) : "";
      ext = ext.replace(/^\./, "").toLowerCase();
      if (!ext) {
        const dot = name.lastIndexOf(".");
        if (dot > 0) ext = name.slice(dot + 1).toLowerCase();
      }
      const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
      return {
        type: "file",
        name,
        path,
        folder,
        stored,
        ext,
        cat: EXT_TO_CAT.get(ext) || "other",
        size: Number(node.size) || 0,
        mtime: node.mtime || ""
      };
    }

    function folderFrom(node, parentPath) {
      const name = String(node.name != null ? node.name : "Untitled");
      let path = node.path != null ? String(node.path) : (parentPath ? parentPath + "/" + name : "");
      path = path.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
      const out = { type: "folder", name, path, children: [] };
      folders.set(path, out);
      const children = Array.isArray(node.children) ? node.children : [];
      for (const child of children) {
        if (!child || typeof child !== "object") continue;
        if (child.type === "folder" || Array.isArray(child.children)) {
          out.children.push(folderFrom(child, path));
        } else {
          const file = fileFrom(child, path);
          out.children.push(file);
          treeFiles.push(file);
        }
      }
      return out;
    }

    const root = folderFrom(raw.root, "");
    const files = Array.isArray(raw.files) && raw.files.length
      ? raw.files.map((node) => fileFrom(node, ""))
      : treeFiles;

    return { root, files, folders };
  }

  function countTree(node) {
    let files = 0;
    let bytes = 0;
    let folders = 0;
    for (const child of node.children) {
      if (child.type === "folder") {
        const sub = countTree(child);
        files += sub.files;
        bytes += sub.bytes;
        folders += 1 + sub.folders;
      } else {
        files += 1;
        bytes += child.size || 0;
      }
    }
    node._files = files;
    node._bytes = bytes;
    node._folders = folders;
    return { files, bytes, folders };
  }

  /* ---------- navigation ---------- */

  function go(path) {
    if (state.query) {
      state.query = "";
      searchInput.value = "";
    }
    const target = hashFor(path);
    if (location.hash === target) {
      render();
    } else {
      location.hash = target;
    }
  }

  function renderCrumbs() {
    const nav = $("crumbs");
    nav.replaceChildren();
    nav.append(el("span", "slash", "/"));
    let acc = "";
    for (const part of state.folder.split("/").filter(Boolean)) {
      acc = acc ? acc + "/" + part : part;
      const link = el("a", null, part);
      link.href = hashFor(acc);
      link.dataset.path = acc;
      nav.append(link, el("span", "slash", "/"));
    }
  }

  function renderSummary(node) {
    const summary = $("summary");
    if (state.query) {
      const n = state.currentList.length;
      summary.textContent = n
        ? `${fmtCount(n, "match")} across the archive for \u201c${state.query}\u201d`
        : `No matches across the archive for \u201c${state.query}\u201d`;
      return;
    }
    summary.textContent = `${fmtCount(node._files || 0, "file")} \u00b7 ` +
      `${fmtCount(node._folders || 0, "folder")} \u00b7 ${fmtBytes(node._bytes || 0)}`;
  }

  function folderRow(folder) {
    const li = document.createElement("li");
    const link = el("a", "folder-row");
    link.href = hashFor(folder.path);
    const icon = el("span", "icon");
    icon.innerHTML = ICONS.folder;
    const name = el("span", "folder-name", folder.name);
    const meta = el("span", "folder-meta", fmtCount(folder._files || 0, "file"));
    link.append(icon, name, meta);
    li.append(link);
    return li;
  }

  function fileRow(file) {
    const li = el("li", "file-row");
    li.dataset.path = file.path;

    const icon = el("span", "icon");
    icon.innerHTML = ICONS[file.cat] || ICONS.file;

    const main = el("div", "file-main");
    const name = el("span", "file-name", file.name);
    name.title = file.path;
    main.append(name);

    if (state.query) {
      main.append(el("span", "file-path", file.path));
    }

    main.append(el("span", "file-mobile", `${fmtBytes(file.size)} \u00b7 ${typeLabel(file)} \u00b7 ${fmtDate(file.mtime)}`));

    const actions = el("div", "actions");
    const view = el("button", "btn btn-view", "View");
    view.type = "button";
    view.setAttribute("aria-label", `View ${file.name}`);
    view.addEventListener("click", () => openViewer(file, state.currentList));

    const download = el("a", "btn btn-dl", "Download");
    download.href = fileUrl(file);
    download.download = file.name;
    download.setAttribute("aria-label", `Download ${file.name}`);

    actions.append(view, download);
    li.append(icon, main, actions);
    return li;
  }

  function renderEmpty(node, folders, files) {
    const empty = $("empty");
    empty.replaceChildren();

    if (state.currentList.length > 0) {
      empty.hidden = true;
      return;
    }

    if (state.query) {
      empty.hidden = false;
      empty.append(el("p", "empty-title", "No matches."));
      empty.append(el("p", null, `Nothing in the archive matches \u201c${state.query}\u201d.`));
      const clear = el("button", "btn", "Clear search");
      clear.type = "button";
      clear.addEventListener("click", () => {
        state.query = "";
        searchInput.value = "";
        render();
      });
      empty.append(clear);
      return;
    }

    if (files.length > 0) {
      empty.hidden = true;
      return;
    }

    if (folders.length > 0) {
      empty.hidden = true;
      return;
    }

    empty.hidden = false;
    if (!state.folder && state.files.length > 0) {
      empty.append(el("p", "empty-title", "No files at the top level."));
      empty.append(el("p", null, "Open a folder, or search the whole archive."));
      const search = el("button", "btn", "Search all files");
      search.type = "button";
      search.addEventListener("click", () => searchInput.focus());
      empty.append(search);
    } else {
      empty.append(el("p", "empty-title", ":("));
      empty.append(el("p", null, "This folder is emty!"));
    }
  }

  function renderFiles(files) {
    const list = $("fileList");
    list.replaceChildren();
    for (const file of files) list.append(fileRow(file));
  }

  function render() {
    if (!state.manifest) return;

    let folderPath = pathFromHash();
    if (folderPath && !state.folders.has(folderPath)) {
      folderPath = "";
      history.replaceState(null, "", hashFor(""));
    }
    state.folder = folderPath;

    const node = state.folders.get(folderPath) || state.root;
    const directFolders = node.children.filter((child) => child.type === "folder");
    const directFiles = node.children.filter((child) => child.type === "file");

    let list;
    if (state.query) {
      const needle = state.query.toLocaleLowerCase();
      list = state.files
        .filter((file) => file.name.toLocaleLowerCase().includes(needle) || file.path.toLocaleLowerCase().includes(needle))
        .sort((a, b) => collator.compare(a.path, b.path));
    } else {
      list = directFiles;
    }

    state.currentList = list;

    renderCrumbs();
    renderSummary(node);
    document.title = `${folderPath ? folderPath.split("/").pop() : state.root.name} \u00b7 GFileBrowser ${VERSION}`;

    const foldersSection = $("foldersSection");
    const folderList = $("folderList");
    folderList.replaceChildren();
    if (!state.query && directFolders.length) {
      for (const folder of directFolders) folderList.append(folderRow(folder));
      foldersSection.hidden = false;
    } else {
      foldersSection.hidden = true;
    }

    const shown = list.slice(0, state.limit);
    renderFiles(shown);
    renderEmpty(node, directFolders, directFiles);

    const moreWrap = $("moreWrap");
    if (list.length > state.limit) {
      moreWrap.hidden = false;
      $("moreBtn").textContent = `Show ${Math.min(150, list.length - state.limit)} more`;
      $("moreCount").textContent = `Showing ${state.limit} of ${list.length}`;
    } else {
      moreWrap.hidden = true;
    }

    $("footMeta").textContent = `${fmtCount(state.files.length, "file")} \u00b7 ` +
      `${fmtCount(Math.max(0, state.folders.size - 1), "folder")}`;
    const built = fmtDateTime(state.manifest.generated_at);
    $("builtAt").textContent = built ? `Built ${built}` : "";
  }

  /* ---------- viewer ---------- */

  function openViewer(file, list) {
    const files = Array.isArray(list) && list.length ? list.slice() : [file];
    let index = files.findIndex((item) => item.path === file.path);
    if (index < 0) {
      files.length = 0;
      files.push(file);
      index = 0;
    }
    state.viewerFiles = files;
    state.viewerIndex = index;
    if (!viewer.open) viewer.showModal();
    fillViewer();
  }

  function fillViewer() {
    const file = state.viewerFiles[state.viewerIndex];
    if (!file) return;

    $("viewerName").textContent = file.name;
    $("viewerMeta").textContent = `${file.path} \u00b7 ${fmtBytes(file.size)} \u00b7 ${fmtDate(file.mtime)}`;
    $("viewerMeta").title = file.path;
    $("viewerIcon").innerHTML = ICONS[file.cat] || ICONS.file;

    const url = fileUrl(file);
    $("viewerOpen").href = url;
    const download = $("viewerDownload");
    download.href = url;
    download.download = file.name;

    const total = state.viewerFiles.length;
    $("viewerPos").textContent = `${state.viewerIndex + 1} / ${total}`;
    $("prevBtn").disabled = state.viewerIndex <= 0;
    $("nextBtn").disabled = state.viewerIndex >= total - 1;

    viewerBody.replaceChildren(stageFor(file));
  }

  function stageFor(file) {
    if (file.cat === "image") return imageStage(file);
    if (file.cat === "video") return videoStage(file);
    if (file.cat === "audio") return audioStage(file);
    if (file.cat === "text") return textStage(file);
    if (file.cat === "pdf") return pdfStage(file);
    return infoStage(file);
  }

  function imageStage(file) {
    const stage = el("div", "stage");
    const img = new Image();
    img.alt = file.name;
    img.src = fileUrl(file);
    const caption = el("span", "stage-caption");
    caption.hidden = true;
    img.addEventListener("load", () => {
      if (img.naturalWidth && img.naturalHeight) {
        caption.textContent = `${img.naturalWidth} \u00d7 ${img.naturalHeight}`;
        caption.hidden = false;
      }
    });
    img.addEventListener("error", () => {
      caption.textContent = "Image could not be loaded";
      caption.hidden = false;
    });
    stage.append(img, caption);
    return stage;
  }

  function videoStage(file) {
    const stage = el("div", "stage");
    const video = document.createElement("video");
    video.controls = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.src = fileUrl(file);
    stage.append(video);
    return stage;
  }

  function audioStage(file) {
    const stage = el("div", "stage stage-audio");
    const art = el("div", "audio-icon");
    art.innerHTML = ICONS.audio;
    const name = el("div", "audio-name", file.name);
    const audio = document.createElement("audio");
    audio.controls = true;
    audio.preload = "metadata";
    audio.src = fileUrl(file);
    stage.append(art, name, audio);
    return stage;
  }

  function pdfStage(file) {
    const stage = el("div", "stage stage-pdf");
    const frame = document.createElement("iframe");
    frame.src = fileUrl(file);
    frame.title = file.name;
    stage.append(frame);
    return stage;
  }

  function textStage(file) {
    const wrap = el("div", "stage text-wrap");
    const bar = el("div", "text-bar");
    bar.append(el("span", null, "Text preview"), el("span", "text-status", "Loading\u2026"));
    const body = el("div", "text-body");
    const pre = document.createElement("pre");
    body.append(pre);
    wrap.append(bar, body);

    const controller = new AbortController();
    state.textAbort = controller;
    loadText(file, pre, bar.querySelector(".text-status"), body, controller);
    return wrap;
  }

  async function loadText(file, pre, status, body, controller) {
    try {
      const res = await fetch(fileUrl(file), { cache: "no-store", signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      let text = await res.text();
      if (!pre.isConnected) return;
      const max = 500000;
      let truncated = false;
      if (text.length > max) {
        text = text.slice(0, max);
        truncated = true;
      }
      pre.textContent = text;
      const lines = text ? text.split(/\r\n|\r|\n/).length : 0;
      status.textContent = `${fmtCount(lines, "line")}${truncated ? " \u00b7 preview truncated" : ""}`;
    } catch (err) {
      if (err.name === "AbortError" || !pre.isConnected) return;
      status.textContent = "Unavailable";
      pre.remove();

      const box = el("div", "text-error");
      box.append(el("p", "text-error-title", "Preview unavailable."));
      box.append(el("p", null, "The browser could not read this file."));
      if (location.protocol === "file:") {
        const note = el("p", null, "Text previews need the folder served over HTTP.");
        note.append(el("code", null, "Doesn't work if you just open the html in browser."));
        box.append(note);
      }
      body.append(box);
    }
  }

  function infoStage(file) {
    const stage = el("div", "stage stage-info");
    const icon = el("div", "info-icon");
    icon.innerHTML = ICONS[file.cat] || ICONS.file;
    const title = el("p", "info-title", file.ext ? `No preview for .${file.ext}` : "No preview for this file");
    const text = el("p", "info-text", "I think you should download it");
    stage.append(icon, title, text);
    return stage;
  }

  function stepViewer(delta) {
    if (!viewer.open || !state.viewerFiles.length) return;
    const next = state.viewerIndex + delta;
    if (next < 0 || next >= state.viewerFiles.length) return;
    state.viewerIndex = next;
    fillViewer();
  }

  function cleanupViewer() {
    viewerBody.querySelectorAll("video, audio").forEach((media) => media.pause());
    if (state.textAbort) {
      state.textAbort.abort();
      state.textAbort = null;
    }
    viewerBody.replaceChildren();
    state.viewerFiles = [];
    state.viewerIndex = -1;
  }

  /* ---------- boot ---------- */

  async function boot() {
    const raw = await loadManifest();
    const data = normalize(raw);
    state.manifest = raw;
    state.root = data.root;
    state.folders = data.folders;
    state.files = data.files;
    countTree(state.root);

    if (!state.folders.has("")) state.folders.set("", state.root);

    $("moreBtn").addEventListener("click", () => {
      state.limit += 150;
      render();
    });

    searchInput.addEventListener("input", () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => {
        state.query = searchInput.value.trim();
        state.limit = 150;
        render();
      }, 100);
    });

    searchInput.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && searchInput.value) {
        event.stopPropagation();
        searchInput.value = "";
        state.query = "";
        render();
      }
    });

    $("viewerClose").addEventListener("click", () => viewer.close());
    $("prevBtn").addEventListener("click", () => stepViewer(-1));
    $("nextBtn").addEventListener("click", () => stepViewer(1));

    document.querySelector(".brand").addEventListener("click", (event) => {
      event.preventDefault();
      go("");
    });

    $("crumbs").addEventListener("click", (event) => {
      const link = event.target.closest("a[data-path]");
      if (!link) return;
      event.preventDefault();
      go(link.dataset.path);
    });

    viewer.addEventListener("click", (event) => {
      if (event.target === viewer) viewer.close();
    });

    viewer.addEventListener("close", cleanupViewer);

    viewer.addEventListener("keydown", (event) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        stepViewer(-1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        stepViewer(1);
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !viewer.open && !isTyping(event.target)) {
        event.preventDefault();
        searchInput.focus();
      }
    });

    window.addEventListener("hashchange", () => {
      if (state.query) {
        state.query = "";
        searchInput.value = "";
      }
      render();
    });

    render();
  }

  function showError(error) {
    console.error(error);
    document.title = `GFileBrowser ${VERSION}`;
    const crumbs = $("crumbs");
    crumbs.replaceChildren(el("span", "slash", "/"));
    $("summary").textContent = "";
    $("foldersSection").hidden = true;
    $("fileList").replaceChildren();
    $("moreWrap").hidden = true;
    $("footMeta").textContent = "No index";

    const empty = $("empty");
    empty.hidden = false;
    empty.replaceChildren();
    empty.append(el("p", "empty-title", ":("));
    empty.append(el("p", null, "File_table doesn't exist or is unaccesible. No files this time!"));
    const retry = el("button", "btn", "Reload");
    retry.type = "button";
    retry.addEventListener("click", () => location.reload());
    empty.append(retry);
  }

  boot().catch(showError);
})();
