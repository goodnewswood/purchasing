/* What a truck is hauled on (Leo, Dec 17). Most trucks go out with a
   broker on a 53 ft flatbed. Some Leo hauls himself on our company truck,
   the Allison, towing the red trailer:
     - the Allison's bed: 3 rows, each 2 units wide and double stacked (12)
     - the red trailer: 2 units across the front, one layer, then 4 behind
       them, 2 wide and double stacked (6)
   A rig is a list of sections, filled in order from the front. Each section
   is some courses (rows down the length), each `wide` units across and
   `high` units tall. */

// Picking this as the "broker" on a truck means we haul it ourselves.
export const OUR_TRUCK = "Our truck: the Allison";
export const isOurTruck = (t) => (t?.broker || "").trim() === OUR_TRUCK;

export function semiRig(settings) {
  const truck = settings?.truck || {};
  const courses = Number(truck.courses) || 8;
  const per = Number(truck.perCourse) || 4;
  return {
    kind: "semi",
    name: "53 ft flatbed",
    maxLbs: Number(truck.maxLbs) || 48000,
    sections: [{ part: "trailer", courses, wide: 2, high: Math.max(1, Math.round(per / 2)) }],
  };
}

export function allisonRig(settings) {
  const a = settings?.allison || {};
  return {
    kind: "allison",
    name: "The Allison + red trailer",
    // Not known yet, so it isn't checked until it's set in Settings.
    maxLbs: Number(a.maxLbs) || 0,
    perMile: Number(a.perMile) || 0,
    sections: [
      { part: "truck", courses: 3, wide: 2, high: 2 },
      { part: "trailer", courses: 1, wide: 2, high: 1 },
      { part: "trailer", courses: 1, wide: 2, high: 2 },
    ],
  };
}

export function rigFor(t, settings) {
  const rig = isOurTruck(t) ? allisonRig(settings) : semiRig(settings);
  return { ...rig, spots: rig.sections.reduce((s, x) => s + x.courses * x.wide * x.high, 0) };
}

// Deck space per unit. Long material covers that many courses in a row.
export const spanOf = (r) => Math.max(1, Math.round(Number(r.spotsPerUnit) || 1));

/* Fill the rig in pickup order, front first, bottom layer before the top.
   Each unit takes the first place with room for its whole length inside one
   section. Returns one cell per spot, in section, course, position order,
   and how many spots didn't fit. order: [{ id }], live: picks. */
export function placeOnRig(order, live, rig) {
  const cells = Array(rig.spots).fill(null);
  let overflow = 0;
  order.forEach((s) => live.filter((r) => r.supplierId === s.id).forEach((r) => {
    const len = spanOf(r);
    for (let u = 0; u < Math.ceil(Number(r.units) || 0); u++) {
      let start = 0, spot = null;
      for (const sec of rig.sections) {
        const per = sec.wide * sec.high;
        for (let c = 0; c + len <= sec.courses && !spot; c++) {
          for (let p = 0; p < per && !spot; p++) {
            if (Array.from({ length: len }, (_, k) => cells[start + (c + k) * per + p]).every((x) => !x)) spot = { start, per, c, p };
          }
        }
        if (spot) break;
        start += sec.courses * per;
      }
      if (!spot) { overflow += len; continue; }
      for (let k = 0; k < len; k++) cells[spot.start + (spot.c + k) * spot.per + spot.p] = { sid: s.id, label: r.size, first: k === 0 };
    }
  }));
  return { cells, overflow };
}

/* Our own trip (Leo hauling): miles, fuel and anything else it cost, in one
   pur_settings row per truck, "trip:<truck id>". No driver rate: Leo's time
   isn't counted (Leo, Dec 17). The total becomes the truck's freight. */
export const TRIP_PREFIX = "trip:";
export const tripFor = (settings, id) => settings?.[TRIP_PREFIX + id] || {};
export const tripMiles = (trip) => {
  const a = Number(trip.startMiles), b = Number(trip.endMiles);
  return trip.startMiles != null && trip.endMiles != null && b > a ? b - a : 0;
};
export function tripTotal(trip, rig) {
  const fuel = (trip.fuel || []).reduce((s, f) => s + (Number(f.amount) || 0), 0);
  const other = (trip.other || []).reduce((s, f) => s + (Number(f.amount) || 0), 0);
  const wear = tripMiles(trip) * (rig?.perMile || 0);
  return { fuel, other, wear, total: Math.round((fuel + other + wear) * 100) / 100 };
}
