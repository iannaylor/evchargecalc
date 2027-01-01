/**
 * EV Charge Calc — UK home charging cost & pence-per-mile calculator
 * Plain vanilla JS, no dependencies. Works in the browser and in Node tests.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.EVCalc = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var LITRES_PER_UK_GALLON = 4.546;

  var RATES = {
    standardP: 32.69,
    standardJan2027P: 32.69,
    standardPrevQ42026P: 26.32,
    offPeakP: 7,
    publicFastP: 54,
    publicRapidP: 83,
    defaultLoss: 0.1,
    petrolPPerLitre: 148.3,
    petrolMpg: 45,
    annualMiles: 8000,
    litresPerUkGallon: LITRES_PER_UK_GALLON,
  };

  var RATE_LABELS = {
    standard: "Home standard variable (current Ofgem cap average, 1 Jan to 31 Mar 2027)",
    standard2027: "Home standard variable (current Ofgem cap average, 1 Jan to 31 Mar 2027)",
    standard2026: "Home standard variable (previous Ofgem cap average, 1 Oct to 31 Dec 2026)",
    offpeak: "Home off-peak EV tariff (illustrative preset)",
    fast: "Public slow / fast (Zapmap Nov 2026 average, updated 31 Dec 2026)",
    rapid: "Public rapid / ultra-rapid (Zapmap Nov 2026 average, updated 31 Dec 2026)",
    custom: "Custom rate",
  };

  var SUMMER_FACTOR = 1.15;
  var WINTER_FACTOR = 0.8;

  /**
   * Typical real-world UK figures, not official WLTP.
   * usableKwh = usable pack; typicalMiKwh = mixed UK driving.
   * Seasonal toggle applies +15% (summer) or −20% (winter) to typical.
   */
  var PRESETS = [
    { id: "custom", name: "Custom", usableKwh: 60, typicalMiKwh: 3.5 },
    { id: "model3-rwd", name: "Tesla Model 3 RWD", usableKwh: 57.5, typicalMiKwh: 4.0 },
    { id: "modely-rwd", name: "Tesla Model Y RWD", usableKwh: 62.5, typicalMiKwh: 3.6 },
    { id: "mg4-std", name: "MG4 Standard", usableKwh: 50.8, typicalMiKwh: 3.7 },
    { id: "mg4-lr", name: "MG4 Long Range", usableKwh: 61.7, typicalMiKwh: 3.6 },
    { id: "niro", name: "Kia Niro EV", usableKwh: 64.8, typicalMiKwh: 3.5 },
    { id: "ev3", name: "Kia EV3 Long Range", usableKwh: 81.4, typicalMiKwh: 3.6 },
    { id: "leaf40", name: "Nissan Leaf 40 kWh", usableKwh: 39.0, typicalMiKwh: 3.5 },
    { id: "id3-pro", name: "VW ID.3 Pro", usableKwh: 58.0, typicalMiKwh: 3.6 },
    { id: "id4", name: "VW ID.4 Pro", usableKwh: 77.0, typicalMiKwh: 3.2 },
    { id: "dolphin", name: "BYD Dolphin", usableKwh: 60.5, typicalMiKwh: 3.8 },
    { id: "polestar2", name: "Polestar 2 Long Range", usableKwh: 79.0, typicalMiKwh: 3.3 },
  ];

  function clamp(n, min, max) {
    if (typeof n !== "number" || !isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function round3(n) {
    return Math.round(n * 1000) / 1000;
  }

  function formatGBP(n) {
    var v = round2(n);
    var abs = Math.abs(v);
    var formatted = abs.toLocaleString("en-GB", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return (v < 0 ? "−£" : "£") + formatted;
  }

  function formatPence(n) {
    return (
      round2(n).toLocaleString("en-GB", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }) + "p"
    );
  }

  function formatKwh(n) {
    return (
      round2(n).toLocaleString("en-GB", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }) + " kWh"
    );
  }

  function formatMiles(n) {
    return (
      round2(n).toLocaleString("en-GB", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }) + " miles"
    );
  }

  function formatNumber(n, digits) {
    return round2(n).toLocaleString("en-GB", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  }

  function seasonFactor(season) {
    if (season === "summer") return SUMMER_FACTOR;
    if (season === "winter") return WINTER_FACTOR;
    return 1;
  }

  function efficiencyFor(typicalMiKwh, season) {
    return typicalMiKwh * seasonFactor(season);
  }

  function batteryKwhAdded(usableKwh, startPct, targetPct) {
    return usableKwh * ((targetPct - startPct) / 100);
  }

  function gridKwhFromBattery(batteryKwh, lossPct) {
    var loss = clamp(lossPct, 0, 20) / 100;
    if (loss >= 1) return Infinity;
    return batteryKwh / (1 - loss);
  }

  function gridKwhPerMile(miPerKwh, lossPct) {
    if (miPerKwh <= 0) return Infinity;
    return gridKwhFromBattery(1 / miPerKwh, lossPct);
  }

  function chargeCostPounds(gridKwh, rateP) {
    return (gridKwh * rateP) / 100;
  }

  function pencePerMile(miPerKwh, lossPct, rateP) {
    return gridKwhPerMile(miPerKwh, lossPct) * rateP;
  }

  function petrolPencePerMile(pPerLitre, mpg) {
    if (mpg <= 0) return Infinity;
    return (pPerLitre * LITRES_PER_UK_GALLON) / mpg;
  }

  function blendedRateP(mix, rates) {
    var off = clamp(mix.offPeakPct, 0, 100);
    var std = clamp(mix.standardPct, 0, 100);
    var rapid = clamp(mix.rapidPct, 0, 100);
    var total = off + std + rapid;
    if (total <= 0) return rates.standardP;
    return (
      (off * rates.offPeakP + std * rates.standardP + rapid * rates.publicRapidP) /
      total
    );
  }

  /**
   * Core calculation used by the page and by Node tests.
   */
  function calculate(input) {
    var usableKwh = clamp(Number(input.usableKwh), 0.1, 200);
    var startPct = clamp(Number(input.startPct), 0, 100);
    var targetPct = clamp(Number(input.targetPct), 0, 100);
    var lossPct = clamp(Number(input.lossPct), 0, 20);
    var miPerKwh = Number(input.miPerKwh);
    if (!(miPerKwh > 0) || !isFinite(miPerKwh)) miPerKwh = 3.5;
    miPerKwh = clamp(miPerKwh, 0.5, 8);

    var rateP = Number(input.rateP);
    if (!(rateP >= 0) || !isFinite(rateP)) rateP = RATES.standardP;

    var annualMiles = clamp(Number(input.annualMiles), 0, 100000);
    var petrolP = clamp(Number(input.petrolPPerLitre), 0, 500);
    var mpg = Number(input.petrolMpg);
    if (!(mpg > 0) || !isFinite(mpg)) mpg = RATES.petrolMpg;

    var useMix = Boolean(input.useMix);
    var mix = input.mix || { offPeakPct: 70, standardPct: 20, rapidPct: 10 };

    var invalidRange = targetPct <= startPct;

    var batteryAdded = invalidRange ? 0 : batteryKwhAdded(usableKwh, startPct, targetPct);
    var gridAdded = invalidRange ? 0 : gridKwhFromBattery(batteryAdded, lossPct);
    var batteryFull = usableKwh;
    var gridFull = gridKwhFromBattery(batteryFull, lossPct);

    var thisCharge = chargeCostPounds(gridAdded, rateP);
    var fullCharge = chargeCostPounds(gridFull, rateP);

    var rangeAdded = invalidRange ? 0 : batteryAdded * miPerKwh;
    var fullRange = usableKwh * miPerKwh;

    var evPpm = pencePerMile(miPerKwh, lossPct, rateP);
    var kwhPerMileGrid = gridKwhPerMile(miPerKwh, lossPct);

    var annualEvSelected = (annualMiles * evPpm) / 100;
    var annualOffPeak = (annualMiles * pencePerMile(miPerKwh, lossPct, RATES.offPeakP)) / 100;
    var annualStandard = (annualMiles * pencePerMile(miPerKwh, lossPct, RATES.standardP)) / 100;
    var offPeakSaving = round2(annualStandard) - round2(annualOffPeak);

    var blendP = useMix ? blendedRateP(mix, RATES) : rateP;
    var evPpmBlend = pencePerMile(miPerKwh, lossPct, blendP);
    var annualEv = (annualMiles * evPpmBlend) / 100;

    var petrolPpm = petrolPencePerMile(petrolP, mpg);
    var annualPetrol = (annualMiles * petrolPpm) / 100;
    // Savings are the difference between the rounded annual costs shown, so the sums check by hand.
    var annualSavingVsPetrol = round2(annualPetrol) - round2(annualEv);

    return {
      usableKwh: usableKwh,
      startPct: startPct,
      targetPct: targetPct,
      lossPct: lossPct,
      miPerKwh: miPerKwh,
      rateP: rateP,
      blendP: blendP,
      useMix: useMix,
      mix: {
        offPeakPct: clamp(mix.offPeakPct, 0, 100),
        standardPct: clamp(mix.standardPct, 0, 100),
        rapidPct: clamp(mix.rapidPct, 0, 100),
      },
      invalidRange: invalidRange,
      batteryAddedKwh: batteryAdded,
      gridAddedKwh: gridAdded,
      batteryFullKwh: batteryFull,
      gridFullKwh: gridFull,
      thisCharge: thisCharge,
      fullCharge: fullCharge,
      rangeAdded: rangeAdded,
      fullRange: fullRange,
      evPpm: evPpm,
      evPpmBlend: evPpmBlend,
      kwhPerMileGrid: kwhPerMileGrid,
      annualMiles: annualMiles,
      annualEv: annualEv,
      annualEvSelected: annualEvSelected,
      annualOffPeak: annualOffPeak,
      annualStandard: annualStandard,
      offPeakSaving: offPeakSaving,
      petrolPPerLitre: petrolP,
      petrolMpg: mpg,
      petrolPpm: petrolPpm,
      annualPetrol: annualPetrol,
      annualSavingVsPetrol: annualSavingVsPetrol,
    };
  }

  function workingsHtml(r) {
    var lossFactor = 1 - r.lossPct / 100;
    var lossLabel = formatNumber(r.lossPct, r.lossPct % 1 === 0 ? 0 : 1);
    var span = r.targetPct - r.startPct;
    var lines = [];

    if (r.invalidRange) {
      return (
        "<p>The target charge level needs to be higher than the starting level for a cost to be calculated.</p>"
      );
    }

    lines.push(
      "<p>Usable battery: <strong>" +
        formatNumber(r.usableKwh, 1) +
        " kWh</strong>. Charge: <strong>" +
        formatNumber(r.startPct, 0) +
        "% → " +
        formatNumber(r.targetPct, 0) +
        "%</strong> (" +
        formatNumber(span, 0) +
        "% of the pack).</p>"
    );
    lines.push(
      "<p>Energy into the battery: " +
        formatNumber(r.usableKwh, 1) +
        " × " +
        formatNumber(span / 100, 2) +
        " = <strong>" +
        formatNumber(r.batteryAddedKwh, 2) +
        " kWh</strong>.</p>"
    );
    lines.push(
      "<p>Charging loss: " +
        lossLabel +
        "%, so grid energy = " +
        formatNumber(r.batteryAddedKwh, 2) +
        " ÷ " +
        formatNumber(lossFactor, 2) +
        " = <strong>" +
        formatNumber(r.gridAddedKwh, 2) +
        " kWh</strong>.</p>"
    );
    lines.push(
      "<p>Rate used for this charge: <strong>" +
        formatNumber(r.rateP, 2) +
        "p/kWh</strong>.</p>"
    );
    lines.push(
      "<p>Cost of this charge: " +
        formatNumber(r.gridAddedKwh, 2) +
        " × £" +
        formatNumber(r.rateP / 100, 4) +
        " = <strong>" +
        formatGBP(r.thisCharge) +
        "</strong>.</p>"
    );
    lines.push(
      "<p>A full 0–100% charge draws " +
        formatNumber(r.usableKwh, 1) +
        " ÷ " +
        formatNumber(lossFactor, 2) +
        " = <strong>" +
        formatNumber(r.gridFullKwh, 2) +
        " kWh</strong> from the grid, costing <strong>" +
        formatGBP(r.fullCharge) +
        "</strong>.</p>"
    );
    lines.push(
      "<p>Range added at " +
        formatNumber(r.miPerKwh, 1) +
        " miles/kWh: " +
        formatNumber(r.batteryAddedKwh, 2) +
        " × " +
        formatNumber(r.miPerKwh, 1) +
        " = <strong>" +
        formatNumber(r.rangeAdded, 1) +
        " miles</strong>.</p>"
    );
    lines.push(
      "<p>Grid energy per mile: (1 ÷ " +
        formatNumber(r.miPerKwh, 1) +
        ") ÷ " +
        formatNumber(lossFactor, 2) +
        " = <strong>" +
        formatNumber(r.kwhPerMileGrid, 3) +
        " kWh</strong>.</p>"
    );
    lines.push(
      "<p>Cost per mile at the selected rate: " +
        formatNumber(r.kwhPerMileGrid, 3) +
        " × " +
        formatNumber(r.rateP, 2) +
        "p = <strong>" +
        formatPence(r.evPpm) +
        "/mile</strong>.</p>"
    );

    if (r.useMix) {
      lines.push(
        "<p>Annual mix: " +
          formatNumber(r.mix.offPeakPct, 0) +
          "% at " +
          formatNumber(RATES.offPeakP, 2) +
          "p off-peak, " +
          formatNumber(r.mix.standardPct, 0) +
          "% at " +
          formatNumber(RATES.standardP, 2) +
          "p standard, and " +
          formatNumber(r.mix.rapidPct, 0) +
          "% at " +
          formatNumber(RATES.publicRapidP, 2) +
          "p public rapid. Blended rate: <strong>" +
          formatNumber(r.blendP, 2) +
          "p/kWh</strong>.</p>"
      );
      lines.push(
        "<p>Annual EV cost for " +
          formatNumber(r.annualMiles, 0) +
          " miles at the blended rate: " +
          formatNumber(r.annualMiles, 0) +
          " × " +
          formatPence(r.evPpmBlend) +
          " = <strong>" +
          formatGBP(r.annualEv) +
          "</strong>.</p>"
      );
    } else {
      lines.push(
        "<p>Annual EV cost for " +
          formatNumber(r.annualMiles, 0) +
          " miles at the selected rate: " +
          formatNumber(r.annualMiles, 0) +
          " × " +
          formatPence(r.evPpm) +
          " = <strong>" +
          formatGBP(r.annualEv) +
          "</strong>.</p>"
      );
    }

    lines.push(
      "<p>Petrol comparison uses " +
        formatNumber(r.petrolMpg, 1) +
        " mpg and " +
        formatNumber(r.petrolPPerLitre, 2) +
        "p/litre, with 4.546 litres per UK gallon. Petrol cost per mile: (" +
        formatNumber(r.petrolPPerLitre, 2) +
        " × 4.546) ÷ " +
        formatNumber(r.petrolMpg, 1) +
        " = <strong>" +
        formatPence(r.petrolPpm) +
        "/mile</strong>.</p>"
    );
    lines.push(
      "<p>Annual petrol cost: " +
        formatNumber(r.annualMiles, 0) +
        " × " +
        formatPence(r.petrolPpm) +
        " = <strong>" +
        formatGBP(r.annualPetrol) +
        "</strong>. Saving versus petrol: <strong>" +
        formatGBP(r.annualSavingVsPetrol) +
        "</strong>.</p>"
    );
    lines.push(
      "<p>If every one of those " +
        formatNumber(r.annualMiles, 0) +
        " miles was charged at home, switching from the " +
        formatNumber(RATES.standardP, 2) +
        "p cap average (" +
        formatGBP(r.annualStandard) +
        ") to the " +
        formatNumber(RATES.offPeakP, 2) +
        "p off-peak preset (" +
        formatGBP(r.annualOffPeak) +
        ") would save <strong>" +
        formatGBP(r.offPeakSaving) +
        "</strong> a year.</p>"
    );

    return lines.join("");
  }

  function tariffRate(id, customP) {
    if (id === "offpeak") return RATES.offPeakP;
    if (id === "standard2027") return RATES.standardJan2027P;
    if (id === "standard2026") return RATES.standardPrevQ42026P;
    if (id === "fast") return RATES.publicFastP;
    if (id === "rapid") return RATES.publicRapidP;
    if (id === "custom") return Number(customP) || 0;
    return RATES.standardP;
  }

  function findPreset(id) {
    for (var i = 0; i < PRESETS.length; i++) {
      if (PRESETS[i].id === id) return PRESETS[i];
    }
    return PRESETS[0];
  }

  /* ---------- DOM wiring (browser only) ---------- */

  function qs(id) {
    return document.getElementById(id);
  }

  function numVal(el, fallback) {
    if (!el) return fallback;
    var n = parseFloat(el.value);
    return isFinite(n) ? n : fallback;
  }

  function setText(id, text) {
    var el = qs(id);
    if (el) el.textContent = text;
  }

  function readInputs() {
    var season = "typical";
    var seasonEl = document.querySelector('input[name="season"]:checked');
    if (seasonEl) season = seasonEl.value;

    var presetId = qs("car-preset") ? qs("car-preset").value : "custom";
    var preset = findPreset(presetId);

    var usableKwh = numVal(qs("usable-kwh"), preset.usableKwh);
    var typicalMi = numVal(qs("mi-kwh"), preset.typicalMiKwh);
    var miPerKwh = efficiencyFor(typicalMi, season);

    var tariffId = qs("tariff") ? qs("tariff").value : "standard";
    var customP = numVal(qs("custom-rate"), RATES.standardP);
    var rateP = tariffRate(tariffId, customP);

    var useMix = qs("use-mix") ? qs("use-mix").checked : false;

    return {
      usableKwh: usableKwh,
      startPct: numVal(qs("start-pct"), 20),
      targetPct: numVal(qs("target-pct"), 80),
      lossPct: numVal(qs("loss-pct"), 10),
      miPerKwh: miPerKwh,
      typicalMiKwh: typicalMi,
      season: season,
      rateP: rateP,
      tariffId: tariffId,
      annualMiles: numVal(qs("annual-miles"), RATES.annualMiles),
      petrolPPerLitre: numVal(qs("petrol-price"), RATES.petrolPPerLitre),
      petrolMpg: numVal(qs("petrol-mpg"), RATES.petrolMpg),
      useMix: useMix,
      mix: {
        offPeakPct: numVal(qs("mix-offpeak"), 70),
        standardPct: numVal(qs("mix-standard"), 20),
        rapidPct: numVal(qs("mix-rapid"), 10),
      },
    };
  }

  function render(r, meta) {
    var chargeEl = qs("out-this-charge");
    if (!chargeEl) return;

    if (r.invalidRange) {
      setText("out-this-charge", "—");
      setText("out-full-charge", "—");
      setText("out-battery-kwh", "—");
      setText("out-grid-kwh", "—");
      setText("out-range", "—");
      setText("out-ppm", "—");
    } else {
      setText("out-this-charge", formatGBP(r.thisCharge));
      setText("out-full-charge", formatGBP(r.fullCharge));
      setText("out-battery-kwh", formatKwh(r.batteryAddedKwh));
      setText("out-grid-kwh", formatKwh(r.gridAddedKwh));
      setText("out-range", formatMiles(r.rangeAdded));
      setText("out-ppm", formatPence(r.evPpm));
    }

    setText("out-annual-ev", formatGBP(r.annualEv));
    setText("out-annual-petrol", formatGBP(r.annualPetrol));
    setText("out-annual-saving", formatGBP(r.annualSavingVsPetrol));
    setText("out-offpeak-saving", formatGBP(r.offPeakSaving));
    setText("out-effective-efficiency", formatNumber(r.miPerKwh, 1) + " mi/kWh");
    setText("out-rate-used", formatNumber(r.rateP, 2) + "p/kWh");

    var mixNote = qs("out-mix-note");
    if (mixNote) {
      if (r.useMix) {
        mixNote.hidden = false;
        mixNote.textContent =
          "Annual EV cost uses your charging mix (blended " +
          formatNumber(r.blendP, 2) +
          "p/kWh). Cost per mile and this charge still use the selected tariff.";
      } else {
        mixNote.hidden = true;
        mixNote.textContent = "";
      }
    }

    var savingEl = qs("out-annual-saving");
    if (savingEl) {
      savingEl.classList.toggle("is-negative", r.annualSavingVsPetrol < 0);
    }

    var workings = qs("workings-body");
    if (workings) workings.innerHTML = workingsHtml(r);

    var startOut = qs("start-pct-display");
    var targetOut = qs("target-pct-display");
    var lossOut = qs("loss-pct-display");
    if (startOut) startOut.textContent = Math.round(r.startPct) + "%";
    if (targetOut) targetOut.textContent = Math.round(r.targetPct) + "%";
    if (lossOut) lossOut.textContent = formatNumber(r.lossPct, r.lossPct % 1 === 0 ? 0 : 1) + "%";

    if (meta && meta.season) {
      /* efficiency display already set */
    }
  }

  function syncMixTotal() {
    var a = numVal(qs("mix-offpeak"), 0);
    var b = numVal(qs("mix-standard"), 0);
    var c = numVal(qs("mix-rapid"), 0);
    var total = a + b + c;
    var el = qs("mix-total");
    if (!el) return total;
    el.textContent = formatNumber(total, 0) + "%";
    el.classList.toggle("is-warn", Math.round(total) !== 100);
    return total;
  }

  function update() {
    var input = readInputs();
    var result = calculate(input);
    render(result, input);
    syncMixTotal();
  }

  function setChargePreset(start, target) {
    var s = qs("start-pct");
    var t = qs("target-pct");
    if (s) s.value = String(start);
    if (t) t.value = String(target);
    var buttons = document.querySelectorAll("[data-charge-preset]");
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      var p = b.getAttribute("data-charge-preset");
      var active = p === start + "-" + target;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", active ? "true" : "false");
    }
    update();
  }

  function applyCarPreset() {
    var id = qs("car-preset") ? qs("car-preset").value : "custom";
    var preset = findPreset(id);
    var kwh = qs("usable-kwh");
    var mi = qs("mi-kwh");
    if (kwh) kwh.value = String(preset.usableKwh);
    if (mi) mi.value = String(preset.typicalMiKwh);
    var customHint = qs("custom-car-fields");
    /* fields stay editable for every preset */
    if (customHint) {
      customHint.hidden = false;
    }
    update();
  }

  function onCarFieldsEdited() {
    var select = qs("car-preset");
    if (!select) return;
    var preset = findPreset(select.value);
    var kwh = numVal(qs("usable-kwh"), preset.usableKwh);
    var mi = numVal(qs("mi-kwh"), preset.typicalMiKwh);
    if (
      select.value !== "custom" &&
      (round2(kwh) !== round2(preset.usableKwh) || round2(mi) !== round2(preset.typicalMiKwh))
    ) {
      select.value = "custom";
    }
    update();
  }

  function onTariffChange() {
    var tariff = qs("tariff") ? qs("tariff").value : "standard";
    var wrap = qs("custom-rate-wrap");
    var input = qs("custom-rate");
    if (wrap) wrap.hidden = tariff !== "custom";
    if (tariff !== "custom" && input) {
      input.value = String(tariffRate(tariff, input.value));
    }
    update();
  }

  function onMixToggle() {
    var on = qs("use-mix") && qs("use-mix").checked;
    var panel = qs("mix-panel");
    if (panel) panel.hidden = !on;
    update();
  }


  function applyUrlParams() {
    if (typeof location === "undefined" || !location.search) return;
    var params = new URLSearchParams(location.search);
    var carId = params.get("car");
    var car = qs("car-preset");
    var knownCar = false;
    if (carId) {
      for (var i = 0; i < PRESETS.length; i++) {
        if (PRESETS[i].id === carId) knownCar = true;
      }
    }
    if (knownCar && car) {
      car.value = carId;
      applyCarPreset();
    }
    var kwhParam = Number(params.get("kwh"));
    var miParam = Number(params.get("mikwh"));
    var kwhEl = qs("usable-kwh");
    var miEl = qs("mi-kwh");
    if (params.get("kwh") && isFinite(kwhParam) && kwhParam >= 5 && kwhParam <= 200 && kwhEl) {
      kwhEl.value = String(kwhParam);
    }
    if (params.get("mikwh") && isFinite(miParam) && miParam >= 1 && miParam <= 10 && miEl) {
      miEl.value = String(miParam);
    }
    if ((kwhEl && params.get("kwh")) || (miEl && params.get("mikwh"))) {
      onCarFieldsEdited();
    }
    var tariffId = params.get("tariff");
    var tariff = qs("tariff");
    if (tariffId === "standard2027" && tariff && !tariff.querySelector('option[value="standard2027"]')) tariffId = "standard";
    var allowedTariff = { standard: 1, standard2027: 1, standard2026: 1, offpeak: 1, fast: 1, rapid: 1, custom: 1 };
    if (tariffId && tariff && allowedTariff[tariffId]) {
      tariff.value = tariffId;
    }
    var season = params.get("season");
    if (season === "summer" || season === "typical" || season === "winter") {
      var seasonEl = document.querySelector('input[name="season"][value="' + season + '"]');
      if (seasonEl) seasonEl.checked = true;
    }
    var charge = params.get("charge");
    if (charge && /^\d{1,3}-\d{1,3}$/.test(charge)) {
      var parts = charge.split("-");
      setChargePreset(Number(parts[0]), Number(parts[1]));
    }
    var miles = params.get("miles");
    var milesEl = qs("annual-miles");
    if (miles && milesEl) {
      var n = Number(miles);
      if (isFinite(n) && n >= 1 && n <= 100000) milesEl.value = String(n);
    }
  }

  function init() {
    if (typeof document === "undefined") return;
    if (!qs("calculator")) return;

    var car = qs("car-preset");
    if (car) car.addEventListener("change", applyCarPreset);

    ["usable-kwh", "mi-kwh"].forEach(function (id) {
      var el = qs(id);
      if (el) {
        el.addEventListener("input", onCarFieldsEdited);
        el.addEventListener("change", onCarFieldsEdited);
      }
    });

    var seasons = document.querySelectorAll('input[name="season"]');
    for (var i = 0; i < seasons.length; i++) {
      seasons[i].addEventListener("change", update);
    }

    var chargeBtns = document.querySelectorAll("[data-charge-preset]");
    for (var j = 0; j < chargeBtns.length; j++) {
      chargeBtns[j].addEventListener("click", function (ev) {
        var p = ev.currentTarget.getAttribute("data-charge-preset").split("-");
        setChargePreset(Number(p[0]), Number(p[1]));
      });
    }

    ["start-pct", "target-pct"].forEach(function (id) {
      var el = qs(id);
      if (el) {
        el.addEventListener("input", function () {
          var buttons = document.querySelectorAll("[data-charge-preset]");
          var key =
            Math.round(numVal(qs("start-pct"), 20)) +
            "-" +
            Math.round(numVal(qs("target-pct"), 80));
          for (var k = 0; k < buttons.length; k++) {
            var active = buttons[k].getAttribute("data-charge-preset") === key;
            buttons[k].classList.toggle("is-active", active);
            buttons[k].setAttribute("aria-pressed", active ? "true" : "false");
          }
          update();
        });
      }
    });

    var tariff = qs("tariff");
    if (tariff) tariff.addEventListener("change", onTariffChange);

    var customRate = qs("custom-rate");
    if (customRate) customRate.addEventListener("input", update);

    var loss = qs("loss-pct");
    if (loss) loss.addEventListener("input", update);

    var mixToggle = qs("use-mix");
    if (mixToggle) mixToggle.addEventListener("change", onMixToggle);

    ["mix-offpeak", "mix-standard", "mix-rapid"].forEach(function (id) {
      var el = qs(id);
      if (el) el.addEventListener("input", update);
    });

    ["annual-miles", "petrol-price", "petrol-mpg"].forEach(function (id) {
      var el = qs(id);
      if (el) el.addEventListener("input", update);
    });

    applyUrlParams();
    onTariffChange();
    onMixToggle();
    update();
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }

  return {
    RATES: RATES,
    PRESETS: PRESETS,
    LITRES_PER_UK_GALLON: LITRES_PER_UK_GALLON,
    SUMMER_FACTOR: SUMMER_FACTOR,
    WINTER_FACTOR: WINTER_FACTOR,
    clamp: clamp,
    round2: round2,
    round3: round3,
    formatGBP: formatGBP,
    formatPence: formatPence,
    formatKwh: formatKwh,
    formatMiles: formatMiles,
    seasonFactor: seasonFactor,
    efficiencyFor: efficiencyFor,
    batteryKwhAdded: batteryKwhAdded,
    gridKwhFromBattery: gridKwhFromBattery,
    gridKwhPerMile: gridKwhPerMile,
    chargeCostPounds: chargeCostPounds,
    pencePerMile: pencePerMile,
    petrolPencePerMile: petrolPencePerMile,
    blendedRateP: blendedRateP,
    calculate: calculate,
    workingsHtml: workingsHtml,
    tariffRate: tariffRate,
    findPreset: findPreset,
    update: update,
    init: init,
  };
});
