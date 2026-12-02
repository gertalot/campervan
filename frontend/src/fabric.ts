import './fabric.css';

// Raw cut sizes for the agreed Marlo pattern, including 15 mm seam allowances.
const mainRoll = [
  { name: 'Long seat', washLength: 1750, long: 1300, short: 620, layout: 'single', colour: '#a8cad4' },
  { name: 'Wall backrest', washLength: 1500, long: 1300, short: 490, layout: 'single', colour: '#e5c38e' },
  { name: 'Cross seat', washLength: 1750, long: 1090, short: 600, layout: 'cross', colour: '#b3c5a3' },
];
const extraPiece = [
  { name: 'Sliding door backrest', washLength: 750, long: 600, short: 350, layout: 'backrest', colour: '#c9b2d0' },
];
const side = 130, zip = 160, pocketWidth = 80, pocketLength = 130;
const rollWidth = 1400, usable = 1300;
const size = (a: number, b: number) => `${a} × ${b}`;
const metres = (mm: number) => (mm / 1000).toFixed(2);

function piece(x: number, y: number, run: number, width: number, name: string, colour: string) {
  const cx = x + run / 2, cy = y + width / 2;
  const angle = run < 250 && width > 250 ? -90 : 0;
  return `<g><title>${name} · ${size(run, width)} mm</title>
    <rect x="${x}" y="${y}" width="${run}" height="${width}" fill="${colour}"/>
    <text transform="translate(${cx} ${cy}) rotate(${angle})">${name}</text></g>`;
}

function drawCover(cover: typeof mainRoll[number]) {
  let cursor = 0;
  const drawing: string[] = [];
  const { name, long, short, layout, colour } = cover;
  if (layout !== 'single') {
    const [run, width] = layout === 'cross' ? [long, short] : [short, long];
    drawing.push(piece(cursor, 0, run, width, 'Top', colour),
      piece(cursor, width, run, width, 'Bottom', colour));
    const pockets = layout === 'cross' ? mainRoll : [cover];
    pockets.forEach((owner, i) => drawing.push(piece(cursor + i * pocketLength, 2 * width,
      pocketLength, pocketWidth, 'P', owner.colour)));
    cursor += run;
  } else {
    for (const face of ['Top', 'Bottom']) {
      drawing.push(piece(cursor, 0, short, long, face, colour));
      cursor += short;
    }
  }
  drawing.push(piece(cursor, 0, side, long, 'Long side', colour));
  // Both 600 mm strips for the door backrest fit across a single row.
  if (layout !== 'backrest') cursor += side;
  drawing.push(piece(cursor, layout === 'backrest' ? long : 0, zip, long, 'Zip panel', colour));
  cursor += zip;
  drawing.push(piece(cursor, 0, side, short, 'End 1', colour),
    piece(cursor, short, side, short, 'End 2', colour));
  cursor += side;
  drawing.push(`<text class="fabric-group" x="${cursor / 2}" y="-63">${name}</text>
    <path d="M0 -30v25 M0 -18H${cursor}"/>`);
  const row = `<tr><th scope="row">${name}</th><td>${size(long, short)}</td><td>${size(long, side)}</td>
    <td>${size(short, side)}</td><td>${size(long, zip)}</td><td>${metres(cursor)} m</td></tr>`;
  return { length: cursor, svg: drawing.join(''), row };
}

function drawFabricLength(covers: typeof mainRoll, label: string) {
  const drawing: string[] = [], rows: string[] = [], cuts: number[] = [];
  const length = covers.reduce((sum, cover) => sum + cover.washLength, 0);
  let start = 0, totalPattern = 0;
  for (const cover of covers) {
    const layout = drawCover(cover);
    const margin = (cover.washLength - layout.length) / 2;
    const end = start + cover.washLength;
    const centre = (start + end) / 2;
    for (const x of [start, end - margin]) {
      drawing.push(`<rect class="fabric-margin" x="${x}" width="${margin}" height="${rollWidth}"/>`);
    }
    drawing.push(`<g transform="translate(${start + margin} 0)">${layout.svg}</g>
      <text x="${centre}" y="-260">${metres(cover.washLength)} m</text>
      <text x="${centre}" y="-172">${margin} mm each end</text>`);
    rows.push(layout.row);
    if (end < length) cuts.push(end);
    totalPattern += layout.length;
    start = end;
  }
  const cutMarks = cuts.map(x => `<g class="fabric-wash-cut">
    <path d="M${x} -28V${rollWidth + 30}"/>
    <text x="${x}" y="${rollWidth + 93}">Cut at ${metres(x)} m</text></g>`).join('');
  const svg = `<text class="fabric-group" x="${length / 2}" y="-410">${label} · ${metres(length)} m</text>
    <rect width="${length}" height="${rollWidth}" fill="#f4f1ea"/>
    <rect y="${usable}" width="${length}" height="${rollWidth - usable}" fill="#e5d6bf"/>
    ${drawing.join('')}
    <text x="${length / 2}" y="${(usable + rollWidth) / 2}">${rollWidth - usable} mm spare width</text>
    ${cutMarks}`;
  return { svg, length, totalPattern, rows, cuts };
}

export function setupFabric(panel: HTMLElement) {
  const main = drawFabricLength(mainRoll, 'Main roll');
  const extra = drawFabricLength(extraPiece, 'Extra piece');
  const gap = 280; // Drawing space between the two physical pieces.
  panel.innerHTML = `<article class="floor-sheet fabric-sheet">
    <h2>Cushion cutting layout</h2>
    <p><a href="https://www.spotlightstores.com/en-nz/p/marlo-upholstery-fabric/80458316">Spotlight Marlo</a>
      · ${rollWidth} mm nominal width · ${metres(main.length)} m main roll + ${metres(extra.length)} m extra piece</p>
    <figure>
      <div class="fabric-scroll"><svg viewBox="-145 -490 ${main.length + gap + extra.length + 225} ${rollWidth + 650}" role="img"
        aria-label="Three wash sections on the main roll and a separate piece for the sliding door backrest.">
        <path fill="none" d="M-10 0h-30v${rollWidth}h30"/>
        <text transform="translate(-92 ${rollWidth / 2}) rotate(-90)">${rollWidth} mm</text>
        ${main.svg}
        <g transform="translate(${main.length + gap} 0)">${extra.svg}</g>
      </svg></div>
      <figcaption>Measure from the <strong>same end of the ${metres(main.length)} m roll</strong>.
        Cut across the full width at ${main.cuts.map(x => metres(x) + ' m').join(' and ')}.
        Wash these three lengths separately. Wash the extra piece whole for the sliding door backrest.<br>
        Grey bands show spare fabric at each end. After drying, check for ${usable} mm of usable width.
        The fabric nap runs to the right. Cut three zip-pull pockets (P) beside the cross-seat faces.
        Cut the fourth pocket beside the sliding door backrest faces.</figcaption>
    </figure>
    <div class="fabric-scroll"><table>
      <caption><strong>Cut sizes in mm</strong> · 15 mm seam allowances included</caption>
      <thead><tr><th scope="col">Cover</th><th scope="col">Top and bottom · cut 2</th><th scope="col">Long side · cut 1</th>
        <th scope="col">Ends · cut 2</th><th scope="col">Zip panel · cut 1</th><th scope="col">Roll length</th></tr></thead>
      <tbody>${[...main.rows, ...extra.rows].join('')}</tbody><tfoot><tr><th scope="row" colspan="5">Total panel layout, before wash margins</th>
        <td>${metres(main.totalPattern + extra.totalPattern)} m</td></tr></tfoot>
    </table></div>
    <p>Cut one ${size(pocketWidth, pocketLength)} mm pocket per cover. The zip panels allow for 30 mm across the closed zip tapes.</p>
  </article>`;
}
