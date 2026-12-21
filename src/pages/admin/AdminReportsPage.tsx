import { ReportsView } from '@/components/features/ReportsView';

export default function AdminReportsPage() {
  return (
    <ReportsView
      scope="admin"
      eyebrow="Admin console"
      title="Reports"
      description="Operational KPIs, parking availability, request pipeline and downloadable workbooks for inventory, bookings and customers."
    />
  );
}
