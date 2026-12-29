import type { Metadata } from 'next';
import { jsonLdHtml } from '@/lib/json-ld';
import { HomeCatalogPage } from '@/components/jobs/home-catalog-page';
import {
  DEFAULT_PRODUCTION_ORIGIN,
  homeCatalogMetadata,
  homePageJsonLd,
  trustedPublicOrigin,
} from '@/components/jobs/job-sharing';

export async function generateMetadata(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const searchParams = (await props.searchParams) ?? {};
  return homeCatalogMetadata(searchParams, process.env.SITE_URL);
}

export default async function HomePage(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const origin =
    trustedPublicOrigin(process.env.SITE_URL, {
      allowLocalhost: false,
      fallbackOrigin: DEFAULT_PRODUCTION_ORIGIN,
    }) ?? DEFAULT_PRODUCTION_ORIGIN;
  const schemas = homePageJsonLd(origin);
  return (
    <>
      {schemas.map((schema, index) => (
        <script
          key={index}
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: jsonLdHtml(schema),
          }}
        />
      ))}
      <HomeCatalogPage searchParams={props.searchParams} basePath="/" />
    </>
  );
}
