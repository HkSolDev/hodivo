import type { Metadata } from 'next';
import { HomeCatalogPage } from '@/components/jobs/home-catalog-page';
import { homeCatalogMetadata } from '@/components/jobs/job-sharing';

export async function generateMetadata(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const searchParams = (await props.searchParams) ?? {};
  return homeCatalogMetadata(searchParams, process.env.SITE_URL);
}

export default async function HomePage(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <HomeCatalogPage searchParams={props.searchParams} basePath="/" />;
}
