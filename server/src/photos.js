import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';

// Keep originals outside the public plugin-assets route.
export function photoUrl(filename, number = 0) {
  const file = path.join(DATA_DIR, 'photos', filename);
  if (fs.existsSync(file)) return 'data:image/jpeg;base64,' + fs.readFileSync(file).toString('base64');
  const label = number ? String(number).padStart(2, '0') : 'Add data/photos/christmas.jpg';
  const x = 170 + (number * 89) % 450;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480">
    <rect width="800" height="480" fill="#ddd"/>
    <circle cx="${x}" cy="145" r="95" fill="white"/>
    <path d="M0 310L190 140L500 400L680 230L800 320V480H0Z" fill="#999"/>
    <path d="M0 370L270 250L390 350L600 175L800 350V480H0Z" fill="#444"/>
    <text x="400" y="407" text-anchor="middle" fill="white" font-family="sans-serif" font-size="${number ? 120 : 37}">${label}</text>
  </svg>`;
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}
