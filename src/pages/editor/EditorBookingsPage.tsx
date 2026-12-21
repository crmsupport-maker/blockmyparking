import { BookingQueuePage } from '@/components/features/BookingQueue';

export default function EditorBookingsPage() {
  return (
    <BookingQueuePage
      eyebrow="Editor workspace"
      title="Booking requests"
      description="Incoming resident parking requests. Open a request to review it and add notes for the Admin team. Approving, rejecting, cancelling, reassigning and revoking allocations stay with Admins and Developers."
    />
  );
}
