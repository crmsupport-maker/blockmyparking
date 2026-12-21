import { BookingQueuePage } from '@/components/features/BookingQueue';

export default function AdminBookingsPage() {
  return (
    <BookingQueuePage
      eyebrow="Admin console"
      title="Booking requests"
      description="Review every parking request, approve or reject decisions, reassign bays, revoke allocations, mark handovers and re-generate allotment letters. Every action is recorded in the audit log."
    />
  );
}
