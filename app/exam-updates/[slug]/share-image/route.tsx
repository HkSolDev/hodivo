import { fetchExamUpdateDetail } from '../../../../components/exam-updates/exam-updates-data';
import { recordShareImage } from '../../../../components/layout/record-share-image';
import { recruitmentIssuerLogo } from '../../../../frontend/job-department-logo';

export const revalidate = 3600;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const update = await fetchExamUpdateDetail(slug);
  if (!update) {
    return new Response(null, { status: update === null ? 404 : 503 });
  }

  return recordShareImage(
    update.title,
    update.recruitment.title,
    recruitmentIssuerLogo(update.recruitment.issuerKey),
  );
}
