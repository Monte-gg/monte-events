import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Film,
  Flag,
  Globe,
  Image as ImageIcon,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  Mic2,
  Navigation,
  Pencil,
  Play,
  Plus,
  Receipt,
  Search,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tag,
  Trash2,
  UploadCloud,
  UserMinus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  ChatMessage,
  EventRoomTab,
  ExpenseCategory,
  Guest,
  MediaItem,
  MonteEvent,
  MpesaType,
  PayoutType,
  UserProfile,
} from '../types';
import { formatDateShort, formatKES } from '../data/sampleData';
import { motion } from 'motion/react';
import { uploadFileToStorage } from '../lib/monteService';
import { supabase } from '../lib/supabase';
import { ThemeToggle } from './ThemeToggle';
import { EventChatRoom } from './EventChatRoom';
import { MpesaStkPayModal } from './MpesaStkPayModal';
import { RoomWalletCard } from './RoomWalletCard';
import {
  SPRING_POP,
  ScrollProgressBar,
} from './MotionPrimitives';

interface EventRoomPageProps {
  event: MonteEvent;
  activeTab: EventRoomTab;
  onTabChange: (tab: EventRoomTab) => void;
  messages: ChatMessage[];
  media: MediaItem[];
  user: UserProfile;
  isHost: boolean;
  typingUser?: string | null;
  onBack: () => void;
  onDeleteEvent: (eventId: string) => void;
  onJoinRoom?: (eventId: string) => void;
  onLeaveRoom?: (eventId: string, refundPhone?: string) => Promise<void>;
  onToggleGuestPaid: (eventId: string, guestId: string) => void;
  onSubmitGuestMpesaCode: (
    eventId: string,
    guestId: string,
    mpesaCode: string
  ) => void;
  onAddGuestToEvent: (eventId: string, guest: Guest) => void;
  onRemoveGuestFromEvent: (eventId: string, guestId: string) => void;
  onAddExpense: (
    eventId: string,
    payload: {
      title: string;
      category: ExpenseCategory;
      amount: number;
      paidBy: string;
    }
  ) => void;
  onDeleteExpense: (eventId: string, expenseId: string) => void;
  onUpdateRoom?: (
    eventId: string,
    updates: {
      totalBudget?: number;
      maxGuests?: number;
      costPerPerson?: number;
      mpesaType?: MpesaType;
      mpesaNumber?: string;
      mpesaAccount?: string;
      mpesaName?: string;
      payoutType?: PayoutType;
      hostMpesaPhone?: string;
      isPrivate?: boolean;
    }
  ) => void;
  onUploadMedia: (eventId: string, items: MediaItem[]) => void;
  onDeleteMedia?: (mediaId: string) => void;
  onSendMessage: (
    eventId: string,
    text: string,
    options?: {
      replyTo?: { id: string; senderName: string; text: string };
      media?: { type: 'photo' | 'video'; url: string; title?: string };
    }
  ) => void;
  onToggleReaction: (eventId: string, messageId: string, emoji: string) => void;
  onTogglePin: (eventId: string, messageId: string) => void;
  onSelectMedia: (item: MediaItem) => void;
  onOpenFlyer?: (event: MonteEvent) => void;
  onPromptGuestPay?: () => void;
  onMpesaPaymentConfirmed?: (eventId: string, reference: string) => void;
  onShowToast: (msg: string) => void;
}

export const EventRoomPage: React.FC<EventRoomPageProps> = ({
  event,
  activeTab,
  onTabChange,
  messages,
  media,
  user,
  isHost,
  typingUser,
  onBack,
  onDeleteEvent,
  onJoinRoom,
  onLeaveRoom,
  onToggleGuestPaid,
  onSubmitGuestMpesaCode,
  onAddGuestToEvent,
  onRemoveGuestFromEvent,
  onAddExpense,
  onDeleteExpense,
  onUpdateRoom,
  onUploadMedia,
  onDeleteMedia,
  onSendMessage,
  onToggleReaction,
  onTogglePin,
  onSelectMedia,
  onOpenFlyer,
  onPromptGuestPay,
  onMpesaPaymentConfirmed,
  onShowToast,
}) => {
  const [guestSearch, setGuestSearch] = useState('');
  const [guestFilter, setGuestFilter] = useState<'all' | 'paid' | 'pending'>('all');
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [copiedMpesa, setCopiedMpesa] = useState(false);
  const [newGuestName, setNewGuestName] = useState('');
  const [newGuestPhone, setNewGuestPhone] = useState('');
  const [showAddGuestRow, setShowAddGuestRow] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [justConfirmedId] = useState<string | null>(null);
  const [stkPayModalOpen, setStkPayModalOpen] = useState(false);
  const [walletRefreshKey, setWalletRefreshKey] = useState(0);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Scam / Fraudulent Event');
  const [reportDetails, setReportDetails] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reportSubmitting) return;
    setReportSubmitting(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const reporterId = userData?.user?.id;
      if (!reporterId) {
        onShowToast('Please sign in to report an event.');
        setReportSubmitting(false);
        return;
      }
      const { error } = await supabase.from('event_reports').insert({
        event_id: event.id,
        reporter_id: reporterId,
        reason: reportReason,
        details: reportDetails.trim() || null,
        status: 'open',
      });
      if (error) {
        onShowToast(error.message || 'Could not submit report. Please try again.');
        setReportSubmitting(false);
        return;
      }
      setReportModalOpen(false);
      setReportDetails('');
      onShowToast('Event reported to Monte Admin for review.');
    } catch {
      onShowToast('Could not submit report right now.');
    } finally {
      setReportSubmitting(false);
    }
  };
  const [leaveRefundPhone, setLeaveRefundPhone] = useState(
    (user.mpesaNumber && user.mpesaNumber !== 'Not linked' ? user.mpesaNumber : '') ||
      user.phone ||
      ''
  );
  const [leavingRoom, setLeavingRoom] = useState(false);
  const [editingPayout, setEditingPayout] = useState(false);
  const [draftPayoutPhone, setDraftPayoutPhone] = useState(
    event.hostMpesaPhone || event.mpesaNumber || ''
  );
  const [draftPayoutName, setDraftPayoutName] = useState(
    event.mpesaName || event.createdBy
  );

  const handleSavePayout = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateRoom) return;
    const cleanPhone = draftPayoutPhone.trim();
    if (!cleanPhone) {
      onShowToast('Please enter a valid Host M-PESA phone number (07... / 01...).');
      return;
    }

    onUpdateRoom(event.id, {
      payoutType: 'room_wallet',
      hostMpesaPhone: cleanPhone,
      mpesaType: 'phone',
      mpesaNumber: cleanPhone,
      mpesaName: draftPayoutName.trim() || event.createdBy,
    });
    setEditingPayout(false);
  };

  const currentUserGuest = useMemo(
    () =>
      event.guests.find(
        (g) =>
          (user.email && g.email && g.email.toLowerCase() === user.email.toLowerCase()) ||
          g.name.toLowerCase() === user.name.toLowerCase()
      ) || null,
    [event.guests, user.email, user.name]
  );

  // Expense form state
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('Transport');
  const [expAmount, setExpAmount] = useState('');
  const [expPaidBy, setExpPaidBy] = useState(user.name);

  // Location directions modal & inline budget editor state
  const [showDirectionsModal, setShowDirectionsModal] = useState(false);
  const [editingBudget, setEditingBudget] = useState(false);
  const [editBudgetValue, setEditBudgetValue] = useState(String(event.totalBudget));
  const [editMaxGuestsValue, setEditMaxGuestsValue] = useState(String(event.maxGuests));

  const mapViewUrl =
    event.locationPinUrl ||
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location)}`;
  const mapDirectionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    event.location
  )}`;

  const handleSaveBudgetSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const nextBudget = Math.max(0, Number(editBudgetValue) || 0);
    const nextMaxGuests = Math.max(1, Number(editMaxGuestsValue) || 1);
    const nextCostPerPerson = Math.round(nextBudget / nextMaxGuests);
    onUpdateRoom?.(event.id, {
      totalBudget: nextBudget,
      maxGuests: nextMaxGuests,
      costPerPerson: nextCostPerPerson,
    });
    setEditingBudget(false);
  };

  const mediaInputRef = useRef<HTMLInputElement>(null);

  const isGuestHost = useMemo(() => {
    const hostEmail = (event.hostEmail || (isHost ? user.email : '') || '')
      .trim()
      .toLowerCase();
    const hostName = (event.createdBy || (isHost ? user.name : '') || '')
      .trim()
      .toLowerCase();
    return (g: Guest) => {
      const gEmail = (g.email || '').trim().toLowerCase();
      const gName = (g.name || '').trim().toLowerCase();
      if (hostEmail && gEmail && gEmail === hostEmail) return true;
      if (hostName && gName && gName === hostName) return true;
      if (isHost) {
        if (user.email && gEmail && gEmail === user.email.trim().toLowerCase()) return true;
        if (user.name && gName && gName === user.name.trim().toLowerCase()) return true;
      }
      return false;
    };
  }, [event.hostEmail, event.createdBy, isHost, user.email, user.name]);

  // Deduplicate guests and ensure any host entry is always marked Paid (never duplicate "me")
  const normalizedGuests = useMemo(() => {
    const byKey = new Map<string, Guest>();
    let hostAdded = false;
    for (const raw of event.guests) {
      const hostMatch = isGuestHost(raw);
      const normalized: Guest = hostMatch
        ? { ...raw, paid: true, paymentStatus: 'confirmed', online: isHost ? true : raw.online }
        : raw;
      if (hostMatch) {
        if (hostAdded) continue;
        hostAdded = true;
        byKey.set('__host__', normalized);
        continue;
      }
      const key =
        (normalized.email && normalized.email.trim().toLowerCase()) ||
        normalized.name.trim().toLowerCase() ||
        normalized.id;
      const existing = byKey.get(key);
      if (!existing || (!existing.paid && normalized.paid)) {
        byKey.set(key, normalized);
      }
    }
    return Array.from(byKey.values());
  }, [event.guests, isGuestHost, isHost]);

  const paidGuests = useMemo(
    () => normalizedGuests.filter((g) => g.paid),
    [normalizedGuests]
  );
  const paidPct = useMemo(
    () =>
      normalizedGuests.length > 0
        ? Math.round((paidGuests.length / normalizedGuests.length) * 100)
        : 0,
    [paidGuests.length, normalizedGuests.length]
  );

  const collectedAmount = useMemo(
    () => paidGuests.reduce((sum, g) => sum + g.amount, 0),
    [paidGuests]
  );
  const expenses = event.expenses || [];
  const totalSpent = useMemo(
    () => expenses.reduce((sum, ex) => sum + ex.amount, 0),
    [expenses]
  );
  const remainingBalance = collectedAmount - totalSpent;
  const isOverBudget = totalSpent > collectedAmount && totalSpent > 0;
  const spentPct =
    collectedAmount > 0
      ? Math.min(100, Math.round((totalSpent / collectedAmount) * 100))
      : totalSpent > 0
      ? 100
      : 0;

  const inviteUrl = `https://monte-gg.github.io/monte-events/?join=${event.inviteCode}`;
  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `You're invited to ${event.name}!\n📅 ${formatDateShort(event.date)}\n📍 ${event.location}\n💸 ${formatKES(event.costPerPerson)} per person\n\nJoin on MONTE EVENTS: ${inviteUrl}`
  )}`;

  const handleCopyMpesa = () => {
    const val = event.payoutAccount || event.hostMpesaPhone || event.mpesaNumber;
    if (!val) return;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(val).catch(() => {});
    }
    setCopiedMpesa(true);
    onShowToast('Payout number copied!');
    setTimeout(() => setCopiedMpesa(false), 2000);
  };

  const handleAddExpenseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(expAmount);
    if (!expTitle.trim() || !amt || amt <= 0) return;
    onAddExpense(event.id, {
      title: expTitle.trim(),
      category: expCategory,
      amount: amt,
      paidBy: expPaidBy.trim() || user.name,
    });
    setExpTitle('');
    setExpAmount('');
    setShowExpenseForm(false);
  };

  const filteredGuests = useMemo(() => {
    const q = guestSearch.trim().toLowerCase();
    return normalizedGuests.filter((g) => {
      if (guestFilter === 'paid' && !g.paid) return false;
      if (guestFilter === 'pending' && g.paid) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) || g.phone.toLowerCase().includes(q)
      );
    });
  }, [normalizedGuests, guestFilter, guestSearch]);

  const handleCopyLink = () => {
    const url = `https://monte-gg.github.io/monte-events/?join=${event.inviteCode}`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url).catch(() => {});
    }
    setCopiedInvite(true);
    onShowToast('Invite link copied!');
    setTimeout(() => setCopiedInvite(false), 2000);
  };

  const handleQuickAddGuest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGuestName.trim()) return;
    const parts = newGuestName.trim().split(' ');
    const initials = (
      (parts[0]?.[0] || 'G') + (parts[1]?.[0] || parts[0]?.[1] || '')
    ).toUpperCase();
    onAddGuestToEvent(event.id, {
      id: `g-new-${Date.now()}`,
      name: newGuestName.trim(),
      phone: newGuestPhone.trim() || '+254 700 123 456',
      initials,
      avatarColor: '#1A6BFF',
      amount: event.costPerPerson,
      paid: false,
      online: false,
    });
    setNewGuestName('');
    setNewGuestPhone('');
    setShowAddGuestRow(false);
    onShowToast('Guest added to the room!');
  };

  const handleMediaFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    if (user.memberSince === 'Preview Mode') {
      onUploadMedia(event.id, []);
      return;
    }
    const fileArray = Array.from(files);
    const newItems: MediaItem[] = await Promise.all(
      fileArray.map(async (file, idx) => {
        const isVideo = file.type.startsWith('video/');
        const publicUrl = await uploadFileToStorage(file, `events/${event.id}`);
        return {
          id: `up-${Date.now()}-${idx}`,
          eventId: event.id,
          eventName: event.name,
          type: isVideo ? 'video' : 'photo',
          url: publicUrl,
          thumbnail: isVideo
            ? 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=600&q=80'
            : publicUrl,
          title: file.name.replace(/\.[^/.]+$/, ''),
          uploadedBy: user.name,
          uploadedAt: 'Just now',
          duration: isVideo ? '0:24' : undefined,
        };
      })
    );
    onUploadMedia(event.id, newItems);
    onShowToast(
      `Uploaded ${newItems.length} file${newItems.length > 1 ? 's' : ''} to Supabase Media Vault!`
    );
  };

  const budgetEntries = Object.entries(event.budgetBreakdown) as [
    keyof MonteEvent['budgetBreakdown'],
    number,
  ][];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-6 animate-slide-up">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-full border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-white dark:bg-[#13224A] px-4 py-2 text-xs sm:text-sm font-bold text-[#0A1E5C] dark:text-white hover:border-[#1A6BFF] transition"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Rooms
        </button>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {isHost ? (
            <>
              <button
                type="button"
                onClick={() =>
                  onUpdateRoom?.(event.id, { isPrivate: !event.isPrivate })
                }
                title={
                  event.isPrivate
                    ? 'Private room (invite-only) — click to make Public'
                    : 'Public room — click to make Private'
                }
                className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-extrabold transition ${
                  event.isPrivate
                    ? 'border-amber-400/50 bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300'
                    : 'border-emerald-400/50 bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {event.isPrivate ? (
                  <>
                    <Lock className="h-3.5 w-3.5" />
                    Private
                  </>
                ) : (
                  <>
                    <Globe className="h-3.5 w-3.5" />
                    Public
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-red-400/40 bg-red-500/10 hover:bg-red-500/20 px-3.5 py-2 text-xs font-extrabold text-red-600 dark:text-red-400 transition"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Room
              </button>
            </>
          ) : (
            <>
              {event.isPrivate && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/12 px-3 py-1.5 text-xs font-extrabold text-amber-700 dark:text-amber-300">
                  <Lock className="h-3.5 w-3.5" />
                  Private
                </span>
              )}
              {user.memberSince !== 'Preview Mode' && (
                <button
                  type="button"
                  onClick={() => setReportModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-white dark:bg-[#13224A] hover:border-red-400/60 hover:text-red-600 dark:hover:text-red-400 px-3 py-2 text-xs font-bold text-[#0A1E5C]/70 dark:text-white/70 transition"
                >
                  <Flag className="h-3.5 w-3.5" />
                  Report Event
                </button>
              )}
            </>
          )}
          <div className="hidden sm:block">
            <ThemeToggle />
          </div>
        </div>
      </div>

      {/* Report Event Modal */}
      {reportModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/90 backdrop-blur-md p-4 opacity-100"
            onClick={() => !reportSubmitting && setReportModalOpen(false)}
          >
            <form
              onSubmit={(e) => void handleSubmitReport(e)}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-3xl border border-[#D6E6FF] dark:border-[#2B7FFF]/35 bg-white dark:bg-[#0B1220] opacity-100 p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-red-500/15 text-red-600 dark:text-red-400">
                    <Flag className="h-4 w-4" />
                  </span>
                  <h3 className="text-base font-extrabold text-[#0A1E5C] dark:text-white">
                    Report Event
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setReportModalOpen(false)}
                  className="rounded-full p-1 text-[#0A1E5C]/60 dark:text-white/60 hover:bg-[#F0F6FF] dark:hover:bg-[#13224A]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs text-[#0A1E5C]/70 dark:text-white/70">
                Help keep Monte Events safe. Reports are reviewed confidentially by our admin team.
              </p>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#0A1E5C]/70 dark:text-white/70 mb-1.5">
                  Reason
                </label>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="w-full rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-[#F0F6FF]/60 dark:bg-[#13224A] px-3.5 py-2.5 text-sm font-semibold text-[#0A1E5C] dark:text-white focus:border-[#1A6BFF] focus:outline-none"
                >
                  <option value="Scam / Fraudulent Event">Scam / Fraudulent Event</option>
                  <option value="Fake Payment Details">Fake Payment Details</option>
                  <option value="Inappropriate or Offensive Content">Inappropriate or Offensive Content</option>
                  <option value="Harassment or Abuse">Harassment or Abuse</option>
                  <option value="Duplicate / Spam Event">Duplicate / Spam Event</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#0A1E5C]/70 dark:text-white/70 mb-1.5">
                  Details (Optional)
                </label>
                <textarea
                  rows={3}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Share any helpful context for our moderation team..."
                  className="w-full rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-[#F0F6FF]/60 dark:bg-[#13224A] px-3.5 py-2.5 text-sm text-[#0A1E5C] dark:text-white focus:border-[#1A6BFF] focus:outline-none resize-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={reportSubmitting}
                  onClick={() => setReportModalOpen(false)}
                  className="rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 px-4 py-2 text-xs font-bold text-[#0A1E5C] dark:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reportSubmitting}
                  className="rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 px-4 py-2 text-xs font-extrabold text-white shadow-sm"
                >
                  {reportSubmitting ? 'Submitting…' : 'Submit Report'}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Delete Room Confirmation Modal */}
      {deleteConfirmOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-[#0A1430]/75 backdrop-blur-sm p-4"
          onClick={() => setDeleteConfirmOpen(false)}
        >
          <div
            className="animate-slide-up w-full max-w-md rounded-3xl border border-red-400/40 bg-white dark:bg-[#13224A] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-red-500/15 text-red-600 dark:text-red-400">
                  <Trash2 className="h-5 w-5" />
                </span>
                <h2 className="text-base font-extrabold text-[#0A1E5C] dark:text-white">
                  Delete Room?
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(false)}
                className="rounded-full p-1.5 text-[#0A1E5C]/60 dark:text-white/60 hover:bg-[#F0F6FF] dark:hover:bg-[#1A2D5E]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs sm:text-sm text-[#0A1E5C]/75 dark:text-white/75 leading-relaxed">
              Are you sure you want to permanently delete{' '}
              <span className="font-extrabold text-[#0A1E5C] dark:text-white">
                {event.name}
              </span>
              ? All guests, payment records, and chat messages in this room will be removed.
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmOpen(false)}
                className="rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 px-4 py-2.5 text-xs sm:text-sm font-bold text-[#0A1E5C] dark:text-white hover:bg-[#F0F6FF] dark:hover:bg-[#1A2D5E]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeleteConfirmOpen(false);
                  onDeleteEvent(event.id);
                }}
                className="rounded-xl bg-red-600 hover:bg-red-700 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-sm transition"
              >
                Delete Room
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Event Cover Header */}
      <div
        className={`relative overflow-hidden rounded-3xl bg-gradient-to-br ${event.coverGradient} text-white shadow-monte`}
      >
        {event.coverImage && (
          <img
            src={event.coverImage}
            alt={event.name}
            className="absolute inset-0 h-full w-full object-cover opacity-50"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0A1430]/90 via-[#0A1430]/45 to-[#0B2E8F]/30" />

        <div className="relative z-10 p-5 sm:p-8 flex flex-col md:flex-row md:items-end justify-between gap-5">
          <div className="min-w-0 flex-1 space-y-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-full bg-[#1A6BFF] px-3 py-1 text-xs font-extrabold">
                {event.customType || event.type}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-white/15 backdrop-blur-sm px-3 py-1 text-xs font-bold text-white">
                <ShieldCheck className="h-3.5 w-3.5 text-[#D6E6FF]" />
                {isHost ? 'You are the Host' : `Host: ${event.createdBy}`}
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              {event.name}
            </h1>
            <p className="text-xs sm:text-sm text-white/85 leading-relaxed">
              {event.description}
            </p>
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-4 pt-1 text-xs sm:text-sm font-semibold text-white/95">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-[#D6E6FF] shrink-0" />
                {formatDateShort(event.date)}
              </span>
              <button
                type="button"
                onClick={() => setShowDirectionsModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-sm px-3 py-1.5 transition text-left w-fit max-w-full"
                title="Click for map pin & turn-by-turn directions"
              >
                <MapPin className="h-4 w-4 text-[#D6E6FF] shrink-0" />
                <span className="underline decoration-white/60 underline-offset-2 truncate">
                  {event.location}
                </span>
                <Navigation className="h-3.5 w-3.5 text-[#D6E6FF] shrink-0" />
              </button>
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-4 w-4 text-[#D6E6FF] shrink-0" />
                {paidGuests.length} / {event.maxGuests.toLocaleString()} Spots
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center md:justify-end gap-2 w-full md:w-auto md:max-w-[52%]">
            {onJoinRoom &&
              !isHost &&
              !normalizedGuests.some(
                (g) =>
                  (user.email && g.email === user.email) ||
                  g.name.toLowerCase() === user.name.toLowerCase()
              ) && (
                <button
                  type="button"
                  onClick={() => onJoinRoom(event.id)}
                  className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl bg-[#1A6BFF] hover:bg-[#2B7FFF] border border-white/25 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-lg transition active:scale-95"
                >
                  <Plus className="h-4 w-4 shrink-0" />
                  Join Room
                </button>
              )}
            {onLeaveRoom && currentUserGuest && !isHost && (
              <button
                type="button"
                onClick={() => {
                  setLeaveRefundPhone(
                    currentUserGuest.phone ||
                      (user.mpesaNumber && user.mpesaNumber !== 'Not linked'
                        ? user.mpesaNumber
                        : '') ||
                      user.phone ||
                      ''
                  );
                  setLeaveConfirmOpen(true);
                }}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl bg-rose-500/90 hover:bg-rose-600 border border-white/20 px-3.5 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-lg transition active:scale-95"
              >
                <LogOut className="h-4 w-4 shrink-0" />
                {currentUserGuest.paid
                  ? `Exit & Refund ${formatKES(currentUserGuest.amount || event.costPerPerson)}`
                  : 'Exit Room'}
              </button>
            )}
            {onOpenFlyer && (
              <button
                type="button"
                onClick={() => onOpenFlyer(event)}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl bg-[#1A6BFF] hover:bg-[#2B7FFF] border border-white/25 px-3.5 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-lg transition active:scale-95"
              >
                <Sparkles className="h-4 w-4 shrink-0" />
                Flyer
              </button>
            )}
            <button
              type="button"
              onClick={handleCopyLink}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl bg-white text-[#0B2E8F] hover:bg-[#F0F6FF] px-3.5 py-2.5 text-xs sm:text-sm font-extrabold shadow-lg transition active:scale-95"
            >
              {copiedInvite ? (
                <>
                  <Check className="h-4 w-4 shrink-0 text-emerald-600" />
                  Copied!
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4 shrink-0 text-[#1A6BFF]" />
                  Copy Link
                </>
              )}
            </button>
            <a
              href={whatsappShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl bg-emerald-500 hover:bg-emerald-600 px-3.5 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-lg transition active:scale-95"
            >
              <Share2 className="h-4 w-4 shrink-0" />
              Share
            </a>
          </div>
        </div>
      </div>

      {/* Location & Directions Modal (Portal to document.body) */}
      {showDirectionsModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-[#0A1430]/75 backdrop-blur-sm p-4"
            onClick={() => setShowDirectionsModal(false)}
          >
            <div
              className="animate-slide-up w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-3xl border border-[#D6E6FF] dark:border-[#2B7FFF]/35 bg-white dark:bg-[#13224A] p-6 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#1A6BFF]/15 text-[#1A6BFF] dark:text-[#2B7FFF]">
                    <MapPin className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="text-base font-extrabold text-[#0A1E5C] dark:text-white">
                      Event Location &amp; Directions
                    </h2>
                    <p className="text-xs text-[#0A1E5C]/65 dark:text-white/65">
                      {event.location}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDirectionsModal(false)}
                  className="rounded-full p-1.5 text-[#0A1E5C]/60 dark:text-white/60 hover:bg-[#F0F6FF] dark:hover:bg-[#1A2D5E]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2.5">
                <a
                  href={mapDirectionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1A6BFF] hover:bg-[#2B7FFF] px-4 py-3 text-sm font-extrabold text-white shadow-monte transition"
                >
                  <Navigation className="h-4 w-4" />
                  Get Turn-by-Turn Directions
                </a>
                <a
                  href={mapViewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-2xl border border-[#D6E6FF] dark:border-[#2B7FFF]/35 bg-[#F0F6FF] dark:bg-[#0B1A3A] px-4 py-3 text-sm font-extrabold text-[#0A1E5C] dark:text-white hover:border-[#1A6BFF] transition"
                >
                  <ExternalLink className="h-4 w-4 text-[#1A6BFF]" />
                  View Pinned Location on Maps
                </a>
                <button
                  type="button"
                  onClick={() => {
                    if (navigator.clipboard) {
                      navigator.clipboard.writeText(event.location).catch(() => {});
                    }
                    onShowToast('Location copied!');
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-2xl border border-[#D6E6FF] dark:border-[#2B7FFF]/25 px-4 py-2.5 text-xs font-bold text-[#0A1E5C]/80 dark:text-white/80 hover:bg-[#F0F6FF] dark:hover:bg-[#0B1A3A] transition"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy Location Address
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Highlights Strip: Main Guests, Activities & Multi-Event Lineup */}
      {((event.mainGuests && event.mainGuests.length > 0) ||
        (event.activities && event.activities.length > 0) ||
        (event.subEvents && event.subEvents.length > 0)) && (
        <div className="rounded-3xl border border-[#D6E6FF] dark:border-[#2B7FFF]/25 bg-white dark:bg-[#13224A] p-4 sm:p-5 space-y-4">
          {event.mainGuests && event.mainGuests.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#1A6BFF] dark:text-[#2B7FFF] inline-flex items-center gap-1.5">
                <Mic2 className="h-3.5 w-3.5" />
                Main Guests &amp; Headliners
              </p>
              <div className="flex flex-wrap gap-2">
                {event.mainGuests.map((mg) => (
                  <span
                    key={mg.id}
                    className="inline-flex items-center gap-2 rounded-full border border-[#D6E6FF] dark:border-[#2B7FFF]/35 bg-[#F0F6FF] dark:bg-[#0B1A3A] px-3.5 py-1.5 text-xs font-extrabold text-[#0A1E5C] dark:text-white"
                  >
                    {mg.name}
                    <span className="rounded-full bg-[#1A6BFF] px-2 py-0.5 text-[10px] font-extrabold text-white">
                      {mg.role}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {event.activities && event.activities.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#1A6BFF] dark:text-[#2B7FFF] inline-flex items-center gap-1.5">
                <Tag className="h-3.5 w-3.5" />
                Planned Activities
              </p>
              <div className="flex flex-wrap gap-1.5">
                {event.activities.map((act) => (
                  <span
                    key={act}
                    className="rounded-full border border-[#1A6BFF]/35 bg-[#1A6BFF]/10 dark:bg-[#1A6BFF]/20 px-3 py-1 text-xs font-bold text-[#1A6BFF] dark:text-blue-200"
                  >
                    {act}
                  </span>
                ))}
              </div>
            </div>
          )}

          {event.subEvents && event.subEvents.length > 0 && (
            <div className="space-y-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#1A6BFF] dark:text-[#2B7FFF] inline-flex items-center gap-1.5">
                <CalendarPlus className="h-3.5 w-3.5" />
                Events in This Room ({event.subEvents.length})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {event.subEvents.map((se) => (
                  <div
                    key={se.id}
                    className="rounded-2xl border border-[#D6E6FF] dark:border-[#2B7FFF]/25 bg-[#F0F6FF]/70 dark:bg-[#0B1A3A] px-3.5 py-2.5"
                  >
                    <p className="text-xs sm:text-sm font-extrabold text-[#0A1E5C] dark:text-white">
                      {se.title}
                    </p>
                    <p className="text-[11px] text-[#0A1E5C]/65 dark:text-white/65 mt-0.5">
                      {formatDateShort(se.date)}
                      {se.time ? ` • ${se.time}` : ''}
                      {se.location ? ` • ${se.location}` : ''}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Room Tabs: Guests | Budget | Media | Chat — horizontally scrollable on narrow phones */}
      <div className="flex overflow-x-auto sm:grid sm:grid-cols-4 gap-1.5 sm:gap-2 rounded-2xl border border-[#D6E6FF] dark:border-[#2B7FFF]/25 bg-white dark:bg-[#13224A] p-1.5">
        {(
          [
            { id: 'guests', label: 'Guests', icon: Users, count: normalizedGuests.length },
            { id: 'budget', label: 'Budget', icon: Wallet },
            { id: 'media', label: 'Media', icon: ImageIcon, count: media.length },
            {
              id: 'chat',
              label: 'Chat',
              icon: MessageCircle,
              badge: event.unreadCount,
            },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onTabChange(t.id)}
              className={`shrink-0 min-w-[92px] sm:min-w-0 flex-1 flex items-center justify-center gap-1.5 sm:gap-2 rounded-xl py-2.5 px-3 sm:px-2 text-xs sm:text-sm font-extrabold whitespace-nowrap transition-colors duration-150 ${
                active
                  ? 'bg-[#1A6BFF] text-white shadow-sm'
                  : 'text-[#0A1E5C]/70 dark:text-white/70 hover:bg-[#F0F6FF] dark:hover:bg-[#1A2D5E]'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 sm:gap-2">
                <Icon className="h-4 w-4 shrink-0" />
                <span>{t.label}</span>
                {'badge' in t && t.badge && t.badge > 0 ? (
                  <span
                    className={`flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-extrabold ${
                      active ? 'bg-white text-[#1A6BFF]' : 'bg-[#1A6BFF] text-white'
                    }`}
                  >
                    {t.badge}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: GUESTS */}
      {activeTab === 'guests' && (() => {
        const isDirectPayout =
          event.payoutType === 'till_direct' ||
          event.payoutType === 'paybill_direct' ||
          event.payoutType === 'bank_direct';
        const directBadgeLabel =
          event.payoutType === 'till_direct'
            ? 'Direct to Host Till'
            : event.payoutType === 'paybill_direct'
            ? 'Direct to Host Paybill'
            : 'Direct to Host Bank';

        return (
        <div className="space-y-4">
          {/* Room Wallet + Automatic Host M-PESA Withdrawal Card (ONLY for room_wallet events) */}
          {!isDirectPayout && (
            <RoomWalletCard
              event={event}
              user={user}
              isHost={isHost}
              refreshKey={walletRefreshKey}
              onShowToast={onShowToast}
            />
          )}

          {/* Pay via M-PESA Card — 100% Verified ProwlPay M-PESA STK Push ONLY */}
          {(event.mpesaNumber || event.hostMpesaPhone || event.payoutAccount || event.costPerPerson > 0) && (
            <div className="rounded-3xl border border-emerald-500/35 bg-gradient-to-r from-emerald-500/10 via-white to-[#F0F6FF] dark:from-emerald-500/15 dark:via-[#13224A] dark:to-[#0B1A3A] p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500 text-white shadow-sm">
                    <Smartphone className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                        {isDirectPayout
                          ? `${directBadgeLabel} · Zero Service Fee`
                          : 'Room Wallet · Instant M-PESA STK Push'}
                      </span>
                      {!isDirectPayout && isHost && onUpdateRoom && (
                        <button
                          type="button"
                          onClick={() => setEditingPayout((v) => !v)}
                          className="inline-flex items-center gap-1 rounded-full border border-[#D6E6FF] dark:border-[#2B7FFF]/35 bg-white dark:bg-[#0B1A3A] px-2.5 py-0.5 text-[10px] font-extrabold text-[#1A6BFF] dark:text-[#2B7FFF] hover:border-[#1A6BFF] transition"
                        >
                          <Pencil className="h-2.5 w-2.5" />
                          {editingPayout ? 'Close' : 'Edit Payout Phone'}
                        </button>
                      )}
                    </div>

                    <div className="mt-1 flex items-center gap-2 flex-wrap">
                      <p className="text-lg sm:text-xl font-extrabold text-[#0A1E5C] dark:text-white tracking-wide">
                        {formatKES(event.costPerPerson)}{' '}
                        <span className="text-xs font-bold text-[#0A1E5C]/60 dark:text-white/60">
                          / person
                        </span>
                      </p>
                      {(event.payoutAccount || event.hostMpesaPhone || event.mpesaNumber) && (
                        <button
                          type="button"
                          onClick={handleCopyMpesa}
                          title="Copy host payout number"
                          aria-label="Copy host payout number"
                          className="inline-flex items-center gap-1 rounded-lg border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-white/80 dark:bg-[#0B1A3A] hover:border-emerald-500 px-2 py-1 text-[10px] font-bold text-[#0A1E5C]/70 dark:text-white/75 transition"
                        >
                          {copiedMpesa ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-500" />
                              Copied
                            </>
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      )}
                    </div>

                    <p className="text-xs text-[#0A1E5C]/70 dark:text-white/70 mt-0.5">
                      Host: <span className="font-bold">{event.mpesaName || event.createdBy}</span> ·{' '}
                      {isDirectPayout
                        ? `Funds go directly to ${directBadgeLabel.replace('Direct to ', '')}${
                            event.payoutAccount ? ` (${event.payoutAccount})` : ''
                          }`
                        : 'Verified automatically into this Room Wallet'}
                    </p>

                    <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 mt-1">
                      {isHost
                        ? '✓ You are hosting this room — your spot is automatically confirmed & paid!'
                        : !currentUserGuest && user.memberSince !== 'Preview Mode'
                        ? 'Join this room first so your verified M-PESA STK Push payment is linked to your guest spot.'
                        : currentUserGuest?.paid
                        ? `✓ Payment Verified${currentUserGuest.mpesaCode ? ` (${currentUserGuest.mpesaCode})` : ''} — You are officially In the Event!`
                        : '100% Verified M-PESA STK Push · Powered by ProwlPay'}
                    </p>
                  </div>
                </div>

                <div className="w-full sm:w-auto shrink-0 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  {isHost ? (
                    <span className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 px-5 py-3 text-xs sm:text-sm font-extrabold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" />
                      Host • Paid
                    </span>
                  ) : !currentUserGuest && user.memberSince !== 'Preview Mode' ? (
                    <button
                      type="button"
                      onClick={() => {
                        onJoinRoom?.(event.id);
                      }}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl bg-[#1A6BFF] hover:bg-[#2B7FFF] px-5 py-3 text-xs sm:text-sm font-extrabold text-white shadow-monte transition active:scale-95"
                    >
                      <Users className="h-4 w-4" />
                      Join Room First to Pay
                    </button>
                  ) : currentUserGuest?.paid ? (
                    <span className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 px-5 py-3 text-xs sm:text-sm font-extrabold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" />
                      Verified • In the Event
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (user.memberSince === 'Preview Mode') {
                          onPromptGuestPay?.();
                          return;
                        }
                        if (!currentUserGuest) {
                          onShowToast('Please join this room first before paying.');
                          return;
                        }
                        setStkPayModalOpen(true);
                      }}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 px-6 py-3 text-xs sm:text-sm font-extrabold text-white shadow-lg transition active:scale-95"
                    >
                      <Smartphone className="h-4 w-4" />
                      Pay {formatKES(event.costPerPerson)}
                    </button>
                  )}
                </div>
              </div>

              {/* Inline Host M-PESA Payout Phone Editor */}
              {isHost && editingPayout && (
                <form
                  onSubmit={handleSavePayout}
                  className="rounded-2xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-white dark:bg-[#0B1A3A] p-4 space-y-3"
                >
                  <p className="text-xs font-extrabold text-[#0A1E5C] dark:text-white">
                    Host M-PESA Payout (Room Wallet)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="tel"
                      value={draftPayoutPhone}
                      onChange={(e) => setDraftPayoutPhone(e.target.value)}
                      placeholder="Host M-PESA Phone (e.g. 0712 345 678)"
                      className="rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-[#F0F6FF]/60 dark:bg-[#13224A] px-3 py-2 text-xs text-[#0A1E5C] dark:text-white"
                    />
                    <input
                      type="text"
                      value={draftPayoutName}
                      onChange={(e) => setDraftPayoutName(e.target.value)}
                      placeholder="Host / Recipient Name"
                      className="rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-[#F0F6FF]/60 dark:bg-[#13224A] px-3 py-2 text-xs text-[#0A1E5C] dark:text-white"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingPayout(false)}
                      className="rounded-xl px-3 py-1.5 text-xs font-bold text-[#0A1E5C]/70 dark:text-white/70"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-1.5 text-xs font-extrabold text-white"
                    >
                      Save Payout Phone
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Progress Bar Card */}
          <div className="rounded-3xl border border-[#D6E6FF] dark:border-[#2B7FFF]/25 bg-white dark:bg-[#13224A] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-[#0A1E5C] dark:text-white">
                  Guest Payment Confirmation
                </h2>
                <p className="text-xs text-[#0A1E5C]/65 dark:text-white/65">
                  All guest payments are 100% verified automatically via ProwlPay M-PESA STK Push — no manual SMS codes required.
                </p>
              </div>
              <span className="rounded-full bg-[#F0F6FF] dark:bg-[#0B1A3A] px-3.5 py-1.5 text-xs font-extrabold text-[#1A6BFF] dark:text-[#2B7FFF]">
                {paidGuests.length} of {normalizedGuests.length} Paid ({paidPct}%)
              </span>
            </div>
            <ScrollProgressBar percent={paidPct} heightClass="h-3" />
          </div>

          {/* Search + Filter + Add Guest */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#1A6BFF]" />
              <input
                type="text"
                value={guestSearch}
                onChange={(e) => setGuestSearch(e.target.value)}
                placeholder="Search guest by name or phone..."
                className="w-full rounded-full border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-white dark:bg-[#13224A] pl-10 pr-4 py-2 text-sm text-[#0A1E5C] dark:text-white focus:border-[#1A6BFF] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {(['all', 'paid', 'pending'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setGuestFilter(f)}
                  className={`rounded-full px-4 py-1.5 text-xs font-extrabold capitalize transition ${
                    guestFilter === f
                      ? 'bg-[#1A6BFF] text-white shadow-sm'
                      : 'bg-white dark:bg-[#13224A] border border-[#D6E6FF] dark:border-[#2B7FFF]/30 text-[#0A1E5C]/75 dark:text-white/75 hover:border-[#1A6BFF]'
                  }`}
                >
                  {f}
                </button>
              ))}
              {isHost && (
                <button
                  type="button"
                  onClick={() => setShowAddGuestRow((s) => !s)}
                  className="inline-flex items-center gap-1 rounded-full bg-[#0B2E8F] hover:bg-[#1A6BFF] px-4 py-1.5 text-xs font-extrabold text-white transition"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Guest
                </button>
              )}
            </div>
          </div>

          {showAddGuestRow && (
            <form
              onSubmit={handleQuickAddGuest}
              className="rounded-2xl border border-[#1A6BFF]/40 bg-white dark:bg-[#13224A] p-4 flex flex-col sm:flex-row gap-2.5 animate-slide-up"
            >
              <input
                type="text"
                value={newGuestName}
                onChange={(e) => setNewGuestName(e.target.value)}
                placeholder="Guest Full Name"
                required
                className="flex-1 rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-[#F0F6FF]/60 dark:bg-[#0B1A3A] px-3.5 py-2 text-sm text-[#0A1E5C] dark:text-white focus:border-[#1A6BFF] focus:outline-none"
              />
              <input
                type="tel"
                value={newGuestPhone}
                onChange={(e) => setNewGuestPhone(e.target.value)}
                placeholder="Phone (+254 7XX...)"
                className="flex-1 rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-[#F0F6FF]/60 dark:bg-[#0B1A3A] px-3.5 py-2 text-sm text-[#0A1E5C] dark:text-white focus:border-[#1A6BFF] focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-xl bg-[#1A6BFF] hover:bg-[#2B7FFF] px-5 py-2 text-xs sm:text-sm font-extrabold text-white"
              >
                Save Guest
              </button>
            </form>
          )}

          {/* Guest List with Animated Checkmark Draw-In & Green Row Flash */}
          <div className="space-y-2.5">
            {filteredGuests.map((guest) => {
              const isFlashing = justConfirmedId === guest.id;
              const guestIsHost = isGuestHost(guest);
              return (
                <motion.div
                  key={guest.id}
                  layout
                  animate={
                    isFlashing
                      ? {
                          backgroundColor: [
                            'rgba(16, 185, 129, 0.22)',
                            'rgba(16, 185, 129, 0.0)',
                          ],
                        }
                      : undefined
                  }
                  transition={{ duration: 0.6 }}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border p-4 transition-colors ${
                    guest.paid
                      ? 'border-emerald-500/40 bg-white dark:bg-[#13224A]'
                      : 'border-[#D6E6FF] dark:border-[#2B7FFF]/20 bg-white dark:bg-[#13224A]'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-extrabold text-white shadow-sm"
                      style={{ backgroundColor: guest.avatarColor }}
                    >
                      {guest.initials}
                      {guest.online && (
                        <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-400 ring-2 ring-white dark:ring-[#13224A]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-extrabold text-sm text-[#0A1E5C] dark:text-white truncate">
                          {guest.name}
                        </p>
                        {guest.paid ? (
                          <motion.span
                            initial={{ scale: 0.85, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={SPRING_POP}
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            In the Event
                          </motion.span>
                        ) : guest.paymentStatus === 'submitted' && guest.mpesaCode ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/35 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-700 dark:text-amber-300">
                            <Clock className="h-3 w-3" />
                            Verifying ({guest.mpesaCode})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#F0F6FF] dark:bg-[#0B1A3A] px-2.5 py-0.5 text-[11px] font-bold text-[#0B2E8F] dark:text-[#D6E6FF]">
                            <Clock className="h-3 w-3" />
                            Pending
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#0A1E5C]/60 dark:text-white/60 mt-0.5">
                        {guest.phone} •{' '}
                        <span className="font-bold text-[#1A6BFF] dark:text-[#2B7FFF]">
                          {formatKES(guest.amount)}
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Verified ProwlPay Payment Status & Host Remove Guest */}
                  <div className="flex items-center gap-2 self-start sm:self-center">
                    {guestIsHost ? (
                      <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Host • Paid
                      </span>
                    ) : guest.paid ? (
                      <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Verified via M-PESA
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-[#F0F6FF] dark:bg-[#0B1A3A] px-3 py-1.5 text-xs font-bold text-[#0A1E5C]/70 dark:text-white/70">
                        <Clock className="h-3.5 w-3.5" />
                        Unpaid
                      </span>
                    )}
                    {isHost && !guestIsHost && (
                      <button
                        type="button"
                        onClick={() => onRemoveGuestFromEvent(event.id, guest.id)}
                        title={
                          guest.paid
                            ? `Remove ${guest.name} & refund via M-PESA`
                            : `Remove ${guest.name} from room`
                        }
                        aria-label={`Remove ${guest.name}`}
                        className="rounded-xl border border-red-400/35 bg-red-500/10 hover:bg-red-500/20 p-2 text-red-600 dark:text-red-400 transition"
                      >
                        <UserMinus className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
        );
      })()}

      {/* TAB 2: BUDGET & TRANSPARENT EXPENSE LOG */}
      {activeTab === 'budget' && (
        <div className="space-y-5">
          {/* 3 Summary KPI Cards: Total Collected, Total Spent, Remaining Balance */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="rounded-2xl border border-[#1A6BFF] bg-gradient-to-br from-[#0B2E8F] to-[#1A6BFF] p-5 text-white shadow-monte">
              <p className="text-xs font-bold text-white/80">Total Collected</p>
              <p className="mt-2 text-2xl font-extrabold tracking-tight">
                {formatKES(collectedAmount)}
              </p>
              <p className="mt-1 text-[11px] text-white/80">
                From {paidGuests.length} confirmed guest{paidGuests.length === 1 ? '' : 's'} · {formatKES(event.costPerPerson)}/person
              </p>
            </div>

            <div className="rounded-2xl border border-[#D6E6FF] dark:border-[#2B7FFF]/25 bg-white dark:bg-[#13224A] p-5">
              <p className="text-xs font-bold text-[#0A1E5C]/60 dark:text-white/60">
                Total Spent
              </p>
              <p className="mt-2 text-2xl font-extrabold tracking-tight text-[#0A1E5C] dark:text-white">
                {formatKES(totalSpent)}
              </p>
              <p className="mt-1 text-[11px] font-semibold text-[#1A6BFF] dark:text-[#2B7FFF]">
                Across {expenses.length} logged expense{expenses.length === 1 ? '' : 's'}
              </p>
            </div>

            <div className="rounded-2xl border border-[#D6E6FF] dark:border-[#2B7FFF]/25 bg-white dark:bg-[#13224A] p-5">
              <p className="text-xs font-bold text-[#0A1E5C]/60 dark:text-white/60">
                Remaining Balance
              </p>
              <p
                className={`mt-2 text-2xl font-extrabold tracking-tight ${
                  remainingBalance >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {formatKES(remainingBalance)}
              </p>
              <p className="mt-1 text-[11px] font-semibold text-[#0A1E5C]/60 dark:text-white/60">
                Collected minus Spent
              </p>
            </div>
          </div>

          {/* Visual Spent vs Collected Progress Bar */}
          <div className="rounded-3xl border border-[#D6E6FF] dark:border-[#2B7FFF]/25 bg-white dark:bg-[#13224A] p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs font-bold">
              <span
                className={
                  isOverBudget
                    ? 'text-red-600 dark:text-amber-400'
                    : 'text-[#0A1E5C] dark:text-white'
                }
              >
                Funds Utilized ({spentPct}% of collected
                {isOverBudget ? ' · Over Budget' : ''})
              </span>
              <span
                className={
                  isOverBudget
                    ? 'text-red-600 dark:text-amber-400'
                    : 'text-[#1A6BFF] dark:text-[#2B7FFF]'
                }
              >
                {formatKES(totalSpent)} / {formatKES(collectedAmount)}
              </span>
            </div>
            <ScrollProgressBar
              percent={spentPct}
              heightClass="h-3"
              barClassName={
                isOverBudget
                  ? 'bg-gradient-to-r from-amber-500 to-red-500'
                  : 'bg-gradient-to-r from-[#1A6BFF] to-[#2B7FFF]'
              }
            />
          </div>

          {/* Transparent Expense Log */}
          <div className="rounded-3xl border border-[#D6E6FF] dark:border-[#2B7FFF]/25 bg-white dark:bg-[#13224A] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-[#0A1E5C] dark:text-white inline-flex items-center gap-2">
                  <Receipt className="h-4 w-4 text-[#1A6BFF]" />
                  Itemized Expense Log
                </h3>
                <p className="text-xs text-[#0A1E5C]/60 dark:text-white/60">
                  Every shilling spent is visible to the squad for full transparency.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowExpenseForm((s) => !s)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1A6BFF] hover:bg-[#2B7FFF] px-4 py-2 text-xs font-extrabold text-white shadow-sm transition active:scale-95"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Expense
              </button>
            </div>

            {showExpenseForm && (
              <form
                onSubmit={handleAddExpenseSubmit}
                className="rounded-2xl border border-[#1A6BFF]/35 bg-[#F0F6FF]/70 dark:bg-[#0B1A3A] p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 animate-slide-up"
              >
                <input
                  type="text"
                  required
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                  placeholder="Expense title (e.g. Van fuel)"
                  className="lg:col-span-2 rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-white dark:bg-[#13224A] px-3 py-2 text-xs sm:text-sm text-[#0A1E5C] dark:text-white focus:border-[#1A6BFF] focus:outline-none"
                />
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                  className="rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-white dark:bg-[#13224A] px-3 py-2 text-xs sm:text-sm font-bold text-[#0A1E5C] dark:text-white focus:outline-none"
                >
                  <option value="Transport">Transport</option>
                  <option value="Accommodation">Accommodation</option>
                  <option value="Food & Drinks">Food &amp; Drinks</option>
                  <option value="Decor">Decor</option>
                  <option value="Other">Other</option>
                </select>
                <input
                  type="number"
                  required
                  min={1}
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="Amount (KES)"
                  className="rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-white dark:bg-[#13224A] px-3 py-2 text-xs sm:text-sm text-[#0A1E5C] dark:text-white focus:border-[#1A6BFF] focus:outline-none"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={expPaidBy}
                    onChange={(e) => setExpPaidBy(e.target.value)}
                    placeholder="Paid by"
                    className="min-w-0 flex-1 rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-white dark:bg-[#13224A] px-3 py-2 text-xs sm:text-sm text-[#0A1E5C] dark:text-white focus:border-[#1A6BFF] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="shrink-0 rounded-xl bg-[#1A6BFF] hover:bg-[#2B7FFF] px-4 py-2 text-xs font-extrabold text-white"
                  >
                    Save
                  </button>
                </div>
              </form>
            )}

            {expenses.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#D6E6FF] dark:border-[#2B7FFF]/25 p-6 text-center text-xs text-[#0A1E5C]/60 dark:text-white/60">
                No expenses logged yet. Click <strong>+ Add Expense</strong> to track transport, accommodation, food, and decor spend.
              </div>
            ) : (
              <div className="divide-y divide-[#D6E6FF]/70 dark:divide-[#2B7FFF]/15">
                {expenses.map((ex) => (
                  <div
                    key={ex.id}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-extrabold text-[#0A1E5C] dark:text-white truncate">
                          {ex.title}
                        </p>
                        <span className="rounded-full bg-[#F0F6FF] dark:bg-[#0B1A3A] border border-[#D6E6FF] dark:border-[#2B7FFF]/25 px-2.5 py-0.5 text-[10px] font-bold text-[#1A6BFF] dark:text-[#2B7FFF]">
                          {ex.category}
                        </span>
                      </div>
                      <p className="text-xs text-[#0A1E5C]/60 dark:text-white/60 mt-0.5">
                        Paid by {ex.paidBy}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="text-sm font-extrabold text-[#0A1E5C] dark:text-white">
                        {formatKES(ex.amount)}
                      </span>
                      {isHost && (
                        <button
                          type="button"
                          onClick={() => onDeleteExpense(event.id, ex.id)}
                          aria-label={`Delete ${ex.title}`}
                          className="rounded-lg p-1.5 text-red-500 hover:bg-red-500/10 transition"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-3xl border border-[#D6E6FF] dark:border-[#2B7FFF]/25 bg-white dark:bg-[#13224A] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-[#0A1E5C] dark:text-white">
                  Room Budget &amp; Guest Capacity
                </h3>
                <p className="text-xs text-[#0A1E5C]/60 dark:text-white/60">
                  Target Budget: <strong>{formatKES(event.totalBudget)}</strong> · Max Guests:{' '}
                  <strong>{event.maxGuests.toLocaleString()}</strong> ·{' '}
                  <strong>{formatKES(event.costPerPerson)}/person</strong>
                </p>
              </div>
              {isHost && onUpdateRoom && (
                <button
                  type="button"
                  onClick={() => {
                    setEditBudgetValue(String(event.totalBudget));
                    setEditMaxGuestsValue(String(event.maxGuests));
                    setEditingBudget((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/35 bg-[#F0F6FF] dark:bg-[#0B1A3A] hover:border-[#1A6BFF] px-3.5 py-2 text-xs font-extrabold text-[#0A1E5C] dark:text-white transition"
                >
                  <Pencil className="h-3.5 w-3.5 text-[#1A6BFF]" />
                  {editingBudget ? 'Cancel' : 'Edit Budget & Guests'}
                </button>
              )}
            </div>

            {editingBudget && (
              <form
                onSubmit={handleSaveBudgetSettings}
                className="rounded-2xl border border-[#1A6BFF]/35 bg-[#F0F6FF]/70 dark:bg-[#0B1A3A] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 animate-slide-up"
              >
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#0A1E5C]/70 dark:text-white/70 mb-1">
                    Total Budget (KES)
                  </label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={editBudgetValue}
                    onChange={(e) => setEditBudgetValue(e.target.value)}
                    className="w-full rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-white dark:bg-[#13224A] px-3 py-2 text-sm font-bold text-[#0A1E5C] dark:text-white focus:border-[#1A6BFF] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[#0A1E5C]/70 dark:text-white/70 mb-1">
                    Max Guests (up to 1,000,000+)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10000000}
                    required
                    value={editMaxGuestsValue}
                    onChange={(e) => setEditMaxGuestsValue(e.target.value)}
                    className="w-full rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-white dark:bg-[#13224A] px-3 py-2 text-sm font-bold text-[#0A1E5C] dark:text-white focus:border-[#1A6BFF] focus:outline-none"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-[#1A6BFF] hover:bg-[#2B7FFF] px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-sm transition"
                  >
                    Save Budget Changes
                  </button>
                </div>
              </form>
            )}

            {budgetEntries.some(([, amount]) => amount > 0) && (
              <div className="space-y-3 pt-1">
                {budgetEntries
                  .filter(([, amount]) => amount > 0)
                  .map(([category, amount]) => {
                    const pct =
                      event.totalBudget > 0
                        ? Math.round((amount / event.totalBudget) * 100)
                        : 0;
                    return (
                      <div key={category} className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs sm:text-sm font-bold">
                          <span className="text-[#0A1E5C] dark:text-white">{category}</span>
                          <span className="text-[#1A6BFF] dark:text-[#2B7FFF]">
                            {formatKES(amount)}{' '}
                            <span className="text-[#0A1E5C]/50 dark:text-white/50 font-semibold">
                              ({pct}%)
                            </span>
                          </span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-[#F0F6FF] dark:bg-[#0A1430] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#0B2E8F] via-[#1A6BFF] to-[#2B7FFF] transition-all duration-500"
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MEDIA */}
      {activeTab === 'media' && (
        <div className="space-y-5">
          {/* Upload Dropzone */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleMediaFiles(e.dataTransfer.files);
            }}
            className="rounded-3xl border-2 border-dashed border-[#1A6BFF]/45 dark:border-[#2B7FFF]/45 bg-white dark:bg-[#13224A] p-7 text-center space-y-3"
          >
            <input
              ref={mediaInputRef}
              type="file"
              accept="image/*,video/*"
              multiple
              onChange={(e) => handleMediaFiles(e.target.files)}
              className="hidden"
            />
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F0F6FF] dark:bg-[#0B1A3A] text-[#1A6BFF] dark:text-[#2B7FFF]">
              <UploadCloud className="h-7 w-7" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-[#0A1E5C] dark:text-white">
                Drop photos &amp; videos from this event here
              </h3>
              <p className="text-xs text-[#0A1E5C]/65 dark:text-white/65 mt-1">
                All event photos &amp; videos are saved directly to this room and your Monte Media Vault.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => mediaInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl bg-[#1A6BFF] hover:bg-[#2B7FFF] px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-sm transition"
              >
                <UploadCloud className="h-4 w-4" />
                Choose Photos or Videos
              </button>
            </div>
          </div>

          {/* Media Grid */}
          {media.length === 0 ? (
            <div className="rounded-2xl border border-[#D6E6FF] dark:border-[#2B7FFF]/20 bg-white dark:bg-[#13224A] p-8 text-center text-sm text-[#0A1E5C]/60 dark:text-white/60">
              No media uploaded to this room yet. Drop your first photo or video above!
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {media.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectMedia(item)}
                  className="group relative aspect-[4/3] overflow-hidden rounded-2xl border border-[#D6E6FF] dark:border-[#2B7FFF]/25 bg-[#0B2E8F] text-left shadow-sm"
                >
                  <img
                    src={item.thumbnail}
                    alt={item.title}
                    className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0A1430]/85 via-transparent to-transparent" />
                    {onDeleteMedia && (isHost || item.uploadedBy === user.name) && (
                      <span
                        role="button"
                        tabIndex={0}
                        title="Delete media"
                        aria-label={`Delete ${item.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteMedia(item.id);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            onDeleteMedia(item.id);
                          }
                        }}
                        className="absolute top-2 right-2 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-red-600/85 hover:bg-red-600 text-white shadow backdrop-blur-sm transition"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </span>
                    )}
                    {item.type === 'video' && (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1A6BFF]/90 text-white shadow-lg ring-4 ring-white/30">
                        <Play className="h-5 w-5 fill-white ml-0.5" />
                      </span>
                    </div>
                  )}
                  <div className="absolute bottom-2.5 left-3 right-3">
                    <p className="truncate text-xs font-bold text-white">{item.title}</p>
                    <p className="truncate text-[10px] text-white/75">
                      {item.uploadedBy} • {item.uploadedAt}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: CHAT */}
      {activeTab === 'chat' && (
        <EventChatRoom
          event={event}
          messages={messages}
          media={media}
          user={user}
          isHost={isHost}
          typingUser={typingUser}
          onSendMessage={onSendMessage}
          onToggleReaction={onToggleReaction}
          onTogglePin={onTogglePin}
          onAddGuestToEvent={onAddGuestToEvent}
          onSelectMedia={onSelectMedia}
          onShowToast={onShowToast}
        />
      )}

      {/* Guest Exit Room & Automatic Refund Confirmation Modal */}
      {leaveConfirmOpen &&
        currentUserGuest &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-[#0A1430]/75 backdrop-blur-sm p-4"
            onClick={() => {
              if (!leavingRoom) setLeaveConfirmOpen(false);
            }}
          >
            <div
              className="animate-slide-up w-full max-w-md rounded-3xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 bg-white dark:bg-[#13224A] p-6 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-500">
                    <LogOut className="h-5 w-5" />
                  </span>
                  <div>
                    <h3 className="text-base font-extrabold text-[#0A1E5C] dark:text-white">
                      Exit {event.name}?
                    </h3>
                    <p className="text-xs text-[#0A1E5C]/60 dark:text-white/60">
                      {currentUserGuest.paid
                        ? 'Your payment will be automatically refunded via M-PESA'
                        : 'You will be removed from the guest list'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={leavingRoom}
                  onClick={() => setLeaveConfirmOpen(false)}
                  className="rounded-full p-1.5 text-[#0A1E5C]/60 dark:text-white/60 hover:bg-[#F0F6FF] dark:hover:bg-[#1A2D5E]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {currentUserGuest.paid ? (
                <div className="space-y-3">
                  <p className="text-xs text-[#0A1E5C]/80 dark:text-white/80 leading-relaxed">
                    Your contribution of{' '}
                    <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                      {formatKES(currentUserGuest.amount || event.costPerPerson)}
                    </span>{' '}
                    will be refunded straight to your M-PESA number below via ProwlPay B2C.
                  </p>
                  <div>
                    <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[#0A1E5C]/70 dark:text-white/70 mb-1">
                      M-PESA Refund Phone Number
                    </label>
                    <input
                      type="tel"
                      value={leaveRefundPhone}
                      onChange={(e) => setLeaveRefundPhone(e.target.value)}
                      placeholder="07XX XXX XXX or 01XX XXX XXX"
                      className="w-full rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/35 bg-[#F0F6FF]/60 dark:bg-[#0B1A3A] px-3.5 py-2.5 text-sm font-bold text-[#0A1E5C] dark:text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#0A1E5C]/75 dark:text-white/75 leading-relaxed">
                  Are you sure you want to leave <strong>{event.name}</strong>? You can always rejoin later using the invite link.
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={leavingRoom}
                  onClick={() => setLeaveConfirmOpen(false)}
                  className="rounded-xl border border-[#D6E6FF] dark:border-[#2B7FFF]/30 px-4 py-2 text-xs font-bold text-[#0A1E5C] dark:text-white"
                >
                  Stay in Room
                </button>
                <button
                  type="button"
                  disabled={leavingRoom || (currentUserGuest.paid && leaveRefundPhone.trim().length < 9)}
                  onClick={async () => {
                    if (!onLeaveRoom) return;
                    setLeavingRoom(true);
                    try {
                      await onLeaveRoom(event.id, leaveRefundPhone.trim());
                      setLeaveConfirmOpen(false);
                    } finally {
                      setLeavingRoom(false);
                    }
                  }}
                  className="rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 px-5 py-2 text-xs font-extrabold text-white shadow-sm transition"
                >
                  {leavingRoom
                    ? currentUserGuest.paid
                      ? 'Refunding & Exiting…'
                      : 'Exiting…'
                    : currentUserGuest.paid
                    ? `Exit & Refund ${formatKES(currentUserGuest.amount || event.costPerPerson)}`
                    : 'Yes, Exit Room'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ProwlPay M-PESA STK Push Modal */}
      <MpesaStkPayModal
        open={stkPayModalOpen}
        event={event}
        user={user}
        onClose={() => setStkPayModalOpen(false)}
        onPaymentConfirmed={(ref) => {
          setWalletRefreshKey((k) => k + 1);
          onMpesaPaymentConfirmed?.(event.id, ref);
        }}
      />
    </div>
  );
};
