'use strict';
// Rebuild the static fog texture with node tools/render-mist.js.
const {writeFileSync} = require('node:fs');
const {join} = require('node:path');
const {chromium} = require('@playwright/test');

function render() {
  const canvas = document.createElement('canvas');
  canvas.width = 486;
  canvas.height = 216;
  const context = canvas.getContext('2d');
  const image = context.createImageData(canvas.width, canvas.height);

  function lattice(x, y) {
    const cell = Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801);
    return ((Math.imul(cell ^ (cell >>> 16), 0x45d9f3b) ^ (cell >>> 12)) >>> 0) / 4294967296;
  }

  function noise(x, y) {
    const left = Math.floor(x);
    const top = Math.floor(y);
    const smooth = t => t * t * (3 - 2 * t);
    const u = smooth(x - left);
    const v = smooth(y - top);
    const upper = lattice(left, top) * (1 - u) + lattice(left + 1, top) * u;
    const lower = lattice(left, top + 1) * (1 - u) + lattice(left + 1, top + 1) * u;
    return upper * (1 - v) + lower * v;
  }

  for (let row = 0; row < canvas.height; row++) {
    for (let column = 0; column < canvas.width; column++) {
      const x = column / canvas.width;
      const y = row / canvas.height;
      // Stretch the density field with the wind and bend the thinner sheets
      // around slower variations in the air.
      const flow = y + (noise(x * 4 + 13, y * 3 + 27) - .5) * .19;
      const layers = noise(x * 4.6 + 7, flow * 12.2 + 39) * .52
        + noise(x * 9.4 + 83, flow * 25 + 47) * .27
        + noise(x * 19 + 29, flow * 49 + 11) * .14
        + noise(x * 39 + 48, flow * 87 + 62) * .07;
      const pockets = noise(x * 2.8 + 56, y * 4.9 + 72);
      const density = Math.max(0, layers * .91 + pockets * .25 - .26);
      const edge = Math.sin(y * Math.PI);
      const alpha = (1 - Math.exp(-density * 2.3)) * edge;
      const pixel = (row * canvas.width + column) * 4;
      image.data[pixel] = 215;
      image.data[pixel + 1] = 226;
      image.data[pixel + 2] = 233;
      image.data[pixel + 3] = Math.round(alpha * 255);
    }
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL('image/webp', .87);
}

async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const data = await page.evaluate(render);
    if (!data.startsWith('data:image/webp;base64,')) throw new Error('WebP encoding failed');
    writeFileSync(join(__dirname, '..', 'assets', 'sky-mist.webp'), Buffer.from(data.split(',')[1], 'base64'));
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
