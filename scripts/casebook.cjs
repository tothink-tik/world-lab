'use strict';
// Generate default, reproducible case evidence without reading any player data.
const fs = require('node:fs'),
  path = require('node:path');
const C = require('../src/casebook.js'),
  R = require('../src/reality.js'),
  { serialize } = require('../src/research-csv.js');
const root = path.resolve(process.argv[2] || 'examples');
fs.mkdirSync(root, { recursive: true });
const files = {
  'cases.md': R.fullReport(),
  'holdout.csv': serialize(C.csvRows('A01')),
  'scan.csv': serialize(C.csvRows('X01')),
  'results.json':
    JSON.stringify(
      {
        version: C.version,
        examples: C.list.map((c) => ({
          id: c.id,
          title: c.title,
          type: c.kind,
          parameter: c.control.name,
          inputUnit: c.control.unit,
          metric: c.metric,
          unit: c.unit,
          source: c.refs.map((k) => C.sources[k]),
          result: C.solve(c.id),
          reality: R.example(c.id),
          levels: R.steps(R.example(c.id)),
        })),
        holdout: C.holdout(),
        scan: C.grid(),
      },
      null,
      2,
    ) + '\n',
};
for (const [file, data] of Object.entries(files)) {
  const name = 'World-Lab-v0.5-' + file;
  fs.writeFileSync(path.join(root, name), data, 'utf8');
  console.log(name, Buffer.byteLength(data));
}
