'use client';

import { useState } from 'react';
import { Bell } from 'lucide-react';

export default function NotificationBell() {
  const [hasNotifications, setHasNotifications] = useState(false);

  return (
    <button className="notification-bell" aria-label="Notifications">
      <Bell size={20} />
      {hasNotifications && <span className="notification-badge" />}
    </button>
  );
}

