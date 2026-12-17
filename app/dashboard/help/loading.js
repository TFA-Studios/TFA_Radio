import DashboardSkeleton from '../../../components/DashboardSkeleton';

// Shown while this page loads, so a refresh never flashes another page's layout.
export default function Loading() {
  return <DashboardSkeleton title={'Help & uitleg'} kind="text" />;
}
