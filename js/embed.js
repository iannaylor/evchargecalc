/* EV Charge Calc embeddable calculator. Uses calculator.js (EVCalc) for every formula. */
(function () {
  "use strict";
  var C = window.EVCalc;
  var cars = window.EV_EMBED_CARS || [];
  if (!C) return;
  function $(id) { return document.getElementById(id); }
  var carSel = $("e-car"), kwh = $("e-kwh"), mi = $("e-mi"), tariff = $("e-tariff"), range = $("e-range");
  var RATES = { offpeak: C.RATES.offPeakP, standard: C.RATES.standardP, standard2027: C.RATES.standardJan2027P, standard2026: C.RATES.standardPrevQ42026P, fast: C.RATES.publicFastP, rapid: C.RATES.publicRapidP };
  cars.forEach(function (c) {
    var o = document.createElement("option");
    o.value = c.id; o.textContent = c.name;
    carSel.appendChild(o);
  });
  var custom = document.createElement("option");
  custom.value = "custom"; custom.textContent = "Other (enter below)";
  carSel.appendChild(custom);
  function find(id) { for (var i = 0; i < cars.length; i++) if (cars[i].id === id) return cars[i]; return null; }
  function applyCar() {
    var c = find(carSel.value);
    if (c) { kwh.value = String(c.kwh); mi.value = String(c.mi); }
    update();
  }
  function num(el, d) { var n = Number(el.value); return isFinite(n) && n > 0 ? n : d; }
  function update() {
    var k = num(kwh, 60), m = num(mi, 3.5);
    var parts = range.value.split("-");
    var from = Number(parts[0]), to = Number(parts[1]);
    var rate = RATES[tariff.value];
    var grid = C.gridKwhFromBattery(k * (to - from) / 100, 10);
    var cost = C.chargeCostPounds(grid, rate);
    var ppm = C.pencePerMile(m, 10, rate);
    var petrol = C.petrolPencePerMile(C.RATES.petrolPPerLitre, C.RATES.petrolMpg);
    var diff = ((ppm - petrol) / petrol) * 100;
    $("o-cost").textContent = C.formatGBP(cost);
    $("o-kwh").textContent = C.formatKwh(grid) + " drawn from the grid at " + rate + "p/kWh";
    $("o-ppm").textContent = C.formatPence(ppm) + " a mile";
    $("o-petrol").textContent = "Petrol (45 mpg): " + C.formatPence(petrol) + " a mile";
    $("o-diff").textContent = Math.abs(diff) < 0.05 ? "level with petrol" : (diff < 0 ? Math.abs(diff).toFixed(1) + "% below petrol" : diff.toFixed(1) + "% above petrol");
  }
  carSel.addEventListener("change", applyCar);
  [kwh, mi].forEach(function (el) { el.addEventListener("input", function () { carSel.value = "custom"; update(); }); });
  tariff.addEventListener("change", update);
  range.addEventListener("change", update);
  var p = new URLSearchParams(location.search);
  if (p.get("tariff") && RATES[p.get("tariff")]) {
    var requested = p.get("tariff");
    tariff.value = requested === "standard2027" ? "standard" : requested;
  }
  if (p.get("charge") && range.querySelector('option[value="' + p.get("charge") + '"]')) range.value = p.get("charge");
  carSel.value = p.get("car") && find(p.get("car")) ? p.get("car") : (cars.length ? cars[0].id : "custom");
  applyCar();
})();
