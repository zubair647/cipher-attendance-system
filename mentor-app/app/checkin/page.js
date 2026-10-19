import { getSession } from '../../lib/session';
import CameraCapture from '../../components/CameraCapture';

export const dynamic = 'force-dynamic';

export default function CheckInPage({ searchParams }) {
  const session = getSession();
  const raw = searchParams?.expected;
  const expectedClasses = raw != null && raw !== '' && !isNaN(Number(raw)) ? Number(raw) : null;
  return <CameraCapture mode="checkin" universityCode={session?.university} expectedClasses={expectedClasses} />;
}
