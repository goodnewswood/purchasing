/* A little side view of the rig with its load, one pill per unit, colored by
   vendor (Leo, Dec 17), in the style of the Ops app's unit truck. The cab is
   on the right; the first spot filled is the one nearest the cab. Used big on
   the truck page and small on the board. */
const INK = "#221D19", KRAFT = "#E4DCCB", TIRE = "#2b2622", HUB = "#cfc8bb";
const PW = 13, PH = 8, G = 1.5, CG = 3.5, SG = 5, PAD = 3;
const TOP = 6, DECK = 26, DT = 3.5, R = 6.5;
const WY = DECK + DT + 4.5; // wheel centers
const H = WY + R + 1.5;

const courseW = (w) => w * PW + (w - 1) * G;
const sectionW = (s) => s.courses * courseW(s.wide) + (s.courses - 1) * CG;

const COLORS = {
  allison: { truck: "#E9B92F", trailer: "#A83226" },
  semi: { truck: "#3F5A7A", trailer: "#8C7B5E" },
};

export default function RigPicture({ rig, cells = [], colorOf, labels = false, maxWidth, className = "" }) {
  const col = COLORS[rig.kind] || COLORS.semi;
  // Where each section's cells start in the fill order.
  let at = 0;
  const secs = rig.sections.map((s) => { const x = { ...s, start: at }; at += s.courses * s.wide * s.high; return x; });
  const trailer = secs.filter((s) => s.part === "trailer");
  const bed = secs.filter((s) => s.part === "truck");
  const span = (list) => list.reduce((w, s) => w + sectionW(s), 0) + Math.max(0, list.length - 1) * SG + PAD * 2;

  const parts = [];
  let x = 2;
  // Trailer, back to front, so the front section ends up nearest the truck.
  const tx0 = x, tw = trailer.length ? span(trailer) : 0;
  const placed = [];
  if (trailer.length) {
    let cx = tx0 + PAD;
    [...trailer].reverse().forEach((s) => { placed.push({ s, x: cx }); cx += sectionW(s) + SG; });
    x = tx0 + tw;
  }
  const semi = !bed.length;
  // A semi's trailer rides on the tractor; ours hangs off a tongue.
  const tongue = semi ? -16 : 10;
  const bx0 = x + tongue, bw = bed.length ? span(bed) : 0;
  if (bed.length) {
    let cx = bx0 + PAD;
    [...bed].reverse().forEach((s) => { placed.push({ s, x: cx }); cx += sectionW(s) + SG; });
  }
  const cx0 = bx0 + bw + (bed.length ? 2 : 0);
  const cabW = 26, hood = 12;
  const W = cx0 + cabW + hood + 3;

  const wheel = (cx, k) => (
    <g key={k}>
      <circle cx={cx} cy={WY} r={R} fill={TIRE} />
      <circle cx={cx} cy={WY} r={R * 0.45} fill={HUB} />
    </g>
  );

  // Trailer deck, wheels and tongue.
  if (trailer.length) {
    parts.push(<rect key="td" x={tx0} y={DECK} width={tw} height={DT} rx={1} fill={col.trailer} stroke={INK} strokeWidth={0.8} />);
    if (!semi) {
      parts.push(<rect key="tg" x={tx0 + tw - 1} y={DECK + DT - 2} width={tongue + 2} height={1.6} fill={INK} />);
      // Low rails so it reads as the red trailer.
      parts.push(<rect key="tr" x={tx0} y={DECK - 3} width={2} height={3} fill={col.trailer} stroke={INK} strokeWidth={0.5} />);
    }
    const mid = semi ? tx0 + tw * 0.14 : tx0 + tw * 0.42;
    parts.push(wheel(mid, "tw1"), wheel(mid + R * 2 + 1.5, "tw2"));
  }
  // Truck bed.
  if (bed.length) {
    parts.push(<rect key="bd" x={bx0} y={DECK} width={bw} height={DT} rx={1} fill={col.truck} stroke={INK} strokeWidth={0.8} />);
    parts.push(<rect key="hd" x={bx0 + bw - 2} y={TOP + 1} width={2.5} height={DECK - TOP - 1} fill={INK} />);
    const rw = bx0 + bw * 0.3;
    parts.push(wheel(rw, "bw1"), wheel(rw + R * 2 + 1.5, "bw2"));
  } else {
    // Tractor frame under the trailer's nose, with its drive wheels.
    parts.push(<rect key="fr" x={cx0 - 22} y={DECK + DT} width={24} height={3} fill={INK} />);
    parts.push(wheel(cx0 - 15, "dw"));
  }
  // Cab and hood.
  parts.push(
    <path key="cab" d={`M ${cx0} ${DECK + DT} L ${cx0} ${TOP + 2} Q ${cx0} ${TOP} ${cx0 + 2} ${TOP} L ${cx0 + cabW - 7} ${TOP}
      L ${cx0 + cabW} ${DECK - 10} L ${cx0 + cabW + hood - 2} ${DECK - 9} Q ${cx0 + cabW + hood} ${DECK - 9} ${cx0 + cabW + hood} ${DECK - 7}
      L ${cx0 + cabW + hood} ${DECK + DT} Z`} fill={col.truck} stroke={INK} strokeWidth={0.9} strokeLinejoin="round" />,
    <path key="win" d={`M ${cx0 + cabW - 13} ${TOP + 3} L ${cx0 + cabW - 8.5} ${TOP + 3} L ${cx0 + cabW - 3} ${DECK - 11} L ${cx0 + cabW - 13} ${DECK - 11} Z`}
      fill="#dfe8ee" stroke={INK} strokeWidth={0.6} />,
    <rect key="bmp" x={cx0 + cabW + hood - 1} y={DECK + DT - 3} width={3} height={3.5} rx={1} fill={HUB} stroke={INK} strokeWidth={0.4} />,
    <circle key="hl" cx={cx0 + cabW + hood - 1.5} cy={DECK - 5} r={1.4} fill="#fff6c8" stroke={INK} strokeWidth={0.4} />,
    wheel(cx0 + cabW + 3, "fw"),
  );
  // Our logo on the Allison's door (Leo, Dec 17). Broker trucks aren't ours, so they go without.
  if (rig.kind === "allison") parts.push(
    <circle key="lc" cx={cx0 + 9.5} cy={DECK - 4} r={6} fill="#fff" stroke={INK} strokeWidth={0.5} />,
    <image key="lg" href="/logos/gnws.png" x={cx0 + 4} y={DECK - 9.5} width={11} height={11} />,
  );

  // The pills: course 0 is nearest the cab, the bottom layer fills first.
  const pills = [];
  placed.forEach(({ s, x: sx }) => {
    const per = s.wide * s.high;
    for (let c = 0; c < s.courses; c++) {
      const ccx = sx + (s.courses - 1 - c) * (courseW(s.wide) + CG);
      for (let p = 0; p < per; p++) {
        const cell = cells[s.start + c * per + p];
        const px = ccx + (p % s.wide) * (PW + G);
        const layer = Math.floor(p / s.wide);
        const py = DECK - (layer + 1) * PH - layer * G - 0.5;
        pills.push(
          <g key={`${s.start}-${c}-${p}`}>
            <rect x={px} y={py} width={PW} height={PH} rx={3.2} fill={cell ? colorOf(cell.sid) : KRAFT}
              opacity={cell && !cell.first ? 0.55 : 1} stroke={cell ? "none" : "#cbbfa6"} strokeWidth={0.5} />
            {labels && cell?.first && cell.label && (
              <text x={px + PW / 2} y={py + PH / 2 + 2} textAnchor="middle" fontSize={5.4} fontWeight={700} fill="#fff" fontFamily="ui-monospace, monospace">{cell.label}</text>
            )}
          </g>,
        );
      }
    }
  });

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`block w-full h-auto ${className}`} style={maxWidth ? { maxWidth } : undefined} role="img" aria-label={rig.name}>
      {parts}
      {pills}
    </svg>
  );
}
