import type { Metadata } from 'next';
import { HomeCatalogPage } from '@/components/jobs/home-catalog-page';
import {
  jobsArchiveMetadata,
  parseArchivePageParam,
} from '@/components/jobs/jobs-archive-view';

export async function generateMetadata(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const page = parseArchivePageParam((await props.searchParams) ?? {});
  return jobsArchiveMetadata('open', page, process.env.SITE_URL);
}

export default async function JobsDirectoryPage(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <HomeCatalogPage searchParams={props.searchParams} basePath="/jobs" />;
}
