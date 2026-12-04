# Import previous-year papers

Use the existing paper import CLI for official question-paper and answer-key PDFs.

```sh
node --import tsx --env-file=.env scripts/import-papers.mjs papers.json --dry-run
node --import tsx --env-file=.env scripts/import-papers.mjs papers.json --http https://api.hodivo.app
```

Use stable `examKey` and `slug` values. Supply official PDF links in
`questionPaperOfficialUrl` and `answerKeyOfficialUrl` when available.
For recruitment research JSON, use `papers: []` when there are no verified
papers. Job and paper imports currently run as separate commands.

For new PDFs, the CLI compares its normal compression with a lossless qpdf
pass and keeps the smaller valid, linearized PDF with the same page count.
The upload log shows original and stored bytes. For a known scan, set
`optimizeQuestionPaperScan: true` or `optimizeAnswerKeyScan: true` on its paper
entry to also try a 150 DPI Ghostscript pass. The scan candidate must preserve
page count and extracted text. Review fine print, equations and diagrams before
publishing an aggressively compressed scan.

An existing R2 URL is reused as-is. A matching official-source hash also skips
compression and upload. When deliberately replacing an existing file, stage it
under a versioned R2 key, update the existing paper slug through the import API,
and verify the public page and PDF byte-range download before removing the
superseded object.
