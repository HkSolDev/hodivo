import { prisma } from '../src/db.js';
import { buildJobSlug } from '../src/lib/job-slug.js';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const posts = await prisma.post.findMany({
    where: { slug: null },
    select: {
      id: true,
      postName: true,
      officialPostedDate: true,
      applicationLastDate: true,
      publishedAt: true,
    },
    orderBy: { id: 'asc' },
  });

  console.log(`Found ${posts.length} posts with null slug.`);
  if (posts.length === 0) return;

  let updated = 0;
  for (const post of posts) {
    const slug = buildJobSlug(post);
    if (dryRun) {
      if (updated < 10) console.log(`[dry-run] ${post.id} -> ${slug}`);
      updated += 1;
      continue;
    }
    await prisma.post.update({
      where: { id: post.id },
      data: { slug },
    });
    updated += 1;
  }

  console.log(
    dryRun
      ? `Dry-run complete: ${updated} slugs previewed.`
      : `Backfill complete: ${updated} posts updated with slugs.`,
  );
}

main()
  .catch((err) => {
    console.error('Slug backfill failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
