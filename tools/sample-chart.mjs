import { crc32, deflateSync } from 'node:zlib';

function pngChunk(type, data) {
  const payload = Buffer.concat([Buffer.from(type), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(payload));
  return Buffer.concat([length, payload, crc]);
}

// Rasterize the mockup's two series into the PNG referenced by its Markdown preview.
export function fromMockupChart(source) {
  const chart = /img:\(\)=>`[^\n]*?<svg viewBox="0 0 (\d+) (\d+)"(.*?)<\/svg>/.exec(source);
  if (!chart) throw new Error('Missing mockup chart.');
  const [, chartWidth, chartHeight, markup] = chart;
  const width = Number(chartWidth);
  const height = Number(chartHeight);
  const stride = 1 + width * 3;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) pixels.fill(Buffer.from([26, 31, 41]), y * stride + 1, (y + 1) * stride);

  function line(x, y, endX, endY, color) {
    const steps = Math.max(Math.abs(endX - x), Math.abs(endY - y), 1);
    for (let i = 0; i <= steps; i++) {
      const column = Math.round(x + (endX - x) * i / steps);
      const row = Math.round(y + (endY - y) * i / steps);
      pixels.set(color, row * stride + 1 + column * 3);
    }
  }

  const series = [...markup.matchAll(/140-\[([\d,]+)\]\[i\]\*3/g)];
  if (series.length !== 2) throw new Error('Unexpected mockup chart series.');
  for (const y of [30, 65, 100, 135]) line(36, y, 466, y, [65, 75, 94]);
  const colors = [[90, 169, 255], [79, 195, 161]];
  series.forEach(([, values], index) => {
    const heights = values.split(',').map(value => 140 - Number(value) * 3);
    for (let i = 1; i < heights.length; i++) {
      line(44 + (i - 1) * 38, heights[i - 1], 44 + i * 38, heights[i], colors[index]);
    }
  });

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'), pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(pixels)), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
