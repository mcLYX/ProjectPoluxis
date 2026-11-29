// Vite plugin: load LC1/LMS1 raw imports with author comments stripped.
// The checked-in source files keep `#` design notes; product bundles do not.
import fs from 'node:fs';

export function formatRawTextPlugin() {
  return {
    name: 'format-raw-text',
    enforce: 'pre',
    load(id) {
      const match = /^(.*\.(?:lc1|lms1))\?raw$/.exec(id);
      if (!match) return null;
      const text = fs.readFileSync(match[1], 'utf8');
      const lines = text.split(/\r?\n/);
      const runtime = lines.filter((line, i) => i === 0 || line.charAt(0) !== '#').join('\n');
      return `export default ${JSON.stringify(runtime)};`;
    },
  };
}
