import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const name = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
}

// Generate a deterministic 256 x 256 PNG identicon without external services.
export function createAvatarImage(seed: string): Buffer {
  const hash = createHash('sha256').update(seed).digest();
  const size = 256;
  const cellSize = 36;
  const margin = 38;
  const stride = 1 + size * 3;
  const pixels = Buffer.alloc(size * stride);
  const foreground = [hash[0] % 160, hash[1] % 160, hash[2] % 160];
  const background = [242, 245, 250];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const col = Math.floor((x - margin) / cellSize);
      const row = Math.floor((y - margin) / cellSize);
      const filled =
        col >= 0 &&
        col < 5 &&
        row >= 0 &&
        row < 5 &&
        (hash[3 + row * 3 + Math.min(col, 4 - col)] & 1) === 1;
      const color = filled ? foreground : background;
      const offset = y * stride + 1 + x * 3;
      pixels[offset] = color[0];
      pixels[offset + 1] = color[1];
      pixels[offset + 2] = color[2];
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // Eight bits per channel.
  header[9] = 2; // RGB, no alpha.

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
