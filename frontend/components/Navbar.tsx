'use client';

import { useEffect, useState } from 'react';
import { Loader2, Search, Sparkles } from 'lucide-react';
import { motion } from 'framer-motion';
import { useRouter } from 'next/navigation';
import { ticketsAPI, Ticket } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import ThemeToggle from './ui/ThemeToggle';
import Card3D from './ui/Card3D';
import GlassPanel from './ui/GlassPanel';
import Button3D from './ui/Button3D';
import NotificationBell from './ui/NotificationBell';

interface NavbarProps {
  searchTerm?: string;
  onSearchChange?: (value: string) => void;
  onQuickOpen?: (ticketId: string) => void;
}

export default function Navbar({ searchTerm = '', onSearchChange, onQuickOpen }: NavbarProps) {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const [query, setQuery] = useState(searchTerm);
  const [results, setResults] = useState<Ticket[]>([]);
  const [isFocused, setIsFocused] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    setQuery(searchTerm || '');
  }, [searchTerm]);

  useEffect(() => {
    if (!query || query.trim().length < 3) {
      setResults([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timeout = setTimeout(async () => {
      try {
        const { tickets } = await ticketsAPI.search(query.trim());
        if (!cancelled) {
          setResults(tickets.slice(0, 5));
        }
      } catch (error) {
        if (!cancelled) {
          setResults([]);
        }
      } finally {
        if (!cancelled) {
          setSearching(false);
        }
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [query]);

  const handleLogout = async () => {
    try {
      // Call logout API to clear server-side session
      await import('@/lib/api').then(({ default: api }) => 
        api.post('/auth/logout').catch(() => {
          // Ignore errors - we'll clear local state anyway
        })
      );
    } catch {
      // Ignore logout API errors
    }

    // Clear Supabase session
    try {
      const { supabase } = await import('@/lib/supabase');
      await supabase.auth.signOut();
    } catch (error) {
      console.error('Error signing out from Supabase:', error);
    }

    // Clear local auth state
    clearAuth();
    
    // Redirect to login
    router.push('/login');
  };

  const handleSearchChange = (value: string) => {
    setQuery(value);
    onSearchChange?.(value);
  };

  const handleSelectTicket = (ticketId: string) => {
    setIsFocused(false);
    setResults([]);
    onQuickOpen?.(ticketId);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/50 dark:border-white/10 bg-[var(--bg-card)]/80 backdrop-blur-xl transition-colors shadow-3d">
      <div className="flex flex-col gap-4 px-4 py-5 lg:px-8">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex flex-1 flex-col">
            <motion.div 
              className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.3em] text-[var(--text-muted)] mb-1"
              initial={{ opacity: 0, y: -5 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
            >
              <Sparkles className="h-3.5 w-3.5 text-primary-400" />
              Mission Control
            </motion.div>
            <motion.h1 
              className="text-3xl font-bold text-[var(--text-primary)] lg:text-4xl bg-gradient-to-r from-primary-600 via-primary-500 to-accent-500 bg-clip-text text-transparent"
              initial={{ opacity: 0, y: -5 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 }}
            >
              Operations Board
            </motion.h1>
            <motion.p 
              className="text-sm text-[var(--text-secondary)] mt-1.5"
              initial={{ opacity: 0, y: -5 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
            >
              Keep priorities visible and empower teams with live workflow intelligence.
            </motion.p>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <NotificationBell />
            {user && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 300, damping: 25 }}
              >
                <Card3D intensity={8}>
                  <GlassPanel intensity="medium" className="flex items-center gap-3 px-3 py-2">
                    <motion.div
                      className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-500/20 to-primary-600/20 text-base font-semibold text-primary-600 dark:text-primary-300 shadow-soft"
                      whileHover={{ scale: 1.1, rotate: 5 }}
                      transition={{ type: 'spring', stiffness: 400 }}
                    >
                      {user.firstName?.[0]}
                      {user.lastName?.[0]}
                    </motion.div>
                    <div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {user.firstName} {user.lastName}
                      </p>
                      <p className="text-xs text-[var(--text-secondary)]">{user.employeeId}</p>
                    </div>
                    <motion.button
                      onClick={handleLogout}
                      className="text-xs font-medium text-primary-600 underline-offset-4 hover:underline dark:text-primary-300"
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.95 }}
                    >
                      Logout
                    </motion.button>
                  </GlassPanel>
                </Card3D>
              </motion.div>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <label className="flex items-center rounded-2xl border border-[var(--border-soft)] bg-[var(--bg-card)]/70 px-4 py-3 text-sm text-[var(--text-secondary)] shadow-inner transition focus-within:border-primary-300">
              <Search className="mr-3 h-4 w-4 text-[var(--text-muted)]" />
              <span className="sr-only">Search tickets</span>
              <input
                type="search"
                placeholder="Search tickets, owners, tags..."
                aria-label="Search tickets"
                value={query}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setTimeout(() => setIsFocused(false), 100)}
                onChange={(event) => handleSearchChange(event.target.value)}
                className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              {searching ? (
                <Loader2 className="h-4 w-4 animate-spin text-[var(--text-muted)]" />
              ) : (
                <kbd className="hidden rounded-lg bg-[var(--bg-muted)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] md:flex">
                  /
                </kbd>
              )}
            </label>
            {isFocused && results.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: -10, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -10, scale: 0.95 }}
                transition={{ type: 'spring', stiffness: 300, damping: 25 }}
                className="absolute z-30 mt-1 w-full overflow-hidden rounded-2xl border border-slate-200/50 dark:border-white/10 bg-[var(--bg-card)]/95 backdrop-blur-xl shadow-3d-lg"
              >
                {results.map((ticket, index) => (
                  <motion.button
                    key={ticket.id}
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => handleSelectTicket(ticket.id)}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: index * 0.05 }}
                    className="flex w-full flex-col px-4 py-3 text-left text-sm text-[var(--text-primary)] transition hover:bg-primary-500/10"
                    whileHover={{ x: 4 }}
                  >
                    <span className="font-semibold">{ticket.title}</span>
                    <span className="text-xs text-[var(--text-secondary)]">
                      {ticket.employeeName} • {ticket.status.replace('_', ' ')}
                    </span>
                  </motion.button>
                ))}
              </motion.div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

