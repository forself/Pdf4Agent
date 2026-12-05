// Alternate pixel treatments for the PP study. All measurements use the
// same detector/recognizer. The caller supplies only page pixels and flags.
function ppPreprocess(canvas, treatment) {
  let rotation = null, removed = 0;
  const pixels = c => c.getContext('2d', {willReadFrequently:true}).getImageData(0, 0, c.width, c.height);
  const ink = (data, i) => (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) < 1800;
  function slope() {
    const w = canvas.width, h = canvas.height;
    const step = Math.max(1, Math.ceil(Math.max(w, h) / 400)), raster = pixels(canvas);
    const points = [], sw = Math.ceil(w / step), sh = Math.ceil(h / step);
    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
      if (ink(raster.data, (y * w + x) * 4)) points.push(x / step, y / step);
    }
    if (points.length < 80 || points.length > sw * sh * 0.9 || sw < 32) return 0;
    const margin = Math.ceil(sw * 0.11) + 2;
    function alignment(degrees) {
      const tangent = Math.tan(degrees * Math.PI / 180);
      const rows = new Float32Array(sh + 2 * margin);
      for (let i = 0; i < points.length; i += 2) {
        const pos = points[i+1] - tangent * (points[i] - sw / 2) + margin;
        const lo = Math.floor(pos), fraction = pos - lo;
        rows[lo] += 1 - fraction;
        rows[lo+1] += fraction;
      }
      let score = 0;
      for (let i = 2; i < rows.length; i++) score += (rows[i] - rows[i-2]) ** 2;
      return score;
    }
    // Scoring changes two rows apart smooths projection-bin aliasing.
    const original = alignment(0);
    let best = original, tilt = 0;
    for (let i = -12; i <= 12; i++) {
      if (!i) continue;
      const score = alignment(i / 2);
      if (score > best) {best = score; tilt = i / 2;}
    }
    return Math.abs(tilt) >= 1 && best > original * 1.08 ? tilt : 0;
  }
  if (treatment === 'deskew' || treatment === 'both') {
    const degrees = slope();
    if (degrees) {
      const r = -degrees * Math.PI / 180, cos = Math.cos(r), sin = Math.sin(r);
      const w = canvas.width, h = canvas.height;
      const rw = Math.ceil(Math.abs(w * cos) + Math.abs(h * sin)), rh = Math.ceil(Math.abs(w * sin) + Math.abs(h * cos));
      if (rw * rh <= 16e6) {
        const dest = new OffscreenCanvas(rw, rh), ctx = dest.getContext('2d', {willReadFrequently:true});
        ctx.fillStyle = 'white'; ctx.fillRect(0, 0, rw, rh);
        ctx.translate(rw / 2, rh / 2); ctx.rotate(r); ctx.drawImage(canvas, -w / 2, -h / 2);
        rotation = {degrees,w,h,rw,rh,cos,sin}; canvas = dest;
      }
    }
  }
  if (treatment === 'grid' || treatment === 'both') {
    const w = canvas.width, h = canvas.height, image = pixels(canvas), data = image.data;
    const mask = new Uint8Array(w * h), erase = new Uint8Array(w * h);
    let inkCount = 0;
    for (let i = 0; i < mask.length; i++) { mask[i] = Number(ink(data, i*4)); inkCount += mask[i]; }
    function scan(n, count, stride, jump) {
      const minLength = Math.max(32, Math.ceil(n * 0.52));
      const maxBand = Math.max(2, Math.min(8, Math.ceil(n / 120)));
      for (let row = 0; row < count; row++) {
        let begin = -1, last = -1, coverage = 0;
        for (let col = 0; col <= n + 1; col++) {
          const index = row * jump + col * stride;
          if (col < n && mask[index]) {
            if (begin < 0) begin = col;
            last = col; coverage++;
          } else if (begin >= 0 && (col >= n || col - last >= 3)) {
            const length = last - begin + 1;
            if (length >= minLength && coverage >= length * 0.94) {
              for (let k = begin; k <= last; k++) {
                const p = row * jump + k * stride;
                // Preserve crossings and thick ink. Remove thin ruling and
                // include pale antialiased edge pixels next to the dark core.
                let a = row, b = row;
                while (a > 0 && row-a < maxBand && mask[p-(row-a+1)*jump]) a--;
                while (b+1 < count && b-row < maxBand && mask[p+(b-row+1)*jump]) b++;
                if (b-a+1 > maxBand) continue;
                for (let z = Math.max(0,a-1); z <= Math.min(count-1,b+1); z++) erase[p+(z-row)*jump] = 1;
              }
            }
            begin = -1; coverage = 0;
          }
        }
      }
    }
    if (inkCount < w * h * 0.45) {
      scan(w, h, 1, w); scan(h, w, w, 1);
      for (let i=0;i<erase.length;i++) {
        if (!erase[i]) continue;
        const k=i*4;
        if (data[k] !== 255 || data[k+1] !== 255 || data[k+2] !== 255) removed++;
        data[k] = data[k+1] = data[k+2] = 255;
      }
      if (removed) canvas.getContext('2d').putImageData(image,0,0);
    }
  }
  return {canvas, rotation, removed};
}
