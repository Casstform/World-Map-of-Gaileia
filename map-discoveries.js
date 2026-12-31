/* Individual discoveries are shared by the party. Master switches stay independent. */
"use strict";
(() => {
  const endpoint = MAP_VISIBILITY_API + "/map-discoveries";
  const settlements = settlementsLayer.getLayers().map(marker => ({
    id: marker._positionId, name: marker._placeName,
    type: "Settlement", layer: settlementsLayer, marker, point: () => marker.getLatLng()
  }));
  const items = settlements.concat(MAP_LABELS.filter(l => l.status !== "hidden").map(label => ({
    id: "natural:" + label.id, name: label.name, type: label.type, layer: mapLabelsLayer,
    label, point: () => px(label.x, label.y)
  }))).sort((a, b) => a.name.localeCompare(b.name));
  const opener = document.createElement("button");
  opener.type = "button";
  opener.className = "discovery-open";
  opener.textContent = "Manage Discoveries";
  opener.hidden = true;
  accessBar.querySelector(".map-access-modes").after(opener);
  const panel = document.createElement("dialog");
  panel.className = "discovery-panel";
  panel.setAttribute("aria-labelledby", "discovery-title");
  panel.innerHTML = `
    <header><h2 id="discovery-title">Manage Discoveries</h2><button class="dismiss" aria-label="Close discoveries">×</button></header>
    <input type="search" placeholder="Search by name…" aria-label="Search discoveries">
    <div class="discovery-filters">
      <select aria-label="Category"><option value="">All categories</option><option value="settlement">Settlements</option><option value="natural">Natural Features</option></select>
      <select aria-label="Discovery status"><option value="">All statuses</option><option value="known">Discovered</option><option value="hidden">Undiscovered</option></select>
      <select aria-label="Feature type"><option value="">All types</option></select>
      <label><input type="checkbox"> In map view</label>
    </div>
    <p class="discovery-count"></p>
    <div class="discovery-list"></div>
    <footer><button class="reveal">Reveal filtered</button><button class="hide">Hide filtered</button></footer>
    <p role="status"></p>`;
  document.body.append(panel);
  const find = selector => panel.querySelector(selector);
  const search = find('[type="search"]'), extent = find('[type="checkbox"]');
  const [category, status, type] = panel.querySelectorAll("select");
  for (const t of new Set(items.filter(i => i.label).map(i => i.type))) {
    type.add(new Option(t[0].toUpperCase() + t.slice(1), t));
  }
  const list = find(".discovery-list"), message = find('[role="status"]');
  const matches = () => items.filter(item =>
    (!category.value || item.id.startsWith(category.value + ":")) &&
    (!type.value || type.value === item.type) &&
    (!status.value || discoveries.known.has(item.id) === (status.value === "known")) &&
    (!extent.checked || map.getBounds().contains(item.point())) &&
    normalize(item.name).includes(normalize(search.value)));
  function locate(item) {
    if (PLAYER_MODE) return;
    closePanel();
    if (!map.hasLayer(item.layer)) map.addLayer(item.layer);
    const zoom = Math.min(item.label?.maxZoom ?? maxZoom, Math.max(5, item.label?.minZoom ?? 0));
    map.setView(item.point(), zoom, { animate: false });
    item.marker?.openPopup();
  }
  let limit = 100;
  function render() {
    opener.hidden = PLAYER_MODE;
    if (PLAYER_MODE && panel.open) panel.close();
    if (!panel.open) return;
    const rows = matches(), busy = discoveries.saving || !discoveries.ready;
    const count = rows.filter(i => discoveries.known.has(i.id)).length;
    find(".discovery-count").textContent = discoveries.ready ?
      count + " of " + rows.length + " matching locations discovered" : "Discovery settings unavailable";
    find(".reveal").disabled = busy || rows.length === count;
    find(".hide").disabled = busy || !count;
    const scroll = list.scrollTop, focused = document.activeElement?.dataset.discovery;
    list.replaceChildren();
    for (const item of rows.slice(0, limit)) {
      const row = document.createElement("div");
      const info = document.createElement("div");
      info.textContent = item.name;
      const detail = document.createElement("small");
      const rule = mapAccess.layers.get(item.layer);
      const blocked = !mapAccess.ready ? "Visibility unavailable" :
        rule.group && !playerSetting(rule.group) ? "Civilization hidden" :
        !playerSetting(rule.key) ? rule.name + " hidden" : "";
      const known = discoveries.known.has(item.id);
      detail.textContent = [item.type, discoveries.ready ? (known ? "Discovered" : "Undiscovered") : "Unknown", blocked].filter(Boolean).join(" · ");
      info.append(detail);
      const target = document.createElement("button");
      target.textContent = "Locate";
      target.setAttribute("aria-label", "Locate " + item.name);
      target.onclick = () => locate(item);
      const eye = document.createElement("button");
      eye.className = "map-visibility-eye";
      eye.dataset.discovery = item.id;
      eye.innerHTML = eyeMarkup(known);
      eye.disabled = busy;
      eye.title = (known ? "Hide " : "Reveal ") + item.name;
      eye.setAttribute("aria-label", eye.title);
      eye.setAttribute("aria-pressed", String(known));
      eye.onclick = () => save([item.id], !known);
      row.append(info, target, eye);
      list.append(row);
      if (focused === item.id && !busy) eye.focus({ preventScroll: true });
    }
    if (rows.length > limit) {
      const more = document.createElement("button");
      more.textContent = "Show more";
      more.onclick = () => { limit += 100; render(); };
      list.append(more);
    }
    if (!rows.length) list.textContent = "No matching locations.";
    list.scrollTop = scroll;
  }
  function sync() {
    for (const { id, marker } of settlements) {
      if (discovered(id)) {
        if (!settlementsLayer.hasLayer(marker)) settlementsLayer.addLayer(marker);
      } else if (settlementsLayer.hasLayer(marker)) {
        marker.closePopup();
        settlementsLayer.removeLayer(marker);
      }
    }
    renderMapLabels();
    render();
  }
  mapAccess.syncDiscoveries = sync;
  opener.onclick = () => {
    if (PLAYER_MODE) return;
    limit = 100;
    if (panel.open) { panel.close(); return; }
    panel.show();
    render();
    search.focus();
  };
  find(".dismiss").onclick = () => panel.close();
  panel.onclose = () => { list.replaceChildren(); search.value = ""; category.value = status.value = type.value = ""; extent.checked = false; };
  panel.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      panel.close();
      opener.focus();
    }
    // Keep text entry local while allowing map shortcuts from buttons.
    if (event.key === "Escape" || event.target.matches("input, select")) event.stopPropagation();
  });
  function refreshExtent() {
    if (panel.open && extent.checked) render();
  }
  map.on("moveend", refreshExtent);
  for (const item of settlements) item.marker.on("move", refreshExtent);
  panel.oninput = () => {
    limit = 100;
    list.scrollTop = 0;
    if (category.value === "settlement") type.value = "";
    type.disabled = category.value === "settlement";
    render();
  };
  panel.addEventListener("close", () => { type.disabled = false; });
  function bulk(visible) {
    const ids = matches().filter(i => discoveries.known.has(i.id) !== visible).map(i => i.id);
    if (ids.length && confirm((visible ? "Reveal " : "Hide ") + ids.length + " matching location(s) for all players?")) save(ids, visible);
  }
  find(".reveal").onclick = () => bulk(true);
  find(".hide").onclick = () => bulk(false);
  let generation = 0;
  function accept(data) {
    if (!Array.isArray(data?.ids) || !data.ids.every(id => typeof id === "string") ||
        !(data.revision === null || typeof data.revision === "string")) throw Error("Invalid discoveries");
    discoveries.known = new Set(data.ids);
    discoveries.revision = data.revision;
    discoveries.ready = true;
  }
  async function reload() {
    if (discoveries.saving) return;
    const request = ++generation;
    try {
      const response = await fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(12000) });
      if (!response.ok) throw Error();
      const data = await response.json();
      if (request !== generation) return;
      if (discoveries.ready && discoveries.revision === data.revision) return;
      accept(data);
      message.textContent = "";
    } catch {
      if (request !== generation) return;
      discoveries.ready = false;
      discoveries.known.clear();
      message.textContent = "Cannot load discoveries. Retrying…";
    }
    applyMapPolicy();
  }
  async function save(ids, visible) {
    if (PLAYER_MODE || discoveries.saving || !discoveries.ready) return;
    ++generation;
    discoveries.saving = true;
    message.textContent = "Saving…";
    render();
    try {
      const response = await fetch(endpoint, { method: "PUT", signal: AbortSignal.timeout(12000),
        headers: { Authorization: "Bearer " + mapAccess.passcode, "Content-Type": "application/json" },
        body: JSON.stringify({ ids, visible, revision: discoveries.revision }) });
      if (!response.ok) throw Error(response.status === 409 ? "conflict" : "save");
      accept(await response.json());
      message.textContent = "Saved for all players.";
    } catch (error) {
      discoveries.ready = false;
      discoveries.saving = false;
      await reload();
      message.textContent = error.message === "conflict" ? "Another window changed discoveries. Check the list and retry." :
        "Save unconfirmed. Check the list before retrying.";
    } finally {
      discoveries.saving = false;
      applyMapPolicy();
    }
  }
  sync();
  void reload();
  setInterval(() => { if (!document.hidden) void reload(); }, 20000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void reload(); });
})();
