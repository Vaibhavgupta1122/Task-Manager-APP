import type { Metadata } from 'next';
import { ThemeProvider } from '@/components/providers/ThemeProvider';
import { AuthProvider } from '@/components/providers/AuthProvider';
import { ToastProvider } from '@/components/ui/Toast';
import ChunkErrorHandler from '@/components/ChunkErrorHandler';
import BreakTimeReminder from '@/components/BreakTimeReminder';
import './globals.css';

export const metadata: Metadata = {
  title: 'Valtrix - Enterprise Task Management',
  description: 'Enterprise Task Management System by TechBerry InfoTech Pvt. Ltd.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased" suppressHydrationWarning>
        <ChunkErrorHandler />
        <ThemeProvider>
          <AuthProvider>
            <ToastProvider>
              <BreakTimeReminder />
              {children}
            </ToastProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}


