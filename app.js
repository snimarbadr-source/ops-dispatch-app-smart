// ops-dispatch-app (smart board) — no OCR dependency for reliability
(() => {
  const LS_KEY = "ops_dispatch_smart_v1";

  const STATUS_LIST = [
    "في الخدمة",
    "مشغول",
    "مشغول - اختبار",
    "مشغول - تدريب",
    "اجازة",
    "طلب غفوة",
    "خارج الخدمة",
  ];

  const el = (id) => document.getElementById(id);

  const state = {
    roster: [], // {id, name, code}
    units: {},  // id -> {id, name, code, hospital, status}
    receiver: "",
    deputy: "",
    notes: "تحديث",
    selectedIds: new Set(),
  };

  // ---------- Utils ----------
  const uid = () => Math.random().toString(16).slice(2) + Date.now().toString(16);

  const normalizeCode = (raw) =>
    (raw || "")
      .toString()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");

  const cleanName = (raw) =>
    (raw || "")
      .toString()
      .replace(/[!@#$%^&*()_+=\[\]{};:"\\|<>\/?~`،؛…]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  function parseRoster(text) {
    const lines = (text || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const out = [];
    for (const line0 of lines) {
      const line = line0.replace(/\t/g, " ");
      let name = "";
      let code = "";

      if (line.includes("|")) {
        const parts = line.split("|").map((p) => p.trim()).filter(Boolean);
        if (parts.length >= 2) {
          name = parts.slice(0, -1).join(" | ");
          code = parts[parts.length - 1];
        }
      } else {
        const parts = line.split(/\s+/).filter(Boolean);
        if (parts.length >= 2) {
          code = parts[parts.length - 1];
          name = parts.slice(0, -1).join(" ");
        }
      }

      name = cleanName(name);
      code = normalizeCode(code);

      if (!name || !code) continue;

      out.push({ id: uid(), name, code });
    }

    // remove duplicates by name+code
    const map = new Map();
    for (const p of out) {
      const k = `${p.name}|${p.code}`;
      if (!map.has(k)) map.set(k, p);
    }
    return Array.from(map.values());
  }

  function save() {
    const payload = {
      roster: state.roster,
      units: state.units,
      receiver: state.receiver,
      deputy: state.deputy,
      notes: state.notes,
    };
    localStorage.setItem(LS_KEY, JSON.stringify(payload));
  }

  function load() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      state.roster = Array.isArray(data.roster) ? data.roster : [];
      state.units = data.units && typeof data.units === "object" ? data.units : {};
      state.receiver = data.receiver || "";
      state.deputy = data.deputy || "";
      state.notes = data.notes || "تحديث";
    } catch (e) {
      console.warn("Failed to load state", e);
    }
  }

  // ---------- Rendering ----------
  function renderRosterDatalist() {
    const dl = el("rosterList");
    dl.innerHTML = "";
    for (const p of state.roster) {
      const opt = document.createElement("option");
      opt.value = `${p.name} | ${p.code}`;
      dl.appendChild(opt);
    }
  }

  function setCounts() {
    const counts = { los: 0, sandy: 0, bolito: 0, out: 0 };
    for (const id in state.units) {
      const u = state.units[id];
      counts[u.hospital] = (counts[u.hospital] || 0) + 1;
    }
    el("count-los").textContent = counts.los || 0;
    el("count-sandy").textContent = counts.sandy || 0;
    el("count-bolito").textContent = counts.bolito || 0;
    el("count-out").textContent = counts.out || 0;

    const field = (counts.los || 0) + (counts.sandy || 0) + (counts.bolito || 0);
    el("statField").textContent = field;
    el("statOut").textContent = counts.out || 0;
  }

  function statusBadgeClass(status) {
    if (status === "خارج الخدمة") return "danger";
    if (status && status.startsWith("مشغول")) return "busy";
    if (status === "في الخدمة") return "";
    return "busy";
  }

  function statusDotText(status) {
    if (status === "في الخدمة") return "متاح";
    if (status === "خارج الخدمة") return "خارج";
    return status || "—";
  }

  function renderBoard() {
    ["los", "sandy", "bolito", "out"].forEach((k) => (el(`col-${k}`).innerHTML = ""));

    const unitsArr = Object.values(state.units);
    unitsArr.sort((a, b) => a.name.localeCompare(b.name, "ar"));

    for (const u of unitsArr) {
      const card = document.createElement("div");
      card.className = "card";
      card.draggable = true;
      card.dataset.id = u.id;

      if (state.selectedIds.has(u.id)) card.classList.add("selected");

      const top = document.createElement("div");
      top.className = "cardTop";

      const name = document.createElement("div");
      name.className = "cardName";
      name.textContent = u.name;

      const code = document.createElement("div");
      code.className = "cardCode";
      code.textContent = u.code;

      top.appendChild(name);
      top.appendChild(code);

      const badge = document.createElement("div");
      badge.className = `badge ${statusBadgeClass(u.status)}`.trim();
      const dot = document.createElement("span");
      dot.className = "dotS";
      const txt = document.createElement("span");
      txt.textContent = statusDotText(u.status);
      badge.appendChild(dot);
      badge.appendChild(txt);

      card.appendChild(top);
      card.appendChild(badge);

      card.addEventListener("click", (ev) => {
        if (card.dataset.justDropped === "1") {
          card.dataset.justDropped = "0";
          return;
        }
        if (ev.ctrlKey || ev.metaKey) {
          toggleSelect(u.id);
        } else {
          if (state.selectedIds.size === 1 && state.selectedIds.has(u.id)) {
            state.selectedIds.clear();
          } else {
            state.selectedIds.clear();
            state.selectedIds.add(u.id);
          }
        }
        renderBoard();
      });

      card.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        state.selectedIds.clear();
        state.selectedIds.add(u.id);
        renderBoard();
        openStatusMenu(ev.clientX, ev.clientY);
      });

      card.addEventListener("dragstart", (ev) => {
        ev.dataTransfer.setData("text/plain", u.id);
        ev.dataTransfer.effectAllowed = "move";
      });

      el(`col-${u.hospital}`).appendChild(card);
    }

    setCounts();
    renderOutput();
  }

  function renderOutput() {
    const byHosp = { los: [], sandy: [], bolito: [], out: [] };
    for (const id in state.units) {
      const u = state.units[id];
      byHosp[u.hospital].push(u);
    }
    for (const k of Object.keys(byHosp)) {
      byHosp[k].sort((a, b) => a.name.localeCompare(b.name, "ar"));
    }

    const fieldCount = byHosp.los.length + byHosp.sandy.length + byHosp.bolito.length;
    const outCount = byHosp.out.length;

    const rx = (v) => {
      const s = (v || "").trim();
      if (!s) return "";
      const match = state.roster.find(p => p.name === s || `${p.name} | ${p.code}` === s);
      if (match) return `${match.name} | ${match.code}`;
      if (s.includes("|")) {
        const parts = s.split("|").map(x=>x.trim());
        if (parts.length>=2) return `${cleanName(parts[0])} | ${normalizeCode(parts[1])}`;
      }
      return cleanName(s);
    };

    const receiver = rx(state.receiver);
    const deputy = rx(state.deputy);

    const fmtLine = (u) => {
      const base = `${u.name} | ${u.code}`;
      if (u.status && u.status !== "في الخدمة" && u.hospital !== "out") {
        return `${base}  ( ${u.status} )`;
      }
      if (u.hospital === "out") {
        if (u.status && u.status !== "خارج الخدمة") return `${base}  ( ${u.status} )`;
        return `${base}`;
      }
      return base;
    };

    const section = (title, arr) => {
      if (!arr.length) return `${title}\n—`;
      return `${title}\n` + arr.map(fmtLine).join("\n");
    };

    const outSection = () => {
      const title = `خارج الخدمة : (${outCount})`;
      if (!byHosp.out.length) return `${title}`;
      return `${title}\n` + byHosp.out.map(fmtLine).join("\n");
    };

    const notes = (state.notes || "").trim() || "تحديث";

    const text =
`📌 استلام العمليات 📌

المستلم : ${receiver || "—"}
النائب : ${deputy || "—"}

عدد و اسماء الوحدات الاسعافيه في الميدان : {${fieldCount}}

${section("🏥 مستشفى لوس", byHosp.los)}

${section("🏥 مستشفى ساندي", byHosp.sandy)}

${section("🏥 مستشفى بوليتو", byHosp.bolito)}

${outSection()}

🎙️ تم استلام العمليات و جاهزون للتعامل مع البلاغات

الملاحظات : ${notes}
`.trim();

    el("output").textContent = text;
  }

  // ---------- Selection & Status ----------
  function toggleSelect(id) {
    if (state.selectedIds.has(id)) state.selectedIds.delete(id);
    else state.selectedIds.add(id);
  }

  function applyStatusToSelection(status) {
    if (!state.selectedIds.size) return;

    for (const id of state.selectedIds) {
      const u = state.units[id];
      if (!u) continue;
      u.status = status;

      if (status === "خارج الخدمة") {
        u.hospital = "out";
      } else {
        if (u.hospital === "out") u.hospital = "los";
      }
    }

    save();
    renderBoard();
  }

  // ---------- Drag & Drop for columns ----------
  function wireColumns() {
    const colBodies = document.querySelectorAll(".colBody");
    colBodies.forEach((col) => {
      col.addEventListener("dragover", (ev) => {
        ev.preventDefault();
        ev.dataTransfer.dropEffect = "move";
      });
      col.addEventListener("drop", (ev) => {
        ev.preventDefault();
        const id = ev.dataTransfer.getData("text/plain");
        if (!id) return;
        const hospital = col.id.replace("col-", "");
        moveUnit(id, hospital);
        const card = document.querySelector(`.card[data-id="${id}"]`);
        if (card) card.dataset.justDropped = "1";
      });
    });
  }

  function moveUnit(id, hospital) {
    const u = state.units[id];
    if (!u) return;
    u.hospital = hospital;

    if (hospital === "out") {
      u.status = "خارج الخدمة";
    } else if (u.status === "خارج الخدمة") {
      u.status = "في الخدمة";
    }

    save();
    renderBoard();
  }

  // ---------- Auto distribution ----------
  function autoDistribute() {
    const mode = el("autoMode").value;
    const active = Object.values(state.units).filter(u => u.hospital !== "out");
    active.sort((a,b)=>a.name.localeCompare(b.name, "ar"));

    if (mode === "fill") {
      const n = active.length;
      const per = Math.ceil(n / 3);
      const order = ["los", "sandy", "bolito"];
      for (let i=0;i<active.length;i++){
        active[i].hospital = order[Math.floor(i / per)] || "bolito";
        if (active[i].status === "خارج الخدمة") active[i].status = "في الخدمة";
      }
    } else {
      const order = ["los", "sandy", "bolito"];
      for (let i=0;i<active.length;i++){
        active[i].hospital = order[i % order.length];
        if (active[i].status === "خارج الخدمة") active[i].status = "في الخدمة";
      }
    }
    save();
    renderBoard();
  }

  // ---------- Shift reset ----------
  function newShift() {
    if (!state.roster.length) {
      openRosterModal();
      alert("أضف القائمة أولاً (اسم | كود)، ثم ابدأ وردية جديدة.");
      return;
    }

    state.units = {};
    state.selectedIds.clear();

    for (const p of state.roster) {
      state.units[p.id] = {
        id: p.id,
        name: p.name,
        code: p.code,
        hospital: "los",
        status: "في الخدمة",
      };
    }

    save();
    renderBoard();
  }

  // ---------- Copy ----------
  async function copyOutput() {
    const text = el("output").textContent || "";
    try {
      await navigator.clipboard.writeText(text);
      toast("تم النسخ ✅");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      toast("تم النسخ ✅");
    }
  }

  // ---------- Toast ----------
  let toastTimer = null;
  function toast(msg) {
    let t = document.getElementById("toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "toast";
      t.style.position = "fixed";
      t.style.bottom = "18px";
      t.style.left = "18px";
      t.style.zIndex = "60";
      t.style.padding = "12px 14px";
      t.style.borderRadius = "14px";
      t.style.border = "1px solid rgba(255,255,255,.12)";
      t.style.background = "rgba(11,23,51,.95)";
      t.style.color = "#e8f0ff";
      t.style.boxShadow = "0 18px 50px rgba(0,0,0,.35)";
      t.style.fontWeight = "800";
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.display = "block";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.style.display = "none"), 1600);
  }

  // ---------- Status context menu ----------
  const menu = el("statusMenu");
  function openStatusMenu(x, y) {
    menu.hidden = false;
    menu.style.left = Math.max(10, x - 10) + "px";
    menu.style.top = Math.max(10, y - 10) + "px";
  }
  function closeStatusMenu() {
    menu.hidden = true;
  }

  menu.addEventListener("click", (ev) => {
    const item = ev.target.closest(".menuItem");
    if (!item) return;
    const status = item.dataset.status;
    applyStatusToSelection(status);
    closeStatusMenu();
  });

  document.addEventListener("click", (ev) => {
    if (!menu.hidden && !ev.target.closest("#statusMenu")) closeStatusMenu();
  });

  // ---------- Modal ----------
  const modal = el("rosterModal");
  function openRosterModal() {
    modal.classList.add("show");
    modal.setAttribute("aria-hidden", "false");
    el("rosterText").value = (state.roster || []).map(p => `${p.name} | ${p.code}`).join("\n");
  }
  function closeRosterModal() {
    modal.classList.remove("show");
    modal.setAttribute("aria-hidden", "true");
  }

  // ---------- Events ----------
  function wireUI() {
    el("btnOpenRoster").addEventListener("click", openRosterModal);
    el("btnCloseRoster").addEventListener("click", closeRosterModal);

    el("btnImportRoster").addEventListener("click", () => {
      const txt = el("rosterText").value;
      const parsed = parseRoster(txt);
      if (!parsed.length) {
        alert("ما تم العثور على أسطر (اسم + كود). تأكد من التنسيق.");
        return;
      }
      state.roster = parsed;
      renderRosterDatalist();
      save();
      closeRosterModal();
      toast("تم حفظ القائمة ✅");
    });

    el("btnClearRoster").addEventListener("click", () => {
      if (!confirm("مسح القائمة بالكامل؟")) return;
      state.roster = [];
      state.units = {};
      state.selectedIds.clear();
      renderRosterDatalist();
      save();
      closeRosterModal();
      renderBoard();
      toast("تم المسح");
    });

    el("btnNewShift").addEventListener("click", () => {
      if (!confirm("بدء وردية جديدة؟ (سيتم إعادة توزيع الجميع افتراضيًا على لوس)")) return;
      newShift();
      toast("تم بدء وردية جديدة ✅");
    });

    el("btnAuto").addEventListener("click", () => {
      autoDistribute();
      toast("تم التوزيع ✅");
    });

    el("btnCopy").addEventListener("click", copyOutput);

    el("receiver").addEventListener("input", (ev) => {
      state.receiver = ev.target.value;
      save();
      renderOutput();
    });
    el("deputy").addEventListener("input", (ev) => {
      state.deputy = ev.target.value;
      save();
      renderOutput();
    });
    el("notes").addEventListener("input", (ev) => {
      state.notes = ev.target.value;
      save();
      renderOutput();
    });

    document.querySelectorAll(".chip").forEach((b) => {
      b.addEventListener("click", () => {
        applyStatusToSelection(b.dataset.status);
      });
    });

    document.addEventListener("keydown", (ev) => {
      if (modal.classList.contains("show")) return;

      if (ev.key === "Delete" || ev.key === "Backspace") {
        if (state.selectedIds.size) {
          if (!confirm("حذف العناصر المحددة من اللوحة؟ (لن يحذف من القائمة)")) return;
          for (const id of state.selectedIds) delete state.units[id];
          state.selectedIds.clear();
          save();
          renderBoard();
          toast("تم الحذف");
        }
      }

      if (ev.key.toLowerCase() === "s") {
        if (state.selectedIds.size) {
          const id = Array.from(state.selectedIds)[0];
          const u = state.units[id];
          if (!u) return;
          const idx = STATUS_LIST.indexOf(u.status);
          const next = STATUS_LIST[(idx + 1) % STATUS_LIST.length];
          applyStatusToSelection(next);
          toast(`الحالة: ${next}`);
        }
      }
    });
  }

  // ---------- Init ----------
  function init() {
    load();
    el("receiver").value = state.receiver || "";
    el("deputy").value = state.deputy || "";
    el("notes").value = state.notes || "تحديث";

    renderRosterDatalist();
    wireUI();
    wireColumns();

    if (!Object.keys(state.units).length && state.roster.length) {
      for (const p of state.roster) {
        state.units[p.id] = {
          id: p.id,
          name: p.name,
          code: p.code,
          hospital: "los",
          status: "في الخدمة",
        };
      }
      save();
    }

    renderBoard();
  }

  init();
})();