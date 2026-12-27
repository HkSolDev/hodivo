// Sends the checked Amazon products to the jobs they belong to on the site.
// Usage: node --env-file=.env publish/books_import.mjs <jobs.json> <base-url> [--dry-run]
import fs from 'node:fs';

const [file, baseUrl, flag] = process.argv.slice(2);
const read = (path) => JSON.parse(fs.readFileSync(path, 'utf8'));
const jobs = read(file);
const bundles = Array.isArray(jobs) ? jobs : jobs.bundles;
const books = read(file.replace(/\.json$/, '.study.json'));

async function publishedJobs() {
  const all = [];
  for (let page = 1; ; page += 1) {
    const response = await fetch(`${baseUrl}/api/jobs?limit=100&page=${page}`);
    if (!response.ok) throw new Error(`job list failed: ${response.status}`);
    const { data, pagination } = await response.json();
    all.push(...data);
    if (page >= pagination.totalPages) return all;
  }
}

const published = books.length ? await publishedJobs() : [];
const recommendations = [];
for (const post of bundles.flatMap((bundle) => bundle.posts)) {
  // The name must match too: an exam key can cover last year's posts as well.
  const matches = published.filter(
    (job) => job.examKey === post.examKey && job.postName === post.postName,
  );
  const own = books.filter((book) => book.examKeys.includes(post.examKey));
  if (own.length && !matches.length) {
    console.log(`books skipped, job not on the site: ${post.postName}`);
  }
  for (const job of matches) {
    own.forEach((book, position) =>
      recommendations.push({
        postId: job.id,
        title: book.title.slice(0, 200),
        asin: book.asin,
        searchQuery: book.searchQuery,
        reason: book.helpsWith.slice(0, 300),
        position,
      }),
    );
  }
}

if (flag === '--dry-run') {
  console.log(`would upload ${recommendations.length} book recommendations`);
} else if (recommendations.length) {
  const token = process.env.INGEST_TOKEN;
  if (!token) throw new Error('INGEST_TOKEN is missing');
  for (let start = 0; start < recommendations.length; start += 50) {
    const response = await fetch(
      `${baseUrl}/api/admin/import-study-resources`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          recommendations: recommendations.slice(start, start + 50),
        }),
      },
    );
    if (!response.ok) throw new Error(`book upload failed: ${response.status}`);
    const result = await response.json();
    console.log(`books saved=${result.succeeded} failed=${result.failed}`);
    if (result.failed) process.exitCode = 1;
  }
}
