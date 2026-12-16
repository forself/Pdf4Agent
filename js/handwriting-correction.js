/* Traditional Chinese PP correction. The file:// edition serializes this
   function into its worker. Keep its dependencies inside the function. */
async function createHandwritingCorrection(encoded, characters) {
  'use strict';
  const expectedSHA256 = '54a2907f00b223a3b173628c80695d24c6dac0b801cf2e4fa771ccd4cd90e2f6';
  const compressed = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  const digest = await crypto.subtle.digest('SHA-256', compressed);
  const hex = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
  if (hex !== expectedSHA256) throw Error('Incorrect correction dictionary');
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip'));
  const data = await new Response(stream).json();
  const variants = new Map(data.variants);
  const pairs = new Map(data.pairs);
  const givenLeft = new Map(), givenRight = new Map(), vocabulary = new Set();
  for (const [pair, count] of pairs) {
    const [left, right] = pair;
    givenLeft.set(left, (givenLeft.get(left) || 0) + count);
    givenRight.set(right, (givenRight.get(right) || 0) + count);
    vocabulary.add(left);
    vocabulary.add(right);
  }

  const han = /^\p{Script=Han}$/u;
  const traditional = characters.map(c => variants.get(c) ?? c);
  function choices(labels, row, best) {
    const original = characters[best];
    if (!han.test(original)) return [{char:original, score:0}];
    const base = traditional[best];
    if (labels[row + best] >= 0.97) return [{char:base, score:0}];

    // Keep the 16 strongest nonblank labels at each emitted CTC peak.
    // Ties preserve the detector's class order. Pool alternate spellings
    // only after ranking so the scores match the original PP candidates.
    const top = [];
    for (let i = 1; i < characters.length; i++) {
      const probability = labels[row + i];
      if (top.length === 16 && probability <= labels[row + top[15]]) continue;
      let j = top.length;
      while (j && probability > labels[row + top[j - 1]]) j--;
      top.splice(j, 0, i);
      if (top.length > 16) top.pop();
    }
    const pooled = new Map();
    for (const index of top) {
      if (!han.test(characters[index])) continue;
      const char = traditional[index];
      pooled.set(char, (pooled.get(char) || 0) + labels[row + index]);
    }
    const primary = pooled.get(base);
    const states = [{char:base, score:Math.log(primary)}];
    if (primary >= 0.97) return states;
    for (const [char, probability] of pooled) {
      if (char !== base && probability >= 0.005) {
        states.push({char, score:Math.log(probability) - 0.5});
      }
    }
    return states;
  }

  // Mix each directional probability with a uniform prior and omit the
  // common constant for equal-length paths. Favor the following character.
  function transition(left, right) {
    const count = pairs.get(left + right);
    if (!count) return 0;
    const reverse = Math.log1p(vocabulary.size * count / givenRight.get(right));
    const forward = Math.log1p(vocabulary.size * count / givenLeft.get(left));
    return 0.75 * reverse + 0.25 * forward;
  }

  function decode(layers) {
    // Viterbi over a single detected line. Neighboring lines and fields
    // never influence one another, and no characters are inserted or lost.
    let suffix = [{char:'', score:0}];
    for (let i = layers.length - 1; i >= 0; i--) {
      for (const node of layers[i]) {
        let best = -Infinity;
        for (const next of suffix) {
          const score = next.score + 0.5 * transition(node.char, next.char);
          if (score > best) {
            best = score;
            node.next = next;
          }
        }
        node.score += best;
      }
      suffix = layers[i];
    }
    let text = '';
    let node = suffix.reduce((a,b) => a.score >= b.score ? a : b);
    for (; node; node = node.next) text += node.char;
    return text.trim();
  }
  return {choices, decode};
}
