'use client';

import { ReactNode, Dispatch, SetStateAction } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { Ticket } from '@/lib/api';
import TicketCard from './TicketCard';

interface ColumnProps {
  id: string;
  title: string;
  children?: ReactNode;
  items?: string[];
  tickets?: Ticket[];
  onTicketClick?: Dispatch<SetStateAction<Ticket | null>>;
  isTarget?: boolean;
}

export default function Column({ id, title, children, items = [], tickets = [], onTicketClick, isTarget }: ColumnProps) {
  const { setNodeRef } = useDroppable({ id });
  
  // Use ticket IDs for SortableContext if tickets are provided, otherwise use items prop
  const ticketIds = tickets.length > 0 ? tickets.map(t => t.id) : items;

  return (
    <div 
      ref={setNodeRef} 
      className={`flex flex-col gap-4 rounded-3xl border border-white/10 bg-[var(--bg-card)]/40 backdrop-blur-xl p-4 shadow-3d transition-all ${
        isTarget ? 'ring-2 ring-primary-400/50 ring-offset-2 ring-offset-[var(--bg-card)] bg-[var(--bg-card)]/60' : ''
      }`}
    >
      <div className="flex items-center justify-between px-2">
        <h3 className="text-lg font-semibold text-[var(--text-primary)]">{title}</h3>
        <span className="rounded-full bg-[var(--bg-muted)]/70 px-3 py-1 text-xs font-semibold text-[var(--text-secondary)]">
          {tickets.length}
        </span>
      </div>
      
      <SortableContext id={id} items={ticketIds} strategy={verticalListSortingStrategy}>
        <div className="flex flex-col gap-3 min-h-[200px]">
          {tickets.length > 0 ? (
            tickets.map((ticket, index) => (
              <TicketCard
                key={ticket.id}
                ticket={ticket}
                index={index}
                onClick={() => {
                  console.log('🎫 Opening ticket from column:', ticket.id, ticket.title);
                  if (!ticket.id) {
                    console.error('❌ Ticket has no ID:', ticket);
                    return;
                  }
                  onTicketClick?.(ticket);
                }}
              />
            ))
          ) : (
            <div className="flex items-center justify-center py-8 text-sm text-[var(--text-muted)]">
              No tickets
            </div>
          )}
          {children}
        </div>
      </SortableContext>
    </div>
  );
}

