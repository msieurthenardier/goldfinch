#!/usr/bin/env node
// Local-PDF fixture generator (Mission 26 Flight 2). Writes a set of local files into one output
// directory so the local-PDF behavior steps and probes have real, awkward and hostile inputs.
// No binary is committed: everything is produced here.
//
// Usage: node make-fixtures.mjs <output-dir>
// The output directory must be OUTSIDE the repository (refused otherwise).
//
// Writes: real.pdf, fake.pdf (text with a .pdf name), report.txt, UPPER.PDF, "with space.pdf",
// "naïve-ü.pdf", folder.pdf/ (a directory), link.pdf (symlink to real.pdf), dangling.pdf (symlink
// to a missing file).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');

// Copied from tests/behavior/fixtures/web-compat/serve.mjs `buildFixturePdf` (that module starts a
// server on import, so it cannot be imported). Keep the two in step.
function buildFixturePdf() {
  const pageTexts = [
    ['GOLDFINCH FIXTURE PDF', 'PAGE ONE OF THREE'],
    ['GOLDFINCH FIXTURE PDF', 'PAGE TWO OF THREE'],
    ['GOLDFINCH FIXTURE PDF', 'PAGE THREE OF THREE'],
  ];
  // Object numbering: 1 Catalog, 2 Pages, 3..8 alternating Page/Contents, 9 Font.
  const pageObjNums = [3, 5, 7];
  const objects = [];
  objects.push({ num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' });
  objects.push({
    num: 2,
    body: `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>`,
  });
  pageTexts.forEach((lines, i) => {
    const pageNum = pageObjNums[i];
    const contentNum = pageNum + 1;
    objects.push({
      num: pageNum,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 9 0 R >> >> /Contents ${contentNum} 0 R >>`,
    });
    const stream = `BT /F1 40 Tf 60 660 Td (${lines[0]}) Tj 0 -120 Td (${lines[1]}) Tj ET`;
    objects.push({ num: contentNum, stream });
  });
  objects.push({ num: 9, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' });

  let out = '%PDF-1.4\n';
  const offsets = new Map();
  for (const obj of objects) {
    offsets.set(obj.num, out.length);
    if (obj.stream !== undefined) {
      out += `${obj.num} 0 obj\n<< /Length ${obj.stream.length} >>\nstream\n${obj.stream}\nendstream\nendobj\n`;
    } else {
      out += `${obj.num} 0 obj\n${obj.body}\nendobj\n`;
    }
  }
  const xrefStart = out.length;
  const maxNum = 9;
  out += `xref\n0 ${maxNum + 1}\n`;
  out += '0000000000 65535 f \n';
  for (let n = 1; n <= maxNum; n++) {
    out += `${String(offsets.get(n)).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${maxNum + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(out, 'ascii');
}

const outArg = process.argv[2];
if (!outArg) {
  console.error('usage: node make-fixtures.mjs <output-dir>');
  process.exit(2);
}
const out = path.resolve(outArg);
const rel = path.relative(repoRoot, out);
if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
  console.error('refusing: the output directory is inside the repository');
  process.exit(2);
}
fs.mkdirSync(out, { recursive: true });

const pdf = buildFixturePdf();
const put = (name, data) => fs.writeFileSync(path.join(out, name), data);
put('real.pdf', pdf);
put('fake.pdf', 'This is plain text, not a PDF.\n');
put('report.txt', 'Plain text report.\n');
put('UPPER.PDF', pdf);
put('with space.pdf', pdf);
put('na\u00efve-\u00fc.pdf', pdf);
fs.mkdirSync(path.join(out, 'folder.pdf'), { recursive: true });
for (const [name, target] of [
  ['link.pdf', 'real.pdf'],
  ['dangling.pdf', 'missing-target.pdf'],
]) {
  const p = path.join(out, name);
  fs.rmSync(p, { force: true });
  fs.symlinkSync(target, p);
}
console.log(`wrote fixtures to ${out}`);
