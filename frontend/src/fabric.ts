import './fabric.css';

// Raw cut sizes for the agreed Marlo pattern, including 15 mm seam allowances.
const covers = [
  { name: 'Long seat', long: 1300, short: 620, pairedFaces: false, colour: '#a8cad4' },
  { name: 'Wall backrest', long: 1300, short: 490, pairedFaces: false, colour: '#e5c38e' },
  { name: 'Cross seat', long: 1090, short: 600, pairedFaces: true, colour: '#b3c5a3' },
];
const side = 130, zip = 160, pocketWidth = 80, pocketLength = 130;
const roll = 5000, rollWidth = 1400, usable = 1300;
const size = (a: number, b: number) => `${a} × ${b}`;
const metres = (mm: number) => (mm / 1000).toFixed(2);

function piece(x: number, y: number, run: number, width: number, name: string, colour: string) {
  const cx = x + run / 2, cy = y + width / 2;
  const angle = run < 250 && width > 250 ? -90 : 0;
  return `<g><title>${name} · ${size(run, width)} mm</title>
    <rect x="${x}" y="${y}" width="${run}" height="${width}" fill="${colour}"/>
    <text transform="translate(${cx} ${cy}) rotate(${angle})">${name}</text></g>`;
}

export function setupFabric(panel: HTMLElement) {
  let cursor = 0;
  const drawing: string[] = [], rows: string[] = [];
  for (const cover of covers) {
    const { name, long, short, pairedFaces, colour } = cover;
    const start = cursor;
    if (pairedFaces) {
      drawing.push(piece(cursor, 0, long, short, 'Top', colour),
        piece(cursor, short, long, short, 'Bottom', colour));
      covers.forEach((owner, i) => drawing.push(piece(cursor + i * pocketLength, 2 * short,
        pocketLength, pocketWidth, 'P', owner.colour)));
      cursor += long;
    } else {
      for (const face of ['Top', 'Bottom']) {
        drawing.push(piece(cursor, 0, short, long, face, colour));
        cursor += short;
      }
    }
    drawing.push(piece(cursor, 0, side, long, 'Long side', colour));
    cursor += side;
    drawing.push(piece(cursor, 0, zip, long, 'Zip panel', colour));
    cursor += zip;
    drawing.push(piece(cursor, 0, side, short, 'End 1', colour),
      piece(cursor, short, side, short, 'End 2', colour));
    cursor += side;
    drawing.push(`<text class="fabric-group" x="${(start + cursor) / 2}" y="-63">${name}</text>
      <path d="M${start} -30v25 M${start} -18H${cursor}"/>`);
    rows.push(`<tr><th scope="row">${name}</th><td>${size(long, short)}</td><td>${size(long, side)}</td>
      <td>${size(short, side)}</td><td>${size(long, zip)}</td><td>${metres(cursor - start)} m</td></tr>`);
  }

  panel.innerHTML = `<article class="floor-sheet fabric-sheet">
    <h2>Cushion cutting layout</h2>
    <p><a href="https://www.spotlightstores.com/en-nz/p/marlo-upholstery-fabric/80458316">Spotlight Marlo</a>
      · ${rollWidth} mm nominal width · 5.00 m purchase</p>
    <figure>
      <div class="fabric-scroll"><svg viewBox="-145 -125 ${roll + 155} ${rollWidth + 155}" role="img"
        aria-label="A ${rollWidth} mm roll with a ${rollWidth - usable} mm strip below the ${usable} mm cuts. Cut sizes follow in the table.">
        <rect width="${roll}" height="${rollWidth}" fill="#f4f1ea"/>
        <path fill="none" d="M-10 0h-30v${rollWidth}h30"/>
        <text transform="translate(-92 ${rollWidth / 2}) rotate(-90)">${rollWidth} mm</text>
        ${drawing.join('')}
        <rect x="0" y="${usable}" width="${cursor}" height="${rollWidth - usable}" fill="#e5d6bf"/>
        <text x="${cursor / 2}" y="${(usable + rollWidth) / 2}">${rollWidth - usable} mm unused width</text>
        <text x="${(cursor + roll) / 2}" y="${rollWidth / 2 - 32}">Spare</text>
        <text x="${(cursor + roll) / 2}" y="${rollWidth / 2 + 48}">${roll - cursor} mm</text>
      </svg></div>
      <figcaption><strong>Roll length and fabric nap →</strong> The shaded strip shows the spare width along one edge.
        After washing, check that ${usable} mm remains between the woven edges.
        Place the two cross-seat faces side by side. Cut the three zip-pull pockets (P) beside them.</figcaption>
    </figure>
    <div class="fabric-scroll"><table>
      <caption><strong>Cut sizes in mm</strong> · 15 mm seam allowances included</caption>
      <thead><tr><th scope="col">Cover</th><th scope="col">Top and bottom · cut 2</th><th scope="col">Long side · cut 1</th>
        <th scope="col">Ends · cut 2</th><th scope="col">Zip panel · cut 1</th><th scope="col">Roll length</th></tr></thead>
      <tbody>${rows.join('')}</tbody><tfoot><tr><th scope="row" colspan="5">Total fabric for the covers</th>
        <td>${metres(cursor)} m</td></tr></tfoot>
    </table></div>
    <p>Cut one ${size(pocketWidth, pocketLength)} mm pocket per cover. The zip panels allow for 30 mm across the closed zip tapes.</p>
  </article>`;
}
