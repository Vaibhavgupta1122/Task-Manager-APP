'use client';

import { useEffect, useState, useRef } from 'react';
// Removed getISTTime import - using local time with IST timezone instead
import { useAuthStore } from '@/lib/store';
import Modal3D from './ui/Modal3D';
import Button3D from './ui/Button3D';
import { Coffee } from 'lucide-react';

export default function BreakTimeReminder() {
  const [showBreakPopup, setShowBreakPopup] = useState(false);
  const breakPopupShownRef = useRef(false);
  const notificationShownRef = useRef(false);
  const breakTimeCheckIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const user = useAuthStore((state) => state.user);

  // Request notification permission on mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    
    // Request notification permission
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().then((permission) => {
        if (permission === 'granted') {
          console.log('✅ Browser notification permission granted');
        }
      });
    }
  }, []);

  // Break time reminder - show at 1 PM IST
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!user) return; // Only show for authenticated users

    const checkBreakTime = async () => {
      try {
        // Use local time with IST timezone - only sync with backend occasionally
        // This reduces API calls significantly
        const now = new Date();
        const istTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
        
        // Get IST hour and minute using Intl.DateTimeFormat
        const istParts = new Intl.DateTimeFormat('en-US', {
          hour: 'numeric',
          minute: 'numeric',
          hour12: false,
          timeZone: 'Asia/Kolkata'
        }).formatToParts(istTime);
        
        const hourPart = istParts.find(part => part.type === 'hour');
        const minutePart = istParts.find(part => part.type === 'minute');
        
        const hour = hourPart ? parseInt(hourPart.value) : 0;
        const minute = minutePart ? parseInt(minutePart.value) : 0;
        
        // Shift: 9:30 AM - 6:30 PM IST
        // Break: 1 PM - 2 PM IST
        const isWithinShift = (hour > 9 || (hour === 9 && minute >= 30)) && 
                              (hour < 18 || (hour === 18 && minute <= 30));
        
        // Check if it's exactly 1:00 PM or within break time (1 PM - 2 PM IST)
        const isBreakTime = hour === 13; // 1:00 PM - 1:59 PM IST
        const isExactly1PM = hour === 13 && minute === 0; // Exactly 1:00 PM
        
        // Check localStorage to persist across page refreshes
        const todayKey = `break_reminder_${istTime.toISOString().split('T')[0]}`;
        const alreadyShownToday = localStorage.getItem(todayKey) === 'true';
        
        // Show browser notification at exactly 1:00 PM
        if (isWithinShift && isExactly1PM && !notificationShownRef.current && !alreadyShownToday) {
          if ('Notification' in window && Notification.permission === 'granted') {
            try {
              const notification = new Notification('☕ Break Time Reminder', {
                body: 'It\'s 1:00 PM! Time for your break (1:00 PM - 2:00 PM IST)',
                icon: '/favicon.ico',
                badge: '/favicon.ico',
                tag: 'break-time-reminder',
                requireInteraction: false,
              });
              
              notification.onclick = () => {
                window.focus();
                setShowBreakPopup(true);
                notification.close();
              };
              
              // Auto-close notification after 10 seconds
              setTimeout(() => {
                notification.close();
              }, 10000);
              
              notificationShownRef.current = true;
              console.log('✅ Break time notification sent at 1:00 PM IST');
            } catch (error) {
              console.error('Error showing notification:', error);
            }
          }
        }
        
        // Show popup during break time (1 PM - 2 PM) if within shift hours and not already shown today
        if (isWithinShift && isBreakTime && !breakPopupShownRef.current && !alreadyShownToday) {
          setShowBreakPopup(true);
          breakPopupShownRef.current = true;
          localStorage.setItem(todayKey, 'true');
        }
      } catch (error) {
        console.error('Error checking break time:', error);
        // Fallback: use local time with IST timezone
        const now = new Date();
        const istTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
        const istParts = new Intl.DateTimeFormat('en-US', {
          hour: 'numeric',
          minute: 'numeric',
          hour12: false,
          timeZone: 'Asia/Kolkata'
        }).formatToParts(istTime);
        const hourPart = istParts.find(part => part.type === 'hour');
        const minutePart = istParts.find(part => part.type === 'minute');
        const hour = hourPart ? parseInt(hourPart.value) : 0;
        const minute = minutePart ? parseInt(minutePart.value) : 0;
        const isWithinShift = (hour > 9 || (hour === 9 && minute >= 30)) && 
                              (hour < 18 || (hour === 18 && minute <= 30));
        const isBreakTime = hour === 13;
        const isExactly1PM = hour === 13 && minute === 0;
        const todayKey = `break_reminder_${istTime.toISOString().split('T')[0]}`;
        const alreadyShownToday = localStorage.getItem(todayKey) === 'true';
        
        // Show notification at exactly 1 PM
        if (isWithinShift && isExactly1PM && !notificationShownRef.current && !alreadyShownToday) {
          if ('Notification' in window && Notification.permission === 'granted') {
            try {
              new Notification('☕ Break Time Reminder', {
                body: 'It\'s 1:00 PM! Time for your break (1:00 PM - 2:00 PM IST)',
                icon: '/favicon.ico',
                tag: 'break-time-reminder',
              });
              notificationShownRef.current = true;
            } catch (error) {
              console.error('Error showing notification:', error);
            }
          }
        }
        
        if (isWithinShift && isBreakTime && !breakPopupShownRef.current && !alreadyShownToday) {
          setShowBreakPopup(true);
          breakPopupShownRef.current = true;
          localStorage.setItem(todayKey, 'true');
        }
      }
    };

    // Check immediately
    checkBreakTime();

    // Check every minute for break time (more frequent checks around 1 PM)
    breakTimeCheckIntervalRef.current = setInterval(checkBreakTime, 60000);

    return () => {
      if (breakTimeCheckIntervalRef.current) {
        clearInterval(breakTimeCheckIntervalRef.current);
        breakTimeCheckIntervalRef.current = null;
      }
    };
  }, [user]);

  return (
    <>
      {/* Break Time Reminder Popup */}
      <Modal3D
        isOpen={showBreakPopup}
        onClose={() => setShowBreakPopup(false)}
        title="Break Time Reminder"
        size="md"
        showCloseButton={true}
      >
        <div className="p-6">
          <div className="flex items-center gap-4 mb-6">
            <div className="p-4 rounded-2xl bg-yellow-500/10 border border-yellow-500/20">
              <Coffee className="w-12 h-12 text-yellow-500" />
            </div>
            <div className="flex-1">
              <h3 className="text-2xl font-bold text-[var(--text-primary)] mb-2">
                It's Break Time! ☕
              </h3>
              <p className="text-sm text-[var(--text-secondary)]">
                Take a well-deserved break
              </p>
            </div>
          </div>

          <div className="space-y-4 mb-6">
            <div className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-soft)]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-semibold text-[var(--text-primary)]">Break Time</span>
                <span className="text-sm text-[var(--text-secondary)]">1 hour</span>
              </div>
              <p className="text-lg font-bold text-primary-500">1:00 PM - 2:00 PM IST</p>
            </div>

            <div className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-soft)]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-semibold text-[var(--text-primary)]">Shift Hours</span>
                <span className="text-sm text-[var(--text-secondary)]">Today</span>
              </div>
              <p className="text-lg font-bold text-[var(--text-primary)]">9:30 AM - 6:30 PM IST</p>
            </div>

            <div className="p-4 rounded-xl bg-blue-500/10 border border-blue-500/20">
              <p className="text-sm text-[var(--text-secondary)]">
                <strong className="text-[var(--text-primary)]">Note:</strong> Break time is automatically tracked. 
                Your break will be recorded when you log out and resume when you log back in.
              </p>
            </div>
          </div>

          <div className="flex gap-3">
            <Button3D
              onClick={() => setShowBreakPopup(false)}
              variant="primary"
              className="flex-1"
            >
              Got it!
            </Button3D>
          </div>
        </div>
      </Modal3D>
    </>
  );
}

