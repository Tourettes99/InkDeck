import { copyFileSync, mkdirSync } from 'node:fs';
const vendor = new URL('../plugins/voxel-forest-weather/vendor/', import.meta.url);
mkdirSync(vendor, { recursive: true });
for (const name of ['three.module.js', 'three.core.js', 'LICENSE']) {
  const relative = name === 'LICENSE' ? name : 'build/' + name;
  copyFileSync(new URL('../server/node_modules/three/' + relative, import.meta.url), new URL(name, vendor));
}
