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
    capP: 32.69,
    fastP: 54,
    rapidP: 83,
    lossPct: 10,
    petrolPPerLitre: 148.3,
    dieselPPerLitre: 181.7,
    petrolMpg: 45,
    dieselMpg: 55,
    tankLitres: 55,
    homeKw: 7,
    standardKw: 7,
    rapidKw: 55,
    fillMin: 5,
    fuelWeekLabel: "week commencing 21 December 2026",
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
    standard: {
      id: "standard",
      name: "Public standard (7\u2060–\u206022kW)",
      short: "Standard EV",
      kind: "ev",
      color: 0x6c5fa8,
      accent: "#b3a8e6",
      defaultOn: true,
    },
    rapid: {
      id: "rapid",
      name: "Public rapid (50kW+)",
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

  var TABLE_ROWS = ["offpeak", "cap", "standard", "rapid", "petrol", "diesel"];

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

  function formatDuration(mins) {
    if (!isFinite(mins)) return "n/a";
    if (mins < 1) return "<1 min";
    var m = Math.round(mins);
    if (m < 60) return m + " min";
    var h = Math.floor(m / 60);
    var r = m - h * 60;
    return h + " h" + (r ? " " + r + " min" : "");
  }

  function timeCard(id, row) {
    var d = formatDuration(row.mins);
    if (id === "offpeak" || id === "cap") return "≈" + d + " on " + row.kw + "kW, overnight";
    if (id === "standard") return "≈" + d + " on " + row.kw + "kW";
    if (id === "rapid") return "≈" + d + " at ~" + row.kw + "kW";
    return "≈" + d + " to fill";
  }

  function pctVs(a, b) {
    return b > 0 ? (a / b - 1) * 100 : 0;
  }

  function moreLess(pct) {
    var n = Math.round(Math.abs(pct));
    if (n === 0) return "about the same as";
    return n + "% " + (pct > 0 ? "more than" : "less than");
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
    var homeKwEl = section.querySelector("[data-journey='kw-home']");
    var stdKwEl = section.querySelector("[data-journey='kw-standard']");
    var rapidKwEl = section.querySelector("[data-journey='kw-rapid']");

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
    var homeKw = homeKwEl && Number(homeKwEl.value) > 0 ? clamp(Number(homeKwEl.value), 1, 22) : JOURNEY_RATES.homeKw;
    var standardKw = stdKwEl && Number(stdKwEl.value) > 0 ? clamp(Number(stdKwEl.value), 1, 22) : JOURNEY_RATES.standardKw;
    var rapidKw = rapidKwEl && Number(rapidKwEl.value) > 0 ? clamp(Number(rapidKwEl.value), 20, 350) : JOURNEY_RATES.rapidKw;

    var evPpmOff = evPencePerMile(miPerKwh, JOURNEY_RATES.lossPct, JOURNEY_RATES.offPeakP);
    var evPpmCap = evPencePerMile(miPerKwh, JOURNEY_RATES.lossPct, JOURNEY_RATES.capP);
    var evPpmStd = evPencePerMile(miPerKwh, JOURNEY_RATES.lossPct, JOURNEY_RATES.fastP);
    var evPpmRapid = evPencePerMile(miPerKwh, JOURNEY_RATES.lossPct, JOURNEY_RATES.rapidP);
    var petrolPpm = fuelPencePerMile(JOURNEY_RATES.petrolPPerLitre, petrolMpg);
    var dieselPpm = fuelPencePerMile(JOURNEY_RATES.dieselPPerLitre, dieselMpg);

    var batteryKwh = miles / miPerKwh;
    var gridKwh = batteryKwh / (1 - JOURNEY_RATES.lossPct / 100);
    var petrolLitres = (miles / petrolMpg) * litresPerGallon();
    var dieselLitres = (miles / dieselMpg) * litresPerGallon();

    var fills = function (litres) {
      return Math.max(1, Math.ceil(litres / JOURNEY_RATES.tankLitres));
    };
    var results = {
      offpeak: { ppm: evPpmOff, cost: (evPpmOff * miles) / 100, used: batteryKwh, capacity: usableKwh, unit: "kWh", kw: homeKw, mins: (gridKwh / homeKw) * 60 },
      cap: { ppm: evPpmCap, cost: (evPpmCap * miles) / 100, used: batteryKwh, capacity: usableKwh, unit: "kWh", kw: homeKw, mins: (gridKwh / homeKw) * 60 },
      standard: { ppm: evPpmStd, cost: (evPpmStd * miles) / 100, used: batteryKwh, capacity: usableKwh, unit: "kWh", kw: standardKw, mins: (gridKwh / standardKw) * 60 },
      rapid: { ppm: evPpmRapid, cost: (evPpmRapid * miles) / 100, used: batteryKwh, capacity: usableKwh, unit: "kWh", kw: rapidKw, mins: (gridKwh / rapidKw) * 60 },
      petrol: { ppm: petrolPpm, cost: (petrolPpm * miles) / 100, used: petrolLitres, capacity: JOURNEY_RATES.tankLitres, unit: "L", mins: fills(petrolLitres) * JOURNEY_RATES.fillMin },
      diesel: { ppm: dieselPpm, cost: (dieselPpm * miles) / 100, used: dieselLitres, capacity: JOURNEY_RATES.tankLitres, unit: "L", mins: fills(dieselLitres) * JOURNEY_RATES.fillMin },
    };

    var raceIds = ["offpeak", "standard", "rapid", "petrol", "diesel"];
    if (includeCap) raceIds = ["offpeak", "cap", "standard", "rapid", "petrol", "diesel"];

    return {
      miles: miles,
      car: car,
      miPerKwh: miPerKwh,
      usableKwh: usableKwh,
      petrolMpg: petrolMpg,
      dieselMpg: dieselMpg,
      includeCap: includeCap,
      gridKwh: gridKwh,
      homeKw: homeKw,
      standardKw: standardKw,
      rapidKw: rapidKw,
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
    var r = state.results;
    var w = winnerId(state);
    var rapidVs = pctVs(r.rapid.cost, r.petrol.cost);
    var stdVs = pctVs(r.standard.cost, r.petrol.cost);
    return (
      "On this " +
      state.miles.toLocaleString("en-GB") +
      "-mile trip, " +
      LANE[w].name.toLowerCase() +
      " is the cheapest at " +
      formatGBP(r[w].cost) +
      ", but home charging is an overnight job (≈" +
      formatDuration(r.offpeak.mins) +
      " on " +
      state.homeKw +
      "kW). Public standard costs " +
      formatGBP(r.standard.cost) +
      " and takes ≈" +
      formatDuration(r.standard.mins) +
      ", " +
      moreLess(stdVs) +
      " petrol. Public rapid costs " +
      formatGBP(r.rapid.cost) +
      ", " +
      moreLess(rapidVs) +
      " petrol (" +
      formatGBP(r.petrol.cost) +
      ", ≈" +
      formatDuration(r.petrol.mins) +
      " fill), but takes only ≈" +
      formatDuration(r.rapid.mins) +
      ". You pay extra for speed."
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
      cap: "Home standard variable (current Ofgem cap 32.69p/kWh, 1 Jan–31 Mar 2027)",
      standard: "Public standard (7–22kW, Zapmap 54p/kWh)",
      rapid: "Public rapid (50kW+, Zapmap 83p/kWh)",
      petrol: "Petrol, " + state.petrolMpg + " mpg at 148.3p/litre",
      diesel: "Diesel, " + state.dieselMpg + " mpg at 181.7p/litre",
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
        timeCard(id, row) +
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
        "Cost and time for a " +
        state.miles.toLocaleString("en-GB") +
        "-mile trip in " +
        carBit +
        " at " +
        state.miPerKwh +
        " mi/kWh, including a 10% AC charging loss on the EV figures. Charging time is the energy bought divided by the average power (home " +
        state.homeKw +
        "kW, public standard " +
        state.standardKw +
        "kW, rapid " +
        state.rapidKw +
        "kW session average); petrol and diesel assume " +
        JOURNEY_RATES.fillMin +
        " minutes per fill. Petrol and diesel use DESNZ UK average pump prices for the " +
        JOURNEY_RATES.fuelWeekLabel +
        ".";
    }
    var trade = qs(section, "[data-journey='tradeoff']");
    if (trade) {
      var r = state.results;
      var t22 = (state.gridKwh / 22) * 60;
      trade.textContent =
        "The trade-off: public rapid costs " +
        formatGBP(r.rapid.cost - r.standard.cost) +
        " more than public standard on this trip (" +
        moreLess(pctVs(r.rapid.cost, r.petrol.cost)) +
        " petrol) but is far quicker, about " +
        formatDuration(r.rapid.mins) +
        " against " +
        formatDuration(r.standard.mins) +
        ". Public standard is cheaper but slow, and about " +
        moreLess(pctVs(r.standard.cost, r.petrol.cost)) +
        " petrol. Home is cheapest but is an overnight charge. On a 22kW post, if your car can accept it, public standard takes about " +
        formatDuration(t22) +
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
        (finished ? ", " + formatPence(row.ppm) + " per mile" : "") +
        ", " +
        timeCard(lane.id, row)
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
      (finished ? ", " + formatPence(row.ppm) + " per mile" : "") +
      ", " +
      timeCard(lane.id, row)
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
        '<p class="hud-time"></p>' +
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
      var timeEl = card.querySelector(".hud-time");
      if (timeEl) timeEl.textContent = "⏱ " + timeCard(id, row);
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
    hud.classList.toggle("is-six", state.raceIds.length === 6);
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
        '" fill="#f6f3ee" font-size="12" font-family="Segoe UI, sans-serif">' +
        lane.name +
        " · " +
        formatGBP(row.cost) +
        " · " +
        formatPence(row.ppm) +
        "/mile · " +
        timeCard(id, row) +
        "</text>";
    }
    return (
      '<svg viewBox="0 0 ' +
      w +
      " " +
      h +
      '" role="img" aria-label="Vehicles at the end of the same journey, with trip costs and charging times labelled.">' +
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

  function makeRoadTexture(THREE, repeatY) {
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
    tex.repeat.set(1, repeatY || 28);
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
      new THREE.PlaneGeometry(420, 760),
      new THREE.MeshStandardMaterial({ color: 0x5d7a4c, roughness: 0.95 })
    );
    grass.rotation.x = -Math.PI / 2;
    grass.position.z = 150;
    grass.receiveShadow = true;
    scene.add(grass);

    var roadW = 9.4;
    var roadLen = 420;
    var road = new THREE.Mesh(
      new THREE.PlaneGeometry(roadW, roadLen),
      new THREE.MeshStandardMaterial({ map: makeRoadTexture(THREE, 59), roughness: 0.85, metalness: 0 })
    );
    road.rotation.x = -Math.PI / 2;
    road.position.y = 0.02;
    road.position.z = 150;
    road.receiveShadow = true;
    scene.add(road);

    var vergeMat = new THREE.MeshStandardMaterial({ color: 0x3d5a32, roughness: 1 });
    function hedge(x) {
      var h = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.85, roadLen), vergeMat);
      h.position.set(x, 0.4, 150);
      h.castShadow = true;
      scene.add(h);
    }
    hedge(-5.6);
    hedge(5.6);

    var treeGeom = new THREE.ConeGeometry(0.9, 2.4, 6);
    var trunkGeom = new THREE.CylinderGeometry(0.12, 0.16, 0.7, 6);
    var treeMat = new THREE.MeshStandardMaterial({ color: 0x2f5a38, roughness: 0.9 });
    var trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a3d28, roughness: 1 });
    var TREES = 150;
    var BACK = 90;
    var trees = new THREE.InstancedMesh(treeGeom, treeMat, TREES + BACK);
    var trunks = new THREE.InstancedMesh(trunkGeom, trunkMat, TREES + BACK);
    var dummy = new THREE.Object3D();
    for (var i = 0; i < TREES + BACK; i++) {
      var side = i % 2 === 0 ? -1 : 1;
      var z;
      var x;
      var sx;
      var sy;
      if (i < TREES) {
        z = -20 + ((i * 2.4) % 360);
        x = side * (7.4 + (i % 5) * 0.7);
        sx = 0.8 + (i % 4) * 0.12;
        sy = 0.9 + (i % 3) * 0.15;
      } else {
        var k = i - TREES;
        z = -30 + ((k * 4.1) % 380);
        x = side * (13 + ((k * 7) % 9));
        sx = 1.2 + (k % 4) * 0.15;
        sy = 1.4 + (k % 3) * 0.25;
      }
      dummy.position.set(x, 0.35 + 1.5 * sy, z);
      dummy.scale.set(sx, sy, sx);
      dummy.updateMatrix();
      trees.setMatrixAt(i, dummy.matrix);
      dummy.position.y = 0.35;
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
    }
    trees.castShadow = true;
    scene.add(trunks, trees);

    // Finish: a chequered strip across the road, two posts and a banner.
    var FINISH_Z = 138;
    function checkTexture(w, h, cell, label) {
      var c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      var g = c.getContext("2d");
      for (var cy = 0; cy < h; cy += cell) {
        for (var cx = 0; cx < w; cx += cell) {
          g.fillStyle = ((cx / cell + cy / cell) % 2 === 0) ? "#f6f3ee" : "#161b1f";
          g.fillRect(cx, cy, cell, cell);
        }
      }
      if (label) {
        g.fillStyle = "#161b1f";
        g.fillRect(0, cell, w, h - cell * 2);
        g.fillStyle = "#f6f3ee";
        g.font = "bold " + Math.round((h - cell * 2) * 0.72) + "px Arial, sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(label, w / 2, h / 2 + 2);
      }
      var t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    }
    var strip = new THREE.Mesh(
      new THREE.PlaneGeometry(roadW, 1.2),
      new THREE.MeshStandardMaterial({ map: checkTexture(512, 64, 32), roughness: 0.7 })
    );
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(0, 0.045, FINISH_Z);
    scene.add(strip);
    var postMat = new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: 0.6 });
    [-5.2, 5.2].forEach(function (px) {
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 6.6, 10), postMat);
      post.position.set(px, 3.3, FINISH_Z);
      post.castShadow = true;
      scene.add(post);
    });
    var banner = new THREE.Mesh(
      new THREE.PlaneGeometry(10.6, 1.6),
      new THREE.MeshStandardMaterial({ map: checkTexture(768, 108, 27, "FINISH"), roughness: 0.8, side: THREE.DoubleSide })
    );
    banner.position.set(0, 5.8, FINISH_Z);
    banner.rotation.y = Math.PI;
    scene.add(banner);

    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    return { scene: scene, camera: camera, roadLen: roadLen, startZ: -8, endZ: 136.2, finishZ: FINISH_Z };
  }

  function laneX(index, count) {
    var span = count >= 6 ? 7.6 : count === 5 ? 6.9 : 6.2;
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
    var settle = 0;
    var settledFired = false;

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
      // Chase camera while racing, then a smooth orbit to a composed finish shot.
      var k = progress >= 1 ? easeInOut(settle) : 0;
      var cx = -3.2 + (-4.6 + 3.2) * k;
      var cy = 5.6 + (4.2 - 5.6) * k;
      var cz = z - 12.5 + (-13.5 + 12.5) * k;
      var lx = 0;
      var ly = 0.45 + (2.2 - 0.45) * k;
      var lz = z + 5.5 + (4.0 - 5.5) * k;
      world.camera.position.set(cx, cy, cz);
      world.camera.lookAt(lx, ly, lz);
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
          settle = 0;
          settledFired = false;
          publicApi.finished = true;
          setStatus(section, finishSummary(state));
          var replay = qs(section, "[data-journey='replay']");
          if (replay) replay.disabled = false;
        }
      } else if (finished && state && settle < 1) {
        settle = Math.min(1, settle + dt / 2.2);
        setProgress(1, state);
      }
      if (finished && settle >= 1 && !settledFired) {
        settledFired = true;
        publicApi.settled = true;
        if (api.onFinal) api.onFinal();
      }
      renderer.render(world.scene, world.camera);
    }

    var ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();
    raf = requestAnimationFrame(tick);

    var api = {
      onFinal: null,
      capture: function () {
        renderer.render(world.scene, world.camera);
        return canvas;
      },
      getProgress: function () { return progress; },
      start: function (st) {
        state = st;
        settle = 0;
        settledFired = false;
        publicApi.settled = false;
        if (api.onStart) api.onStart();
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
          settle = 1;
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
    return api;
  }


  /* ---------------- Share the result ---------------- */

  var SITE_URL = "evchargecalc.co.uk";

  function shareHeadline(state) {
    var pct = pctVs(state.results.rapid.cost, state.results.petrol.cost);
    var n = Math.round(Math.abs(pct));
    var trip = state.miles.toLocaleString("en-GB") + "-mile trip";
    if (n === 0) return "Charging an EV at a rapid charger costs about the same per mile as petrol on a " + trip;
    return "Charging an EV at a rapid charger costs " + n + "% " + (pct > 0 ? "more" : "less") + " per mile than petrol on a " + trip;
  }

  function shareText(state) {
    return shareHeadline(state) + ", via " + SITE_URL;
  }

  function shareUrl() {
    var base = /^https?:$/.test(location.protocol) ? location.origin + location.pathname + location.search : "https://" + SITE_URL + "/";
    return base + "#journey-comparison";
  }

  function wrapLines(ctx, text, maxW, maxLines) {
    var words = String(text).split(" ");
    var lines = [];
    var cur = "";
    for (var i = 0; i < words.length; i++) {
      var test = cur ? cur + " " + words[i] : words[i];
      if (ctx.measureText(test).width > maxW && cur) {
        lines.push(cur);
        cur = words[i];
      } else {
        cur = test;
      }
    }
    if (cur) lines.push(cur);
    if (maxLines && lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
    }
    return lines;
  }

  function composeShareImage(state, sceneCanvas) {
    var W = 1200;
    var H = 840;
    var c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    var g = c.getContext("2d");
    var FONT = "'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
    g.fillStyle = "#0f1f26";
    g.fillRect(0, 0, W, H);

    // Scene (final frame), cover-fitted into the top 400px.
    var sceneH = 400;
    if (sceneCanvas && sceneCanvas.width > 0 && sceneCanvas.height > 0) {
      var sw = sceneCanvas.width;
      var sh = sceneCanvas.height;
      var scale = Math.max(W / sw, sceneH / sh);
      var dw = sw * scale;
      var dh = sh * scale;
      g.save();
      g.beginPath();
      g.rect(0, 0, W, sceneH);
      g.clip();
      g.drawImage(sceneCanvas, (W - dw) / 2, (sceneH - dh) / 2, dw, dh);
      g.restore();
    } else {
      var grad = g.createLinearGradient(0, 0, 0, sceneH);
      grad.addColorStop(0, "#cfe3ea");
      grad.addColorStop(0.55, "#9cc0cc");
      grad.addColorStop(0.56, "#5d7a4c");
      grad.addColorStop(1, "#3d434a");
      g.fillStyle = grad;
      g.fillRect(0, 0, W, sceneH);
    }
    var band = g.createLinearGradient(0, 0, 0, 96);
    band.addColorStop(0, "rgba(10,22,28,0.82)");
    band.addColorStop(1, "rgba(10,22,28,0)");
    g.fillStyle = band;
    g.fillRect(0, 0, W, 96);
    g.fillStyle = "#7ddfb0";
    g.beginPath();
    g.moveTo(52, 20);
    g.lineTo(36, 46);
    g.lineTo(48, 46);
    g.lineTo(43, 66);
    g.lineTo(62, 38);
    g.lineTo(50, 38);
    g.closePath();
    g.fill();
    g.fillStyle = "#ffffff";
    g.font = "700 30px " + FONT;
    g.textBaseline = "alphabetic";
    g.textAlign = "left";
    g.fillText("EV Charge Calc", 74, 55);
    g.textAlign = "right";
    g.font = "600 22px " + FONT;
    g.fillText(SITE_URL, W - 36, 54);

    // Headline
    g.textAlign = "left";
    g.fillStyle = "#f6f3ee";
    g.font = "700 34px " + FONT;
    g.fillText(state.miles.toLocaleString("en-GB") + "-mile trip: what it costs and how long it takes", 36, 454);
    g.fillStyle = "#b7c4ca";
    g.font = "400 18px " + FONT;
    var carBit = state.car.id === "custom" ? "EV" : state.car.name;
    g.fillText(carBit + " at " + state.miPerKwh + " mi/kWh with a 10% charging loss. Petrol " + state.petrolMpg + " mpg, diesel " + state.dieselMpg + " mpg.", 36, 484);

    // Cards
    var ids = state.raceIds;
    var n = ids.length;
    var gap = 12;
    var left = 36;
    var cw = (W - left * 2 - gap * (n - 1)) / n;
    var top = 506;
    var ch = 236;
    var winner = winnerId(state);
    for (var i = 0; i < n; i++) {
      var id = ids[i];
      var lane = LANE[id];
      var row = state.results[id];
      var x = left + i * (cw + gap);
      g.fillStyle = "#17323c";
      g.beginPath();
      g.roundRect(x, top, cw, ch, 12);
      g.fill();
      g.fillStyle = lane.accent;
      g.beginPath();
      g.roundRect(x, top, cw, 7, [12, 12, 0, 0]);
      g.fill();
      g.fillStyle = "#b7c4ca";
      g.font = "700 15px " + FONT;
      var nameLines = wrapLines(g, lane.name.toUpperCase(), cw - 24, 3);
      for (var l = 0; l < nameLines.length; l++) g.fillText(nameLines[l], x + 12, top + 32 + l * 19);
      g.fillStyle = "#ffffff";
      g.font = "700 40px " + FONT;
      g.fillText(formatGBP(row.cost), x + 12, top + 112);
      g.fillStyle = "#d7e3e8";
      g.font = "400 17px " + FONT;
      g.fillText(formatPence(row.ppm) + "/mile", x + 12, top + 140);
      g.fillStyle = lane.accent;
      g.font = "600 16px " + FONT;
      var tl = wrapLines(g, "⏱ " + timeCard(id, row), cw - 24, 3);
      for (var m = 0; m < tl.length; m++) g.fillText(tl[m], x + 12, top + 172 + m * 21);
      if (id === winner) {
        g.fillStyle = "#7ddfb0";
        g.font = "700 14px " + FONT;
        g.fillText("CHEAPEST", x + 12, top + ch - 12);
      }
    }

    // Footer
    g.fillStyle = "#f0b35a";
    g.font = "700 22px " + FONT;
    var hl = wrapLines(g, shareHeadline(state) + ".", W - 72, 1);
    g.fillText(hl[0], 36, 780);
    g.fillStyle = "#8fa3ac";
    g.font = "400 15px " + FONT;
    g.fillText("Unit rates only. Public rates: Zapmap Nov 2026. Pump prices: DESNZ, week commencing 21 Dec 2026. Charging times use session-average power.", 36, 806);
    g.fillText("Calculate your own trip at " + SITE_URL, 36, 828);
    return c;
  }

  function ensureShareUi(section) {
    var btn = qs(section, "[data-journey='share']");
    if (btn) return btn;
    var actions = qs(section, ".journey-actions");
    if (!actions) return null;
    btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-share";
    btn.setAttribute("data-journey", "share");
    btn.setAttribute("aria-expanded", "false");
    btn.hidden = true;
    btn.textContent = "Share result";
    actions.appendChild(btn);
    var panel = document.createElement("div");
    panel.className = "journey-share";
    panel.setAttribute("data-journey", "share-panel");
    panel.hidden = true;
    panel.innerHTML =
      '<p class="journey-share-title">Share this result</p>' +
      '<img class="journey-share-preview" alt="Preview of the shareable image: the finish of the race with each option’s cost and charging time." width="1200" height="840">' +
      '<div class="journey-share-actions">' +
      '<a class="btn-secondary" data-share="download" download="ev-journey-cost-comparison.png" href="#">Download image</a>' +
      '<button type="button" class="btn-secondary" data-share="copy">Copy link</button>' +
      '<a class="btn-secondary" data-share="x" target="_blank" rel="noopener noreferrer">Share on X</a>' +
      '<a class="btn-secondary" data-share="linkedin" target="_blank" rel="noopener noreferrer">LinkedIn</a>' +
      '<a class="btn-secondary" data-share="facebook" target="_blank" rel="noopener noreferrer">Facebook</a>' +
      '<a class="btn-secondary" data-share="whatsapp" target="_blank" rel="noopener noreferrer">WhatsApp</a>' +
      "</div>" +
      '<p class="journey-share-note" data-share="note" aria-live="polite"></p>';
    var status = qs(section, "[data-journey='status']");
    var anchor = status || actions;
    anchor.insertAdjacentElement("afterend", panel);
    return btn;
  }

  function isMobileShare() {
    var coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    return Boolean(coarse || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || ""));
  }

  function bindShare(section, getState, getSceneCanvas) {
    var btn = ensureShareUi(section);
    if (!btn) return { setVisible: function () {}, prepare: function () {} };
    var panel = qs(section, "[data-journey='share-panel']");
    var img = panel.querySelector(".journey-share-preview");
    var note = panel.querySelector("[data-share='note']");
    var cache = { key: "", blob: null, url: "" };

    function keyFor(st) {
      return [st.miles, st.car.id, st.miPerKwh, st.petrolMpg, st.dieselMpg, st.homeKw, st.standardKw, st.rapidKw, st.raceIds.join("")].join("|");
    }

    function build(cb) {
      var st = getState();
      var key = keyFor(st);
      if (cache.blob && cache.key === key) {
        cb(cache.blob, st);
        return;
      }
      var cv = composeShareImage(st, getSceneCanvas());
      cv.toBlob(function (blob) {
        if (!blob) {
          cb(null, st);
          return;
        }
        if (cache.url) URL.revokeObjectURL(cache.url);
        cache = { key: key, blob: blob, url: URL.createObjectURL(blob) };
        cb(blob, st);
      }, "image/png");
    }

    function fillLinks(st) {
      var text = shareText(st);
      var url = shareUrl();
      var links = {
        x: "https://twitter.com/intent/tweet?text=" + encodeURIComponent(text) + "&url=" + encodeURIComponent(url),
        linkedin: "https://www.linkedin.com/sharing/share-offsite/?url=" + encodeURIComponent(url),
        facebook: "https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(url),
        whatsapp: "https://wa.me/?text=" + encodeURIComponent(text + " " + url),
      };
      Object.keys(links).forEach(function (k) {
        var a = panel.querySelector("[data-share='" + k + "']");
        if (a) a.setAttribute("href", links[k]);
      });
      var dl = panel.querySelector("[data-share='download']");
      if (dl) {
        dl.setAttribute("href", cache.url);
        dl.setAttribute("download", "ev-" + st.miles + "-mile-journey-cost.png");
      }
      if (img) img.src = cache.url;
    }

    function openPanel(st) {
      fillLinks(st);
      panel.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      note.textContent = "";
    }

    function copyLink() {
      var url = shareUrl();
      function fallback() {
        var ta = document.createElement("textarea");
        ta.value = url;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        var ok = false;
        try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
        document.body.removeChild(ta);
        note.textContent = ok ? "Link copied." : "Copy this link: " + url;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () { note.textContent = "Link copied."; }, fallback);
      } else {
        fallback();
      }
    }

    btn.addEventListener("click", function () {
      if (!panel.hidden && !isMobileShare()) {
        panel.hidden = true;
        btn.setAttribute("aria-expanded", "false");
        return;
      }
      build(function (blob, st) {
        if (!blob) {
          setStatus(section, "Sorry, the share image could not be created in this browser.");
          return;
        }
        var file = null;
        try {
          file = new File([blob], "ev-" + st.miles + "-mile-journey-cost.png", { type: "image/png" });
        } catch (e) {
          file = null;
        }
        if (isMobileShare() && file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
          navigator
            .share({ files: [file], title: "EV Charge Calc journey cost comparison", text: shareText(st), url: shareUrl() })
            .catch(function (err) {
              if (!err || err.name !== "AbortError") openPanel(st);
            });
          return;
        }
        openPanel(st);
      });
    });

    panel.addEventListener("click", function (e) {
      var t = e.target;
      if (t && t.getAttribute && t.getAttribute("data-share") === "copy") copyLink();
    });

    return {
      setVisible: function (on) {
        btn.hidden = !on;
        if (!on) {
          panel.hidden = true;
          btn.setAttribute("aria-expanded", "false");
        }
      },
      prepare: function () {
        build(function () {});
      },
    };
  }

  /* ---------------- Page boot ---------------- */

  function bind(section) {
    fillCarSelect(qs(section, "[data-journey='car']"));
    applyUrl(section);

    var race = null;
    var loading = false;
    var share = bindShare(
      section,
      function () { return readState(section); },
      function () { return race ? race.capture() : null; }
    );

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
        share.setVisible(true);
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
          race.onStart = function () { share.setVisible(false); };
          race.onFinal = function () {
            share.setVisible(true);
            share.prepare();
          };
          publicApi.ready = true;
          publicApi.progress = function () { return race.getProgress(); };
          publicApi.finished = false;
          race.start(current());
        })
        .catch(function () {
          loading = false;
          showStatic(section, current());
      share.setVisible(true);
        });
    }

    ["miles", "miles-number", "car", "include-cap", "petrol-mpg", "diesel-mpg", "mi-kwh", "usable-kwh", "kw-home", "kw-standard", "kw-rapid"].forEach(function (key) {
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
      share.setVisible(true);
      });
    }

    refresh(false);

    if (!use3D()) {
      showStatic(section, current());
      share.setVisible(true);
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
    settled: false,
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
