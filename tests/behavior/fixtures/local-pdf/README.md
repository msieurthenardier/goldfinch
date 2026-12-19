# local-pdf fixtures

`make-fixtures.mjs <output-dir>` writes the local files the local-PDF behavior steps use: `real.pdf`
(the three-page fixture PDF), `fake.pdf` (text with a `.pdf` name), `report.txt`, `UPPER.PDF`,
`with space.pdf`, `naïve-ü.pdf`, `folder.pdf/` (a directory), `link.pdf` (symlink to `real.pdf`)
and `dangling.pdf` (symlink to a missing file). The output directory must be outside the repo.
No binary is committed.
