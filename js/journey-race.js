/**
 * Journey cost comparison.
 * Lazy-loads Three.js from a CDN when #journey-comparison scrolls into view.
 * Falls back to a static SVG if WebGL is missing or the user prefers reduced motion.
 */
(function () {
  "use strict";

  if (typeof CanvasRenderingContext2D !== "undefined" && !CanvasRenderingContext2D.prototype.roundRect) {
    CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
      if (w < 0) { x += w; w = -w; }
      if (h < 0) { y += h; h = -h; }
      r = Math.min(r || 0, w / 2, h / 2);
      this.moveTo(x + r, y);
      this.arcTo(x + w, y, x + w, y + h, r);
      this.arcTo(x + w, y + h, x, y + h, r);
      this.arcTo(x, y + h, x, y, r);
      this.arcTo(x, y, x + w, y, r);
      this.closePath();
      return this;
    };
  }

  var THREE_URL = "https://cdn.jsdelivr.net/npm/three@0.171.0/build/three.module.js";

  var JOURNEY_RATES = {
    offPeakP: 7,
    capP: 26.32,
    fastP: 54,
    rapidP: 82,
    lossPct: 10,
    petrolPPerLitre: 161.96,
    dieselPPerLitre: 193.29,
    petrolMpg: 45,
    dieselMpg: 55,
    tankLitres: 55,
    fuelWeekLabel: "week commencing 23 November 2026",
    fuelSource: "DESNZ weekly road fuel prices",
  };

  var LANE = {
    offpeak: {
      id: "offpeak",
      name: "Home off-peak",
      short: "Off-peak EV",
      kind: "ev",
      color: 0x1f8a70,
      accent: "#3dce9a",
      defaultOn: true,
    },
    cap: {
      id: "cap",
      name: "Home price cap",
      short: "Cap EV",
      kind: "ev",
      color: 0x1a5566,
      accent: "#7ec8db",
      defaultOn: false,
    },
    rapid: {
      id: "rapid",
      name: "Public rapid",
      short: "Rapid EV",
      kind: "ev",
      color: 0xc9780a,
      accent: "#f0b35a",
      defaultOn: true,
    },
    petrol: {
      id: "petrol",
      name: "Petrol",
      short: "Petrol",
      kind: "petrol",
      color: 0x8b2e2e,
      accent: "#e08a8a",
      defaultOn: true,
    },
    diesel: {
      id: "diesel",
      name: "Diesel",
      short: "Diesel",
      kind: "diesel",
      color: 0x3d4a55,
      accent: "#b7c4ca",
      defaultOn: true,
    },
  };

  var TABLE_ROWS = ["offpeak", "cap", "fast", "rapid", "petrol", "diesel"];

  function evCalc() {
    return typeof window !== "undefined" ? window.EVCalc : null;
  }

  function presets() {
    var ev = evCalc();
    return ev && ev.PRESETS ? ev.PRESETS : [{ id: "custom", name: "Custom", usableKwh: 60, typicalMiKwh: 3.5 }];
  }

  function litresPerGallon() {
    var ev = evCalc();
    return ev && ev.LITRES_PER_UK_GALLON ? ev.LITRES_PER_UK_GALLON : 4.546;
  }

  function clamp(n, min, max) {
    if (typeof n !== "number" || !isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function formatGBP(n) {
    var ev = evCalc();
    if (ev && ev.formatGBP) return ev.formatGBP(n);
    var v = round2(n);
    var abs = Math.abs(v).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (v < 0 ? "−£" : "£") + abs;
  }

  function formatPence(n) {
    var ev = evCalc();
    if (ev && ev.formatPence) return ev.formatPence(n);
    return (
      round2(n).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "p"
    );
  }

  function evPencePerMile(miPerKwh, lossPct, rateP) {
    var ev = evCalc();
    if (ev && ev.pencePerMile) return ev.pencePerMile(miPerKwh, lossPct, rateP);
    if (miPerKwh <= 0) return Infinity;
    return ((1 / miPerKwh) / (1 - lossPct / 100)) * rateP;
  }

  function fuelPencePerMile(pPerLitre, mpg) {
    var ev = evCalc();
    if (ev && ev.petrolPencePerMile) return ev.petrolPencePerMile(pPerLitre, mpg);
    if (mpg <= 0) return Infinity;
    return (pPerLitre * litresPerGallon()) / mpg;
  }

  function findPreset(id) {
    var list = presets();
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return list[0];
  }

  function readState(section) {
    var milesEl = section.querySelector("[data-journey='miles']");
    var milesNum = section.querySelector("[data-journey='miles-number']");
    var carEl = section.querySelector("[data-journey='car']");
    var capEl = section.querySelector("[data-journey='include-cap']");
    var petrolMpgEl = section.querySelector("[data-journey='petrol-mpg']");
    var dieselMpgEl = section.querySelector("[data-journey='diesel-mpg']");
    var miEl = section.querySelector("[data-journey='mi-kwh']");
    var packEl = section.querySelector("[data-journey='usable-kwh']");

    var miles = clamp(Number(milesEl && milesEl.value), 10, 500);
    if (milesNum && document.activeElement === milesNum) {
      miles = clamp(Number(milesNum.value), 10, 500);
    }
    var car = findPreset(carEl ? carEl.value : "custom");
    var miPerKwh = car.typicalMiKwh;
    if (miEl && miEl.value) {
      var customMi = Number(miEl.value);
      if (customMi > 0) miPerKwh = clamp(customMi, 0.5, 8);
    }
    var usableKwh = car.usableKwh;
    if (packEl && packEl.value) {
      var customPack = Number(packEl.value);
      if (customPack > 0) usableKwh = clamp(customPack, 0.1, 200);
    }
    var petrolMpg = petrolMpgEl ? clamp(Number(petrolMpgEl.value) || JOURNEY_RATES.petrolMpg, 10, 120) : JOURNEY_RATES.petrolMpg;
    var dieselMpg = dieselMpgEl ? clamp(Number(dieselMpgEl.value) || JOURNEY_RATES.dieselMpg, 10, 120) : JOURNEY_RATES.dieselMpg;
    var includeCap = capEl ? capEl.checked : false;

    var evPpmOff = evPencePerMile(miPerKwh, JOURNEY_RATES.lossPct, JOURNEY_RATES.offPeakP);
    var evPpmCap = evPencePerMile(miPerKwh, JOURNEY_RATES.lossPct, JOURNEY_RATES.capP);
    var evPpmFast = evPencePerMile(miPerKwh, JOURNEY_RATES.lossPct, JOURNEY_RATES.fastP);
    var evPpmRapid = evPencePerMile(miPerKwh, JOURNEY_RATES.lossPct, JOURNEY_RATES.rapidP);
    var petrolPpm = fuelPencePerMile(JOURNEY_RATES.petrolPPerLitre, petrolMpg);
    var dieselPpm = fuelPencePerMile(JOURNEY_RATES.dieselPPerLitre, dieselMpg);

    var batteryKwh = miles / miPerKwh;
    var gridKwh = batteryKwh / (1 - JOURNEY_RATES.lossPct / 100);
    var petrolLitres = (miles / petrolMpg) * litresPerGallon();
    var dieselLitres = (miles / dieselMpg) * litresPerGallon();

    var results = {
      offpeak: { ppm: evPpmOff, cost: (evPpmOff * miles) / 100, used: batteryKwh, capacity: usableKwh, unit: "kWh" },
      cap: { ppm: evPpmCap, cost: (evPpmCap * miles) / 100, used: batteryKwh, capacity: usableKwh, unit: "kWh" },
      fast: { ppm: evPpmFast, cost: (evPpmFast * miles) / 100, used: batteryKwh, capacity: usableKwh, unit: "kWh" },
      rapid: { ppm: evPpmRapid, cost: (evPpmRapid * miles) / 100, used: batteryKwh, capacity: usableKwh, unit: "kWh" },
      petrol: { ppm: petrolPpm, cost: (petrolPpm * miles) / 100, used: petrolLitres, capacity: JOURNEY_RATES.tankLitres, unit: "L" },
      diesel: { ppm: dieselPpm, cost: (dieselPpm * miles) / 100, used: dieselLitres, capacity: JOURNEY_RATES.tankLitres, unit: "L" },
    };

    var raceIds = ["offpeak", "rapid", "petrol", "diesel"];
    if (includeCap) raceIds = ["offpeak", "cap", "rapid", "petrol", "diesel"];

    return {
      miles: miles,
      car: car,
      miPerKwh: miPerKwh,
      usableKwh: usableKwh,
      petrolMpg: petrolMpg,
      dieselMpg: dieselMpg,
      includeCap: includeCap,
      gridKwh: gridKwh,
      results: results,
      raceIds: raceIds,
    };
  }

  function remainingPct(row, frac) {
    var used = row.used * frac;
    var left = Math.max(0, 1 - used / row.capacity);
    return left * 100;
  }

  function usedAmount(row, frac) {
    return row.used * frac;
  }

  function levelColor(pct) {
    if (pct > 55) return "#3dce9a";
    if (pct > 25) return "#f0b35a";
    return "#e05a4f";
  }

  function levelTone(pct) {
    if (pct > 55) return "green";
    if (pct > 25) return "amber";
    return "red";
  }

  function chargesOrTanks(row, frac) {
    var used = usedAmount(row, frac == null ? 1 : frac);
    var n = used / row.capacity;
    if (row.unit === "kWh") {
      return n <= 1
        ? round2(used) + " kWh used of a " + round2(row.capacity) + " kWh pack"
        : n.toLocaleString("en-GB", { maximumFractionDigits: 2 }) + " full charges used";
    }
    return n <= 1
      ? round2(used) + " L used of a " + row.capacity + " L tank"
      : n.toLocaleString("en-GB", { maximumFractionDigits: 2 }) + " tanks used";
  }

  function boltGlyph() {
    return (
      '<svg class="hud-glyph-svg" viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
      '<path fill="currentColor" d="M9.2 1.2 3.1 8.6h4.4L6.3 14.8l6.6-8.2H8.6l.6-5.4z"/>' +
      "</svg>"
    );
  }

  function pumpGlyph() {
    return (
      '<svg class="hud-glyph-svg" viewBox="0 0 16 16" aria-hidden="true" focusable="false">' +
      '<path fill="currentColor" d="M3.2 2.2h6.2v1.6H8.2V4.2h2.2v8.4c0 .8-.7 1.4-1.5 1.4H4.7c-.8 0-1.5-.6-1.5-1.4V2.2zm1.6 1.5v9.9h3.4V3.7H4.8zm7.1 2.2c.7 0 1.3.6 1.3 1.3v3.1c0 .9.7 1.6 1.6 1.6v1.3c-1.6 0-2.9-1.3-2.9-2.9V7.2c0-.1-.1-.2-.2-.2h-.8V5.9h1z"/>' +
      "</svg>"
    );
  }

  function batterySvg() {
    var cells = "";
    var i;
    for (i = 0; i < 5; i++) {
      cells +=
        '<rect class="hud-battery-cell" data-cell="' +
        i +
        '" x="' +
        (7 + i * 13.6) +
        '" y="9.5" width="11.4" height="17" rx="1.8"/>';
    }
    return (
      '<svg class="hud-battery" viewBox="0 0 88 36" aria-hidden="true" focusable="false">' +
      '<rect class="hud-battery-body" x="1.5" y="5" width="76" height="26" rx="5" fill="none" stroke="currentColor" stroke-width="2"/>' +
      '<rect class="hud-battery-nub" x="77.5" y="12" width="8" height="12" rx="2" fill="currentColor"/>' +
      cells +
      "</svg>"
    );
  }

  function dialSvg() {
    return (
      '<svg class="hud-dial" viewBox="0 0 120 78" aria-hidden="true" focusable="false">' +
      '<path class="hud-dial-track" d="M18 62 A 42 42 0 0 1 102 62" fill="none" stroke="#0c1c22" stroke-width="9" stroke-linecap="round"/>' +
      '<path class="hud-dial-arc" d="M18 62 A 42 42 0 0 1 102 62" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" pathLength="100" stroke-dasharray="100 100" stroke-dashoffset="0"/>' +
      '<text class="hud-dial-mark hud-dial-e" x="12" y="76">E</text>' +
      '<text class="hud-dial-mark hud-dial-f" x="100" y="76">F</text>' +
      '<g class="hud-needle" transform="rotate(80 60 62)">' +
      '<line x1="60" y1="62" x2="60" y2="24" stroke="#f6f3ee" stroke-width="2.4" stroke-linecap="round"/>' +
      '<circle cx="60" cy="62" r="3.6" fill="#f6f3ee"/>' +
      "</g>" +
      "</svg>"
    );
  }

  function needleAngle(leftPct) {
    return ((leftPct - 50) / 50) * 80;
  }

  function winnerId(state) {
    var best = state.raceIds[0];
    var bestCost = state.results[best].cost;
    for (var i = 1; i < state.raceIds.length; i++) {
      var id = state.raceIds[i];
      if (state.results[id].cost < bestCost) {
        best = id;
        bestCost = state.results[id].cost;
      }
    }
    return best;
  }

  function finishSummary(state) {
    var w = winnerId(state);
    var wr = state.results[w];
    var rapid = state.results.rapid;
    var petrol = state.results.petrol;
    var off = state.results.offpeak;
    return (
      "On this " +
      state.miles.toLocaleString("en-GB") +
      "-mile trip, " +
      LANE[w].name.toLowerCase() +
      " is the cheapest at " +
      formatGBP(wr.cost) +
      " (" +
      formatPence(wr.ppm) +
      "/mile). Home off-peak comes to " +
      formatGBP(off.cost) +
      ". Public rapid is " +
      formatGBP(rapid.cost) +
      " and petrol is " +
      formatGBP(petrol.cost) +
      "."
    );
  }

  function qs(section, sel) {
    return section.querySelector(sel);
  }

  function fillCarSelect(select) {
    if (!select || select.options.length) return;
    var list = presets();
    for (var i = 0; i < list.length; i++) {
      var opt = document.createElement("option");
      opt.value = list[i].id;
      opt.textContent = list[i].name + (list[i].id === "custom" ? "" : " (" + list[i].typicalMiKwh + " mi/kWh)");
      select.appendChild(opt);
    }
  }

  function applyUrl(section) {
    var params = new URLSearchParams(location.search);
    var isJourneyPage = /journey-cost-comparison/.test(location.pathname);
    var miles = params.get(isJourneyPage ? "miles" : "trip") || (isJourneyPage ? params.get("trip") : null);
    var car = params.get("car");
    var milesEl = qs(section, "[data-journey='miles']");
    var milesNum = qs(section, "[data-journey='miles-number']");
    var carEl = qs(section, "[data-journey='car']");
    var capEl = qs(section, "[data-journey='include-cap']");
    if (miles && milesEl) {
      var n = Number(miles);
      if (isFinite(n) && n >= 10 && n <= 500) {
        milesEl.value = String(n);
        if (milesNum) milesNum.value = String(n);
      }
    }
    if (car && carEl && findPreset(car).id === car) carEl.value = car;
    if (params.get("cap") === "1" && capEl) capEl.checked = true;
  }

  function writeUrl(state) {
    if (typeof history === "undefined" || !history.replaceState) return;
    var url = new URL(location.href);
    var isJourneyPage = /journey-cost-comparison/.test(location.pathname);
    if (isJourneyPage) {
      url.searchParams.set("miles", String(state.miles));
      url.searchParams.delete("trip");
    } else {
      url.searchParams.set("trip", String(state.miles));
    }
    url.searchParams.set("car", state.car.id);
    if (state.includeCap) url.searchParams.set("cap", "1");
    else url.searchParams.delete("cap");
    history.replaceState({}, "", url);
  }

  function renderTable(section, state) {
    var tbody = qs(section, "[data-journey='tbody']");
    if (!tbody) return;
    var labels = {
      offpeak: "Home off-peak EV (7p/kWh preset)",
      cap: "Home standard variable (Ofgem cap 26.32p/kWh)",
      fast: "Public slow / fast (Zapmap 54p/kWh)",
      rapid: "Public rapid / ultra-rapid (Zapmap 82p/kWh)",
      petrol: "Petrol, " + state.petrolMpg + " mpg at 161.96p/litre",
      diesel: "Diesel, " + state.dieselMpg + " mpg at 193.29p/litre",
    };
    var off = state.results.offpeak.cost;
    var html = "";
    for (var i = 0; i < TABLE_ROWS.length; i++) {
      var id = TABLE_ROWS[i];
      var row = state.results[id];
      var vs = row.cost - off;
      var vsLabel = vs === 0 ? "—" : (vs > 0 ? "+" : "−") + formatGBP(Math.abs(vs));
      html +=
        "<tr>" +
        "<th scope='row'>" +
        labels[id] +
        "</th>" +
        "<td>" +
        formatPence(row.ppm) +
        "</td>" +
        "<td>" +
        formatGBP(row.cost) +
        "</td>" +
        "<td>" +
        vsLabel +
        "</td>" +
        "</tr>";
    }
    tbody.innerHTML = html;
    var caption = qs(section, "[data-journey='caption']");
    if (caption) {
      var carBit = state.car.id === "custom" ? "an EV" : "a " + state.car.name;
      caption.textContent =
        "Cost of a " +
        state.miles.toLocaleString("en-GB") +
        "-mile trip in " +
        carBit +
        " at " +
        state.miPerKwh +
        " mi/kWh, including a 10% AC charging loss on the EV figures. Petrol and diesel use DESNZ UK average pump prices for the " +
        JOURNEY_RATES.fuelWeekLabel +
        ".";
    }
  }

  function cardAnnouncement(lane, row, frac, finished, isWinner) {
    var left = remainingPct(row, frac);
    var cost = formatGBP(row.cost * frac);
    var label = lane.name;
    if (finished && isWinner) label += ", cheapest";
    if (lane.kind === "ev") {
      return (
        label +
        ": " +
        cost +
        ", battery " +
        Math.round(left) +
        " percent remaining, " +
        chargesOrTanks(row, frac) +
        (finished ? ", " + formatPence(row.ppm) + " per mile" : "")
      );
    }
    return (
      label +
      ": " +
      cost +
      ", fuel gauge " +
      Math.round(left) +
      " percent remaining, " +
      chargesOrTanks(row, frac) +
      (finished ? ", " + formatPence(row.ppm) + " per mile" : "")
    );
  }

  function ensureHudLive(section, hud) {
    var live = qs(section, "[data-journey='hud-live']");
    if (live) return live;
    live = document.createElement("p");
    live.className = "visually-hidden";
    live.setAttribute("data-journey", "hud-live");
    live.setAttribute("aria-live", "polite");
    live.setAttribute("aria-atomic", "true");
    hud.insertAdjacentElement("afterend", live);
    return live;
  }

  function maybeAnnounceLevels(section, state, frac, finished) {
    var live = qs(section, "[data-journey='hud-live']");
    if (!live) return;
    var bucket = finished ? 4 : Math.floor(frac * 4);
    if (live.getAttribute("data-bucket") === String(bucket)) return;
    live.setAttribute("data-bucket", String(bucket));
    if (finished || bucket === 0) return;
    var w = winnerId(state);
    var parts = [];
    var miles = Math.round(state.miles * frac);
    parts.push("After " + miles.toLocaleString("en-GB") + " miles");
    for (var i = 0; i < state.raceIds.length; i++) {
      var id = state.raceIds[i];
      parts.push(cardAnnouncement(LANE[id], state.results[id], frac, false, id === w));
    }
    live.textContent = parts.join(". ") + ".";
  }

  function buildHudShell(state) {
    var w = winnerId(state);
    var html = "";
    for (var i = 0; i < state.raceIds.length; i++) {
      var id = state.raceIds[i];
      var lane = LANE[id];
      var isEv = lane.kind === "ev";
      html +=
        '<article class="hud-card hud-card--' +
        (isEv ? "ev" : "fuel") +
        '" data-hud-id="' +
        id +
        '" style="--hud-accent:' +
        lane.accent +
        '">' +
        '<p class="hud-name">' +
        '<span class="hud-glyph" aria-hidden="true">' +
        (isEv ? boltGlyph() : pumpGlyph()) +
        "</span>" +
        '<span class="hud-name-text">' +
        lane.name +
        '</span><span class="hud-flag"></span></p>' +
        '<p class="hud-cost">£0.00</p>' +
        '<div class="hud-meter" aria-hidden="true">' +
        (isEv ? batterySvg() : dialSvg()) +
        '<span class="hud-level">100%</span>' +
        "</div>" +
        '<p class="hud-sub"></p>' +
        "</article>";
    }
    return html;
  }

  function updateHudCards(hud, state, frac, finished) {
    var w = winnerId(state);
    for (var i = 0; i < state.raceIds.length; i++) {
      var id = state.raceIds[i];
      var lane = LANE[id];
      var row = state.results[id];
      var card = hud.querySelector('[data-hud-id="' + id + '"]');
      if (!card) continue;
      var left = remainingPct(row, frac);
      var tone = levelTone(left);
      var color = levelColor(left);
      card.classList.toggle("is-leader", finished && id === w);
      card.classList.remove("is-green", "is-amber", "is-red");
      card.classList.add("is-" + tone);
      card.style.setProperty("--level-color", color);
      card.setAttribute("aria-label", cardAnnouncement(lane, row, frac, finished, id === w));
      var flag = card.querySelector(".hud-flag");
      if (flag) flag.textContent = finished && id === w ? " · cheapest" : "";
      var costEl = card.querySelector(".hud-cost");
      if (costEl) costEl.textContent = formatGBP(row.cost * frac);
      var levelEl = card.querySelector(".hud-level");
      if (levelEl) levelEl.textContent = Math.round(left) + "%";
      var sub = card.querySelector(".hud-sub");
      if (sub) {
        sub.textContent = finished
          ? formatPence(row.ppm) + "/mile · " + chargesOrTanks(row, frac)
          : chargesOrTanks(row, frac);
      }
      if (lane.kind === "ev") {
        var cells = card.querySelectorAll(".hud-battery-cell");
        for (var c = 0; c < cells.length; c++) {
          var on = left > c * 20;
          cells[c].classList.toggle("is-on", on);
        }
      } else {
        var needle = card.querySelector(".hud-needle");
        if (needle) needle.setAttribute("transform", "rotate(" + needleAngle(left).toFixed(1) + " 60 62)");
        var arc = card.querySelector(".hud-dial-arc");
        if (arc) arc.setAttribute("stroke-dashoffset", String(100 - Math.max(0, Math.min(100, left))));
      }
    }
  }

  function renderHud(section, state, frac, finished) {
    var hud = qs(section, "[data-journey='hud']");
    if (!hud) return;
    hud.classList.toggle("is-five", state.raceIds.length === 5);
    var key = state.raceIds.join(",");
    if (hud.getAttribute("data-ids") !== key) {
      hud.setAttribute("data-ids", key);
      hud.innerHTML = buildHudShell(state);
    }
    ensureHudLive(section, hud);
    updateHudCards(hud, state, frac, finished);
    if (frac === 0) {
      var live = qs(section, "[data-journey='hud-live']");
      if (live) live.setAttribute("data-bucket", "0");
    }
    maybeAnnounceLevels(section, state, frac, finished);
  }

  function setStatus(section, text) {
    var el = qs(section, "[data-journey='status']");
    if (el) el.textContent = text || "";
  }

  function hasWebGL() {
    try {
      var c = document.createElement("canvas");
      return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
    } catch (e) {
      return false;
    }
  }

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function use3D() {
    return hasWebGL() && !prefersReducedMotion();
  }

  function easeInOut(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function durationFor(miles) {
    return 7.5 + (4.5 * (miles - 10)) / 490;
  }

  /* ---------------- Static fallback ---------------- */

  function showStatic(section, state) {
    var host = qs(section, "[data-journey='static']");
    var canvasHost = qs(section, "[data-journey='canvas-host']");
    if (host) {
      host.hidden = false;
      host.innerHTML = staticSvg(state);
    }
    if (canvasHost) canvasHost.setAttribute("data-mode", "static");
    renderHud(section, state, 1, true);
    setStatus(section, finishSummary(state));
  }

  function hideStatic(section) {
    var host = qs(section, "[data-journey='static']");
    if (host) {
      host.hidden = true;
      host.innerHTML = "";
    }
  }

  function staticSvg(state) {
    var n = state.raceIds.length;
    var w = 800;
    var h = 320;
    var roadTop = 70;
    var roadH = 200;
    var laneH = roadH / n;
    var cars = "";
    var labels = "";
    for (var i = 0; i < n; i++) {
      var id = state.raceIds[i];
      var lane = LANE[id];
      var row = state.results[id];
      var left = remainingPct(row, 1);
      var y = roadTop + laneH * i + laneH * 0.5;
      var x = 640;
      var fill = "#" + lane.color.toString(16).padStart(6, "0");
      var color = levelColor(left);
      var icon = "";
      if (lane.kind === "ev") {
        var cells = "";
        var c;
        for (c = 0; c < 5; c++) {
          cells +=
            '<rect x="' +
            (3 + c * 7.2) +
            '" y="5" width="6" height="10" rx="1" fill="' +
            (left > c * 20 ? color : "#1a242b") +
            '"/>';
        }
        icon =
          '<g transform="translate(548,' +
          (y - 11) +
          ')">' +
          '<rect x="0" y="1" width="40" height="18" rx="3" fill="none" stroke="#d7e3e8" stroke-width="1.4"/>' +
          '<rect x="40" y="5.5" width="4" height="9" rx="1" fill="#d7e3e8"/>' +
          cells +
          '<text x="52" y="14" fill="#f6f3ee" font-size="11" font-family="Segoe UI, sans-serif">' +
          Math.round(left) +
          "%</text></g>";
      } else {
        var ang = needleAngle(left);
        icon =
          '<g transform="translate(556,' +
          (y - 18) +
          ')">' +
          '<path d="M4 28 A 16 16 0 0 1 36 28" fill="none" stroke="#0c1c22" stroke-width="4" stroke-linecap="round"/>' +
          '<path d="M4 28 A 16 16 0 0 1 36 28" fill="none" stroke="' +
          color +
          '" stroke-width="4" stroke-linecap="round" pathLength="100" stroke-dasharray="100 100" stroke-dashoffset="' +
          (100 - left).toFixed(1) +
          '"/>' +
          '<text x="1" y="36" fill="#d7e3e8" font-size="8" font-family="Segoe UI, sans-serif">E</text>' +
          '<text x="32" y="36" fill="#d7e3e8" font-size="8" font-family="Segoe UI, sans-serif">F</text>' +
          '<g transform="rotate(' +
          ang.toFixed(1) +
          ' 20 28)"><line x1="20" y1="28" x2="20" y2="14" stroke="#f6f3ee" stroke-width="1.6" stroke-linecap="round"/><circle cx="20" cy="28" r="2" fill="#f6f3ee"/></g>' +
          "</g>";
      }
      cars +=
        '<g transform="translate(' +
        x +
        "," +
        y +
        ')">' +
        '<rect x="-28" y="-10" width="56" height="16" rx="4" fill="' +
        fill +
        '"/>' +
        '<rect x="-10" y="-18" width="28" height="10" rx="3" fill="#1a2a32"/>' +
        '<circle cx="-16" cy="8" r="5" fill="#222"/><circle cx="16" cy="8" r="5" fill="#222"/>' +
        "</g>" +
        icon;
      labels +=
        '<text x="24" y="' +
        (y + 4) +
        '" fill="#f6f3ee" font-size="13" font-family="Segoe UI, sans-serif">' +
        lane.name +
        " · " +
        formatGBP(row.cost) +
        " · " +
        formatPence(row.ppm) +
        "/mile</text>";
    }
    return (
      '<svg viewBox="0 0 ' +
      w +
      " " +
      h +
      '" role="img" aria-label="Four vehicles at the end of the same journey, with trip costs labelled.">' +
      '<rect width="' + w + '" height="' + h + '" fill="#15262c"/>' +
      '<rect y="40" width="' + w + '" height="24" fill="#2c5a36"/>' +
      '<rect y="' + roadTop + '" width="' + w + '" height="' + roadH + '" fill="#3a4046"/>' +
      '<rect y="' + (roadTop + roadH) + '" width="' + w + '" height="24" fill="#2c5a36"/>' +
      cars +
      labels +
      "</svg>"
    );
  }

  /* ---------------- Three.js scene ---------------- */

  function makeCar(THREE, color) {
    var g = new THREE.Group();
    var bodyMat = new THREE.MeshStandardMaterial({ color: color, roughness: 0.42, metalness: 0.25 });
    var darkMat = new THREE.MeshStandardMaterial({ color: 0x1a242b, roughness: 0.35, metalness: 0.4 });
    var glassMat = new THREE.MeshStandardMaterial({ color: 0x8fb4c2, roughness: 0.15, metalness: 0.6 });
    var rubber = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9, metalness: 0 });
    var lightMat = new THREE.MeshStandardMaterial({ color: 0xf4e0a8, roughness: 0.4, metalness: 0.1, emissive: 0xf4e0a8, emissiveIntensity: 0.35 });

    var body = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.38, 2.35), bodyMat);
    body.position.y = 0.42;
    body.castShadow = true;
    var shoulder = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.16, 1.5), bodyMat);
    shoulder.position.set(0, 0.62, -0.05);
    var cabin = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.34, 1.15), glassMat);
    cabin.position.set(0, 0.82, -0.15);
    var nose = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.16, 0.35), darkMat);
    nose.position.set(0, 0.36, 1.1);
    var lightL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.06), lightMat);
    var lightR = lightL.clone();
    lightL.position.set(-0.38, 0.4, 1.28);
    lightR.position.set(0.38, 0.4, 1.28);

    function wheel(x, z) {
      var mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.16, 12), rubber);
      mesh.rotation.z = Math.PI / 2;
      mesh.position.set(x, 0.22, z);
      mesh.castShadow = true;
      return mesh;
    }

    g.add(body, shoulder, cabin, nose, lightL, lightR, wheel(-0.58, 0.72), wheel(0.58, 0.72), wheel(-0.58, -0.72), wheel(0.58, -0.72));
    g.scale.set(1.18, 1.18, 1.18);
    return g;
  }

  function makeLevelSprite(THREE, kind) {
    var canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 160;
    var tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    var mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true, depthWrite: false });
    var sprite = new THREE.Sprite(mat);
    sprite.scale.set(1.05, 1.3, 1);
    sprite.position.set(0, 2.05, 0);
    sprite.center.set(0.5, 0);
    return { sprite: sprite, canvas: canvas, tex: tex, mat: mat, kind: kind };
  }

  function updateLevelSprite(info, leftPct) {
    if (!info) return;
    var ctx = info.canvas.getContext("2d");
    var w = info.canvas.width;
    var h = info.canvas.height;
    ctx.clearRect(0, 0, w, h);
    var color = levelColor(leftPct);
    if (info.kind === "ev") {
      var x = 34;
      var y = 18;
      var bw = 60;
      var bh = 108;
      ctx.fillStyle = "rgba(12, 24, 30, 0.55)";
      ctx.beginPath();
      ctx.roundRect(x - 8, y - 16, bw + 16, bh + 44, 12);
      ctx.fill();
      ctx.fillStyle = "#d7e3e8";
      ctx.beginPath();
      ctx.roundRect(x + 18, y - 10, 24, 12, 3);
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = "#d7e3e8";
      ctx.fillStyle = "#0c1c22";
      ctx.beginPath();
      ctx.roundRect(x, y, bw, bh, 10);
      ctx.fill();
      ctx.stroke();
      var cells = 5;
      var gap = 4;
      var innerPad = 8;
      var cellH = (bh - innerPad * 2 - gap * (cells - 1)) / cells;
      var i;
      for (i = 0; i < cells; i++) {
        var fromBottom = i;
        var on = leftPct > fromBottom * 20;
        var cy = y + bh - innerPad - (fromBottom + 1) * cellH - fromBottom * gap;
        ctx.fillStyle = on ? color : "#1a242b";
        ctx.beginPath();
        ctx.roundRect(x + 8, cy, bw - 16, cellH, 3);
        ctx.fill();
      }
    } else {
      var cx = 64;
      var canY = 28;
      ctx.fillStyle = "rgba(12, 24, 30, 0.55)";
      ctx.beginPath();
      ctx.roundRect(16, 12, 96, 140, 12);
      ctx.fill();
      ctx.fillStyle = "#1a242b";
      ctx.strokeStyle = "#d7e3e8";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(34, 52);
      ctx.lineTo(40, 36);
      ctx.lineTo(58, 36);
      ctx.lineTo(64, 52);
      ctx.lineTo(88, 52);
      ctx.lineTo(92, 140);
      ctx.lineTo(36, 140);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(88, 58);
      ctx.quadraticCurveTo(108, 58, 108, 78);
      ctx.lineTo(108, 96);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(108, 100, 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(38, 56);
      ctx.lineTo(42, 40);
      ctx.lineTo(56, 40);
      ctx.lineTo(62, 56);
      ctx.lineTo(86, 56);
      ctx.lineTo(90, 136);
      ctx.lineTo(38, 136);
      ctx.closePath();
      ctx.clip();
      var fillTop = 136 - ((136 - 44) * Math.max(0, Math.min(100, leftPct))) / 100;
      ctx.fillStyle = color;
      ctx.fillRect(30, fillTop, 70, 140);
      ctx.restore();
      ctx.strokeStyle = "#d7e3e8";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(34, 52);
      ctx.lineTo(40, 36);
      ctx.lineTo(58, 36);
      ctx.lineTo(64, 52);
      ctx.lineTo(88, 52);
      ctx.lineTo(92, 140);
      ctx.lineTo(36, 140);
      ctx.closePath();
      ctx.stroke();
    }
    info.tex.needsUpdate = true;
  }

  function makeRoadTexture(THREE) {
    var c = document.createElement("canvas");
    c.width = 128;
    c.height = 512;
    var ctx = c.getContext("2d");
    ctx.fillStyle = "#3d434a";
    ctx.fillRect(0, 0, 128, 512);
    ctx.fillStyle = "#4a5158";
    ctx.fillRect(0, 0, 8, 512);
    ctx.fillRect(120, 0, 8, 512);
    ctx.fillStyle = "#e8e0d0";
    for (var y = 0; y < 512; y += 36) {
      ctx.fillRect(60, y, 6, 20);
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 28);
    tex.anisotropy = 8;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function buildWorld(THREE, renderer) {
    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0xcfe3ea);
    scene.fog = new THREE.Fog(0xcfe3ea, 28, 160);

    var camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 250);
    camera.position.set(7.5, 5.2, -8);

    var hemi = new THREE.HemisphereLight(0xecf5ff, 0x7d6a4e, 1.05);
    var sun = new THREE.DirectionalLight(0xffe4c4, 1.35);
    sun.position.set(10, 16, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 60;
    sun.shadow.camera.left = -20;
    sun.shadow.camera.right = 20;
    sun.shadow.camera.top = 20;
    sun.shadow.camera.bottom = -20;
    scene.add(hemi, sun);

    var grass = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 260),
      new THREE.MeshStandardMaterial({ color: 0x5d7a4c, roughness: 0.95 })
    );
    grass.rotation.x = -Math.PI / 2;
    grass.receiveShadow = true;
    scene.add(grass);

    var roadW = 9.4;
    var roadLen = 200;
    var road = new THREE.Mesh(
      new THREE.PlaneGeometry(roadW, roadLen),
      new THREE.MeshStandardMaterial({ map: makeRoadTexture(THREE), roughness: 0.85, metalness: 0 })
    );
    road.rotation.x = -Math.PI / 2;
    road.position.y = 0.02;
    road.position.z = 70;
    road.receiveShadow = true;
    scene.add(road);

    var vergeMat = new THREE.MeshStandardMaterial({ color: 0x3d5a32, roughness: 1 });
    function hedge(x) {
      var h = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.85, roadLen), vergeMat);
      h.position.set(x, 0.4, 70);
      h.castShadow = true;
      scene.add(h);
    }
    hedge(-5.6);
    hedge(5.6);

    var treeGeom = new THREE.ConeGeometry(0.9, 2.4, 6);
    var trunkGeom = new THREE.CylinderGeometry(0.12, 0.16, 0.7, 6);
    var treeMat = new THREE.MeshStandardMaterial({ color: 0x2f5a38, roughness: 0.9 });
    var trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a3d28, roughness: 1 });
    var trees = new THREE.InstancedMesh(treeGeom, treeMat, 70);
    var trunks = new THREE.InstancedMesh(trunkGeom, trunkMat, 70);
    var dummy = new THREE.Object3D();
    for (var i = 0; i < 70; i++) {
      var side = i % 2 === 0 ? -1 : 1;
      var z = -20 + (i * 2.8) % 180;
      var x = side * (7.4 + (i % 5) * 0.7);
      dummy.position.set(x, 1.85, z);
      dummy.scale.set(0.8 + (i % 4) * 0.12, 0.9 + (i % 3) * 0.15, 0.8);
      dummy.updateMatrix();
      trees.setMatrixAt(i, dummy.matrix);
      dummy.position.y = 0.35;
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
    }
    trees.castShadow = true;
    scene.add(trunks, trees);

    var finish = new THREE.Mesh(
      new THREE.BoxGeometry(roadW, 0.06, 0.5),
      new THREE.MeshStandardMaterial({ color: 0xf3efe6, roughness: 0.6 })
    );
    finish.position.set(0, 0.06, 132);
    scene.add(finish);

    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    return { scene: scene, camera: camera, roadLen: roadLen, startZ: -8, endZ: 128 };
  }

  function laneX(index, count) {
    var span = 6.2;
    if (count === 1) return 0;
    // Index 0 (off-peak) on the left of the frame, matching the HUD order.
    return span / 2 - (span / (count - 1)) * index;
  }

  function createRace(THREE, section) {
    var host = qs(section, "[data-journey='canvas-host']");
    var canvas = document.createElement("canvas");
    host.appendChild(canvas);
    var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false, powerPreference: "low-power" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, window.innerWidth < 700 ? 1.25 : 1.75));
    var world = buildWorld(THREE, renderer);
    var cars = [];
    var raf = 0;
    var running = false;
    var progress = 0;
    var last = 0;
    var duration = 8;
    var state = null;
    var finished = false;

    function layoutCars(nextState) {
      cars.forEach(function (c) {
        world.scene.remove(c.group);
        if (c.level) {
          c.level.tex.dispose();
          c.level.mat.dispose();
        }
      });
      cars = [];
      for (var i = 0; i < nextState.raceIds.length; i++) {
        var id = nextState.raceIds[i];
        var group = makeCar(THREE, LANE[id].color);
        var level = makeLevelSprite(THREE, LANE[id].kind);
        group.add(level.sprite);
        group.position.set(laneX(i, nextState.raceIds.length), 0, world.startZ);
        world.scene.add(group);
        cars.push({ id: id, group: group, level: level });
      }
    }

    function resize() {
      var w = host.clientWidth || 800;
      var h = host.clientHeight || 450;
      renderer.setSize(w, h, false);
      world.camera.aspect = w / Math.max(1, h);
      world.camera.updateProjectionMatrix();
    }

    function setProgress(p, st) {
      progress = clamp(p, 0, 1);
      var eased = easeInOut(progress);
      var z = world.startZ + (world.endZ - world.startZ) * eased;
      for (var i = 0; i < cars.length; i++) {
        cars[i].group.position.z = z;
        cars[i].group.position.y = Math.sin((z + i) * 0.35) * 0.01;
        cars[i].group.rotation.y = 0;
        if (st) updateLevelSprite(cars[i].level, remainingPct(st.results[cars[i].id], progress));
      }
      var midX = 0;
      world.camera.position.set(-3.2, 5.6, z - 12.5);
      world.camera.lookAt(midX, 0.45, z + 5.5);
      renderHud(section, st, progress, progress >= 1);
    }

    function tick(now) {
      raf = requestAnimationFrame(tick);
      var dt = Math.min(0.05, (now - last) / 1000 || 0);
      last = now;
      if (running && state) {
        progress = Math.min(1, progress + dt / duration);
        setProgress(progress, state);
        if (progress >= 1) {
          running = false;
          finished = true;
          publicApi.finished = true;
          setStatus(section, finishSummary(state));
          var replay = qs(section, "[data-journey='replay']");
          if (replay) replay.disabled = false;
        }
      }
      renderer.render(world.scene, world.camera);
    }

    var ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();
    raf = requestAnimationFrame(tick);

    return {
      getProgress: function () { return progress; },
      start: function (st) {
        state = st;
        duration = durationFor(st.miles);
        layoutCars(st);
        hideStatic(section);
        finished = false;
        publicApi.finished = false;
        running = true;
        progress = 0;
        setProgress(0, st);
        setStatus(section, "The cars are covering " + st.miles.toLocaleString("en-GB") + " miles. Costs tick up as they go.");
        var replay = qs(section, "[data-journey='replay']");
        if (replay) replay.disabled = true;
      },
      replay: function () {
        if (!state) return;
        this.start(state);
      },
      apply: function (st) {
        var wasFinished = finished && !running;
        state = st;
        layoutCars(st);
        if (wasFinished) {
          setProgress(1, st);
          setStatus(section, finishSummary(st));
        } else if (!running) {
          this.start(st);
        } else {
          setProgress(progress, st);
        }
      },
      dispose: function () {
        cancelAnimationFrame(raf);
        ro.disconnect();
        cars.forEach(function (c) {
          if (c.level) {
            c.level.tex.dispose();
            c.level.mat.dispose();
          }
        });
        renderer.dispose();
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      },
    };
  }

  /* ---------------- Page boot ---------------- */

  function bind(section) {
    fillCarSelect(qs(section, "[data-journey='car']"));
    applyUrl(section);

    var race = null;
    var loading = false;

    function current() {
      return readState(section);
    }

    function syncInputs(state) {
      var milesEl = qs(section, "[data-journey='miles']");
      var milesNum = qs(section, "[data-journey='miles-number']");
      var miEl = qs(section, "[data-journey='mi-kwh']");
      var packEl = qs(section, "[data-journey='usable-kwh']");
      if (milesEl && document.activeElement !== milesEl) milesEl.value = String(state.miles);
      if (milesNum && document.activeElement !== milesNum) milesNum.value = String(state.miles);
      if (miEl && document.activeElement !== miEl) miEl.value = String(state.miPerKwh);
      if (packEl && document.activeElement !== packEl) packEl.value = String(state.usableKwh);
      var milesLabel = qs(section, "[data-journey='miles-label']");
      if (milesLabel) milesLabel.textContent = state.miles.toLocaleString("en-GB") + " miles";
    }

    function refresh(restart) {
      var state = current();
      syncInputs(state);
      renderTable(section, state);
      writeUrl(state);
      if (!use3D()) {
        showStatic(section, state);
        return;
      }
      if (race) {
        if (restart) race.start(state);
        else race.apply(state);
      }
    }

    function start3D() {
      if (race || loading || !use3D()) return;
      loading = true;
      setStatus(section, "Loading the 3D journey…");
      import(THREE_URL)
        .then(function (THREE) {
          loading = false;
          hideStatic(section);
          race = createRace(THREE, section);
          publicApi.ready = true;
          publicApi.progress = function () { return race.getProgress(); };
          publicApi.finished = false;
          race.start(current());
        })
        .catch(function () {
          loading = false;
          showStatic(section, current());
        });
    }

    ["miles", "miles-number", "car", "include-cap", "petrol-mpg", "diesel-mpg", "mi-kwh", "usable-kwh"].forEach(function (key) {
      var el = qs(section, "[data-journey='" + key + "']");
      if (!el) return;
      var evName = el.type === "checkbox" || el.tagName === "SELECT" ? "change" : "input";
      el.addEventListener(evName, function () {
        if (key === "miles" || key === "miles-number") {
          var source = key === "miles" ? qs(section, "[data-journey='miles']") : qs(section, "[data-journey='miles-number']");
          var other = key === "miles" ? qs(section, "[data-journey='miles-number']") : qs(section, "[data-journey='miles']");
          if (source && other) other.value = source.value;
        }
        if (key === "car") {
          var preset = findPreset(qs(section, "[data-journey='car']").value);
          var miEl = qs(section, "[data-journey='mi-kwh']");
          var packEl = qs(section, "[data-journey='usable-kwh']");
          if (miEl) miEl.value = String(preset.typicalMiKwh);
          if (packEl) packEl.value = String(preset.usableKwh);
        }
        refresh(true);
      });
    });

    var replay = qs(section, "[data-journey='replay']");
    if (replay) {
      replay.addEventListener("click", function () {
        if (race) race.replay();
        else if (use3D()) start3D();
        else showStatic(section, current());
      });
    }

    refresh(false);

    if (!use3D()) {
      showStatic(section, current());
      return;
    }

    if (!("IntersectionObserver" in window)) {
      start3D();
      return;
    }
    var io = new IntersectionObserver(
      function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) {
          io.disconnect();
          start3D();
        }
      },
      { rootMargin: "240px" }
    );
    io.observe(qs(section, "[data-journey='stage']") || section);
  }

  var publicApi = {
    ready: false,
    finished: false,
    progress: function () { return 0; }
  };

  function boot() {
    var section = document.getElementById("journey-comparison");
    if (!section) return;
    bind(section);
  }

  if (typeof window !== "undefined") window.EVJourney = publicApi;

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
