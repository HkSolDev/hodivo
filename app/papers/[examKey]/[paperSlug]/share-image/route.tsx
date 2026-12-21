import { recordShareImage } from '../../../../../components/layout/record-share-image';
import { fetchPaperDetail } from '../../../../../components/papers/papers-data';
import { paperExamIssuerLogo } from '../../../../../frontend/job-department-logo';

export const revalidate = 3600;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ examKey: string; paperSlug: string }> },
) {
  const { examKey, paperSlug } = await params;
  const detail = await fetchPaperDetail(examKey, paperSlug);
  if (!detail) return new Response(null, { status: 404 });

  const { paper } = detail;
  return recordShareImage(
    paper.title,
    paper.examName,
    paperExamIssuerLogo(paper.examKey),
  );
}
