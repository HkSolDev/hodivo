import { recordShareImage } from '../../../../components/layout/record-share-image';
import { fetchJobDetail } from '../job-detail-data';
import { jobDisplayName } from '../../../../components/jobs/job-sharing';

export const revalidate = 3600;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const result = await fetchJobDetail(id);
  if (result.status !== 'ok') {
    return new Response(null, {
      status: result.status === 'not_found' ? 404 : 503,
    });
  }

  const job = result.job;
  const department = job.reviewedDetails?.recruiting_body || job.organization;
  return recordShareImage(
    jobDisplayName(job),
    department,
    job.departmentLogoPath,
  );
}
