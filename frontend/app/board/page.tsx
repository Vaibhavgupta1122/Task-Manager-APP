'use client';

import ProtectedRoute from '@/components/ProtectedRoute';
import KanbanBoard from '@/components/KanbanBoard';

export const dynamic = 'force-dynamic';

export default function BoardPage() {
  return (
    <ProtectedRoute>
      <KanbanBoard />
    </ProtectedRoute>
  );
}

