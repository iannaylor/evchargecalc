/**
 * Journey cost comparison.
 * Lazy-loads Three.js from a CDN when #journey-comparison scrolls into view.
 * Falls back to a static SVG if WebGL is missing or the user prefers reduced motion.
 */
(function () {
  "use strict";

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

  function chargesOrTanks(row) {
    var n = row.used / row.capacity;
    if (row.unit === "kWh") {
      return n <= 1
        ? round2(row.used) + " kWh of a " + round2(row.capacity) + " kWh pack"
        : n.toLocaleString("en-GB", { maximumFractionDigits: 2 }) + " full charges";
    }
    return n <= 1
      ? round2(row.used) + " L of a " + row.capacity + " L tank"
      : n.toLocaleString("en-GB", { maximumFractionDigits: 2 }) + " tanks";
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

  function renderHud(section, state, frac, finished) {
    var hud = qs(section, "[data-journey='hud']");
    if (!hud) return;
    hud.classList.toggle("is-five", state.raceIds.length === 5);
    var w = winnerId(state);
    var html = "";
    for (var i = 0; i < state.raceIds.length; i++) {
      var id = state.raceIds[i];
      var lane = LANE[id];
      var row = state.results[id];
      var cost = row.cost * frac;
      var left = remainingPct(row, frac);
      var sub = finished
        ? formatPence(row.ppm) + "/mile · " + chargesOrTanks(row)
        : Math.round(left) + "% " + (lane.kind === "ev" ? "charge" : "fuel") + " left";
      html +=
        '<article class="hud-card' +
        (finished && id === w ? " is-leader" : "") +
        '" style="--hud-accent:' +
        lane.accent +
        '">' +
        '<p class="hud-name">' +
        lane.name +
        (finished && id === w ? " · cheapest" : "") +
        "</p>" +
        '<p class="hud-cost">' +
        formatGBP(cost) +
        "</p>" +
        '<span class="hud-gauge" aria-hidden="true"><span style="width:' +
        left +
        '%"></span></span>' +
        '<p class="hud-sub">' +
        sub +
        "</p>" +
        "</article>";
    }
    hud.innerHTML = html;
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
      var y = roadTop + laneH * i + laneH * 0.5;
      var x = 620;
      var fill = "#" + lane.color.toString(16).padStart(6, "0");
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
        "</g>";
      labels +=
        '<text x="24" y="' +
        (y + 4) +
        '" fill="#f6f3ee" font-size="13" font-family="Segoe UI, sans-serif">' +
        lane.name +
        " · " +
        formatGBP(state.results[id].cost) +
        " · " +
        formatPence(state.results[id].ppm) +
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
      });
      cars = [];
      for (var i = 0; i < nextState.raceIds.length; i++) {
        var id = nextState.raceIds[i];
        var group = makeCar(THREE, LANE[id].color);
        group.position.set(laneX(i, nextState.raceIds.length), 0, world.startZ);
        world.scene.add(group);
        cars.push({ id: id, group: group });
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
