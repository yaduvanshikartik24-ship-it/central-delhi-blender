// Resample the mapped Inner Circle carriageway around Central Park by arc
// length. The repeated final point doubles as the finish line. This works
// before the scene builds, when the roads and collision grids are still empty.
function innerCircleRoute() {
  const gates = 18;
  const centre = [666.25, -2129];
  const start = [562.35, -2199.60]; // northwest approach to the colonnades
  let best = [], error = Infinity;
  for (let r = 0; r < rend.length-1; ++r) {
    if (rw[r] < 80 || rend[r+1]-rend[r] < 24) continue;
    const line = ringPoints(rxy, rend, r, false);
    if (line.length < 24 || line[0][0] !== line.at(-1)[0] || line[0][1] !== line.at(-1)[1]) continue;
    // Select by location and shape, independent of the order of OSM ways.
    const err = Math.max(...line.map(([x,z]) =>
      Math.abs(Math.hypot(x-centre[0],z-centre[1])-125)));
    if (err > 12 || err >= error) continue;
    const area = signedArea(line);
    if (Math.abs(area) < 40000) continue;
    if (area < 0) line.reverse(); // clockwise in east/south coordinates

    const lengths = [0];
    let nearest = Infinity, offset = 0;
    for (let i=1; i<line.length; ++i) {
      const [x,z] = line[i-1], dx = line[i][0]-x, dz = line[i][1]-z;
      const length = Math.hypot(dx,dz);
      const t = Math.max(0,Math.min(1,((start[0]-x)*dx+(start[1]-z)*dz)/(length*length)));
      const d = Math.hypot(x+t*dx-start[0],z+t*dz-start[1]);
      if (d < nearest) {
        nearest = d;
        offset = lengths[i-1]+length*t;
      }
      lengths.push(lengths[i-1]+length);
    }
    const lap = lengths.at(-1);
    if (lap < 740 || lap > 840) continue;
    best = Array.from({length:gates}, (_,i)=>{
      const target = (offset+lap*i/gates)%lap;
      const j = lengths.findIndex(s=>s>target);
      const t = (target-lengths[j-1])/(lengths[j]-lengths[j-1]);
      return line[j-1].map((v,k)=>v+t*(line[j][k]-v));
    });
    best.push(best[0].slice());
    error = err;
  }
  return best;
}
