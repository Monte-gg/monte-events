import React, { useMemo, useState } from 'react';
import { Bell, Check, Sparkles } from 'lucide-react';
import { EventRoomTab, NotificationItem } from '../types';
import { NotificationPermissionState } from '../lib/notifications';
import { ThemeToggle } from './ThemeToggle';

interface NotificationsPageProps {
  notifications: NotificationItem[];
  notifPermission?: NotificationPermissionState;
  onEnableNotifications?: () => Promise<void>;
  onMarkNotificationsRead: () => void;
  onOpenEvent: (eventId: string, tab?: EventRoomTab) => void;
}

export const NotificationsPage: React.FC<NotificationsPageProps> = ({
  notifications,
  notifPermission = 'prompt',
  onEnableNotifications,
  onMarkNotificationsRead,
  onOpenEvent,
}) => {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const visibleNotifications = useMemo(() => {
    if (filter === 'unread') return notifications.filter((n) => !n.read);
    return notifications;
  }, [notifications, filter]);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 space-y-5 animate-slide-up">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#0A1E5C] dark:text-white flex items-center gap-2">
            <Bell className="h-6 w-6 text-[#1A6BFF] dark:text-[#2B7FFF]" />
            Notifications
          </h1>
          <p className="text-xs sm:text-sm text-[#0A1E5C]/65 dark:text-white/65 mt-0.5">
            Payments, chats, room invites, posted media, and app updates all in one place.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkNotificationsRead}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1A6BFF] hover:bg-[#2B7FFF] px-3.5 py-2 text-xs font-extrabold text-white shadow-sm transition active:scale-95"
            >
              <Check className="h-3.5 w-3.5" />
              Mark all read
            </button>
          )}
          <div className="hidden sm:block">
            <ThemeToggle />
          </div>
        </div>
      </div>

      {/* Enable Phone / Browser Alerts Banner */}
      {notifPermission !== 'granted' &&
        notifPermission !== 'unsupported' &&
        onEnableNotifications && (
          <div className="rounded-3xl border border-[#1A6BFF]/35 bg-gradient-to-r from-[#0B2E8F] via-[#1A6BFF] to-[#2B7FFF] p-4 sm:p-5 text-white shadow-monte flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/15">
                <Sparkles className="h-5 w-5 text-white" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-extrabold">
                  Never miss a chat, payment, or room update
                </p>
                <p className="text-xs text-white/85">
                  Enable device alerts to receive instant notifications even when using other apps.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void onEnableNotifications()}
              className="shrink-0 rounded-2xl bg-white hover:bg-[#F0F6FF] text-[#0B2E8F] px-4 py-2.5 text-xs font-extrabold shadow-sm transition active:scale-95"
            >
              Enable Alerts
            </button>
          </div>
        )}

      {/* Filter Pills */}
      <div className="inline-flex items-center gap-1.5 rounded-full border border-[#D6E6FF] dark:border-[#2B7FFF]/25 bg-white dark:bg-[#13224A] p-1">
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`rounded-full px-4 py-1.5 text-xs font-extrabold transition ${
            filter === 'all'
              ? 'bg-[#1A6BFF] text-white shadow-sm'
              : 'text-[#0A1E5C]/70 dark:text-white/70 hover:text-[#1A6BFF]'
          }`}
        >
          All ({notifications.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('unread')}
          className={`rounded-full px-4 py-1.5 text-xs font-extrabold transition ${
            filter === 'unread'
              ? 'bg-[#1A6BFF] text-white shadow-sm'
              : 'text-[#0A1E5C]/70 dark:text-white/70 hover:text-[#1A6BFF]'
          }`}
        >
          Unread ({unreadCount})
        </button>
      </div>

      {/* Notifications List */}
      {visibleNotifications.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-white dark:bg-[#13224A] p-12 text-center space-y-2">
          <Bell className="mx-auto h-9 w-9 text-[#1A6BFF]/60" />
          <p className="text-sm font-extrabold text-[#0A1E5C] dark:text-white">
            {filter === 'unread' ? 'No unread notifications' : 'You’re all caught up'}
          </p>
          <p className="text-xs text-[#0A1E5C]/65 dark:text-white/65 max-w-sm mx-auto">
            New M-PESA confirmations, room invites, chats, posted media, and app updates will appear here.
          </p>
        </div>
      ) : (
        <div className="rounded-3xl border border-[#D6E6FF] dark:border-[#2B7FFF]/25 bg-white dark:bg-[#13224A] overflow-hidden divide-y divide-[#D6E6FF]/70 dark:divide-[#2B7FFF]/15 shadow-sm">
          {visibleNotifications.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => {
                if (n.eventId) onOpenEvent(n.eventId);
              }}
              className={`w-full text-left px-4 sm:px-5 py-4 hover:bg-[#F0F6FF] dark:hover:bg-[#1A2D5E] transition flex items-start justify-between gap-3 ${
                !n.read ? 'bg-[#F0F6FF]/70 dark:bg-[#1A2D5E]/40' : ''
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <span
                  className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                    !n.read ? 'bg-[#1A6BFF]' : 'bg-transparent border border-[#D6E6FF] dark:border-[#2B7FFF]/30'
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[#0A1E5C] dark:text-white">
                    {n.title}
                  </p>
                  <p className="mt-0.5 text-xs text-[#0A1E5C]/70 dark:text-white/70 leading-relaxed">
                    {n.body}
                  </p>
                </div>
              </div>
              <span className="shrink-0 text-[11px] font-semibold text-[#0A1E5C]/50 dark:text-white/50">
                {n.time}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
