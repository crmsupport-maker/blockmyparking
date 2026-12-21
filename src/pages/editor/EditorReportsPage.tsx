import { Lock } from 'lucide-react';
import { ReportsView } from '@/components/features/ReportsView';
import { EmptyState } from '@/components/ui/primitives';
import { useSettings } from '@/hooks/useAdminData';

export default function EditorReportsPage() {
  const { settings, loaded } = useSettings(true);

  if (!loaded) {
    return (
      <div className="card flex items-center justify-center gap-3 p-12 text-sm text-ink-400">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" aria-hidden />
        Checking report access…
      </div>
    );
  }

  if (!settings.permissions.editorCanViewReports) {
    return (
      <div className="mx-auto max-w-xl py-8">
        <EmptyState
          icon={<Lock className="h-5.5 w-5.5" />}
          title="Reports are disabled for Editors"
          description="A Developer can switch on report access for Editors under System settings → Editor permissions. In the meantime you can keep working from the booking queue, inventory and customers screens."
        />
      </div>
    );
  }

  return (
    <ReportsView
      scope="editor"
      eyebrow="Editor workspace"
      title="Reports"
      description="Live operational insights across parking inventory and requests. Exporting workbooks stays with Admins and Developers."
    />
  );
}
