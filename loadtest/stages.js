#!/usr/bin/env node
// Runs run.js at increasing load and writes results/<label>.json and a
// Markdown table, so the numbers in the README can be reproduced.
//
//   node stages.js --label classifier-on --stages 10x20,25x20,50x20
const { execFileSync } = require('node:child_process');
const { mkdirSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const { values: args } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:8080' },
    label: { type: 'string', default: 'run' },
    stages: { type: 'string', default: '10x20,25x20,50x20,100x20' },
    duration: { type: 'string', default: '60' },
  },
});

const results = [];
for (const stage of args.stages.split(',')) {
  const [rooms, users] = stage.split('x').map(Number);
  process.stdout.write(`${args.label}: ${rooms} rooms x ${users} users ... `);
  const output = execFileSync(process.execPath, [
    path.join(__dirname, 'run.js'), '--json', '--url', args.url, '--rooms', String(rooms), '--users', String(users),
    '--duration', args.duration, '--ramp', String(Math.max(10, Math.ceil((rooms * users) / 100))), '--label', args.label,
  ], { encoding: 'utf8', timeout: 15 * 60 * 1000 });
  const result = JSON.parse(output.trim().split('\n').at(-1));
  results.push(result);
  console.log(`p95 message ${result.messageLatencyMs.p95} ms, delivery ${(result.deliveryRatio * 100).toFixed(2)}%`);
}

const dir = path.join(__dirname, 'results');
mkdirSync(dir, { recursive: true });
writeFileSync(path.join(dir, `${args.label}.json`), `${JSON.stringify(results, null, 2)}\n`);

const rows = results.map((r) => {
  const backendCpu = r.resources.filter((x) => x.name.startsWith('backend')).map((x) => x.cpu).join(' / ') || 'n/a';
  return `| ${r.connected}/${r.sockets} | ${r.messagesPerSecond} | ${r.deliveriesPerSecond} | ${(r.deliveryRatio * 100).toFixed(2)}% | ${r.messageLatencyMs.p50} | ${r.messageLatencyMs.p95} | ${r.messageLatencyMs.p99} | ${r.playbackLatencyMs.p95} | ${backendCpu} | ${r.unexpectedDisconnects + r.connectFailures} | ${r.generatorLoopLagMs.p99} |`;
});
const table = [
  `### ${args.label}`,
  '',
  '| Sockets | Msgs/s in | Deliveries/s out | Delivered | Msg p50 ms | Msg p95 ms | Msg p99 ms | Playback p95 ms | Backend CPU (3 instances) | Failed/dropped sockets | Generator lag p99 ms |',
  '|---|---|---|---|---|---|---|---|---|---|---|',
  ...rows,
  '',
].join('\n');
writeFileSync(path.join(dir, `${args.label}.md`), table);
console.log(`\n${table}`);
