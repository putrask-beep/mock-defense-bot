'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import ReactMarkdown, { type Components } from 'react-markdown';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Clock,
  FileText,
  Flame,
  GraduationCap,
  Lightbulb,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  Mic,
  Plus,
  RotateCcw,
  Scale,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  isSupabaseConfigured,
  supabase,
  type DefenseAction,
  type DefenseMode,
  type DefenseStrictness,
} from '@/lib/supabase';

interface DefenseSessionRow {
  id: string;
  user_id: string;
  mode: DefenseMode;
  strictness: DefenseStrictness;
  topic: string;
  document_name: string | null;
  document_context: string | null;
  status: 'ongoing' | 'completed';
  final_score: number | null;
  created_at: string;
}

interface ParsedDocumentState {
  documentName: string;
  documentContext: string;
  charCount: number;
  originalLength: number;
  truncated: boolean;
}

interface DefenseMessageRow {
  id: string;
  session_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  latency_ms: number | null;
  created_at: string;
}

interface DefenseApiResponse {
  reply: string;
  latencyMs: number;
  finalScore: number | null;
  modelUsed: string;
  error?: string;
}

const QUICK_EXAMPLES: Array<{
  label: string;
  mode: DefenseMode;
  topic: string;
}> = [
  {
    label: 'Proposal Sistem Informasi',
    mode: 'sidang',
    topic:
      'Rancang Bangun Sistem Informasi Manajemen Tugas Akhir dan Bimbingan Akademik Berbasis Web Menggunakan Metode Agile Scrum',
  },
  {
    label: 'Proposal Sistem Web / Cloud',
    mode: 'sidang',
    topic:
      'Analisis Performa dan Skalabilitas Arsitektur Serverless pada Aplikasi Web Cloud Computing Menggunakan Next.js dan Supabase',
  },
  {
    label: 'Posisi IT System Analyst',
    mode: 'wawancara',
    topic:
      'IT System Analyst — Analisis Kebutuhan Bisnis, Pemodelan BPMN & ERD, serta Integrasi API Sistem Enterprise',
  },
];

type FailedChatAction =
  | { type: 'reply'; text: string; userMessageSaved: boolean }
  | { type: 'evaluate' }
  | null;

const markdownComponents: Components = {
  p: ({ children }) => (
    <p className="mb-2.5 last:mb-0 leading-relaxed text-[#1E293B]">{children}</p>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-[#0F172A]">{children}</strong>
  ),
  em: ({ children }) => <em className="italic text-[#334155]">{children}</em>,
  ul: ({ children }) => (
    <ul className="list-disc pl-5 mb-2.5 space-y-1.5 last:mb-0 text-[#1E293B]">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="list-decimal pl-5 mb-2.5 space-y-1.5 last:mb-0 text-[#1E293B]">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  h1: ({ children }) => (
    <h1 className="text-base font-bold text-[#0F172A] mb-2 mt-1">{children}</h1>
  ),
  h2: ({ children }) => (
    <h2 className="text-sm font-bold text-[#1D4ED8] mb-1.5 mt-1">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="text-sm font-semibold text-[#0F172A] mb-1.5 mt-1">{children}</h3>
  ),
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-[#2563EB] bg-[#EFF6FF]/60 pl-3 py-1 rounded-r-lg italic text-[#334155] my-2">
      {children}
    </blockquote>
  ),
  code: ({ children }) => (
    <code className="bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded text-[#1D4ED8] font-mono text-xs">
      {children}
    </code>
  ),
};

interface ParsedEvaluationSections {
  scoreText: string | null;
  scoreNumber: number | null;
  summary: string | null;
  strengths: string | null;
  weaknesses: string | null;
  recommendations: string | null;
}

function parseEvaluationReport(content: string): ParsedEvaluationSections | null {
  const headerRegex =
    /(?:^|\n)\s*(?:#{1,3}\s*)?\*{0,2}(Skor Akhir|Ringkasan Performa|Kekuatan Jawaban|Kelemahan\s*(?:&|dan)\s*Celah Kritis|Rekomendasi Perbaikan)\*{0,2}\s*:?\*{0,2}/gi;

  const matches = Array.from(content.matchAll(headerRegex));
  if (matches.length < 2) {
    return null;
  }

  const sections: Record<string, string> = {};
  for (let i = 0; i < matches.length; i += 1) {
    const current = matches[i];
    const next = matches[i + 1];
    const rawLabel = current[1].toLowerCase();
    const startIdx = (current.index ?? 0) + current[0].length;
    const endIdx = next ? next.index ?? content.length : content.length;
    const body = content.slice(startIdx, endIdx).trim();

    if (rawLabel.includes('skor')) {
      sections.score = body;
    } else if (rawLabel.includes('ringkasan')) {
      sections.summary = body;
    } else if (rawLabel.includes('kekuatan')) {
      sections.strengths = body;
    } else if (rawLabel.includes('kelemahan')) {
      sections.weaknesses = body;
    } else if (rawLabel.includes('rekomendasi')) {
      sections.recommendations = body;
    }
  }

  const scoreMatch = (sections.score ?? content).match(/\b(\d{1,3})\s*\/\s*100\b/);
  const scoreNumber = scoreMatch ? Math.min(100, Math.max(0, Number(scoreMatch[1]))) : null;

  return {
    scoreText: sections.score || (scoreNumber !== null ? `${scoreNumber}/100` : null),
    scoreNumber,
    summary: sections.summary ?? null,
    strengths: sections.strengths ?? null,
    weaknesses: sections.weaknesses ?? null,
    recommendations: sections.recommendations ?? null,
  };
}

function EvaluationReportCard({
  report,
  fallbackScore,
}: {
  report: ParsedEvaluationSections;
  fallbackScore: number | null;
}) {
  const effectiveScore = report.scoreNumber ?? fallbackScore;
  const scoreTone =
    effectiveScore !== null && effectiveScore < 60
      ? {
          badge: 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]',
          banner: 'from-[#ECFDF5] via-white to-[#EFF6FF]',
          scorePill: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
        }
      : effectiveScore !== null && effectiveScore < 75
        ? {
            badge: 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1D4ED8]',
            banner: 'from-[#ECFDF5] via-white to-[#EFF6FF]',
            scorePill: 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]',
          }
        : {
            badge: 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]',
            banner: 'from-[#ECFDF5] via-white to-[#EFF6FF]',
            scorePill: 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]',
          };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
      {/* Header Rapor Akademik */}
      <div
        className={`px-5 py-4 bg-gradient-to-r ${scoreTone.banner} border-b border-slate-200 flex flex-wrap items-center justify-between gap-3`}
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] flex items-center justify-center text-[#065F46] shrink-0">
            <Award className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#065F46]">
              Laporan Evaluasi Akhir
            </p>
            <h3 className="text-sm sm:text-base font-bold text-[#0F172A]">
              Hasil Penilaian Penguji
            </h3>
          </div>
        </div>

        <div
          className={`inline-flex items-baseline gap-1.5 px-3.5 py-1.5 rounded-xl border font-bold ${scoreTone.scorePill}`}
        >
          <span className="text-xs font-semibold uppercase tracking-wide opacity-80">
            Skor Akhir
          </span>
          <span className="text-xl leading-none">
            {effectiveScore !== null ? effectiveScore : '-'}
          </span>
          <span className="text-xs font-semibold opacity-75">/100</span>
        </div>
      </div>

      {/* Bagian Isi Evaluasi */}
      <div className="p-5 space-y-4">
        {report.summary && (
          <section className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-4">
            <div className="flex items-center gap-2 mb-2 text-[#1D4ED8]">
              <BookOpen className="w-4 h-4 shrink-0" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#0F172A]">
                Ringkasan Performa
              </h4>
            </div>
            <div className="text-sm leading-relaxed text-[#1E293B] break-words">
              <ReactMarkdown components={markdownComponents}>
                {report.summary}
              </ReactMarkdown>
            </div>
          </section>
        )}

        {report.strengths && (
          <section className="rounded-xl bg-[#ECFDF5]/70 border border-[#A7F3D0] p-4">
            <div className="flex items-center gap-2 mb-2 text-[#065F46]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <h4 className="text-xs font-bold uppercase tracking-wider">
                Kekuatan Jawaban
              </h4>
            </div>
            <div className="text-sm leading-relaxed text-[#0F172A] break-words">
              <ReactMarkdown components={markdownComponents}>
                {report.strengths}
              </ReactMarkdown>
            </div>
          </section>
        )}

        {report.weaknesses && (
          <section className="rounded-xl bg-[#FFFBEB]/85 border border-[#FDE68A] p-4">
            <div className="flex items-center gap-2 mb-2 text-[#B45309]">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <h4 className="text-xs font-bold uppercase tracking-wider">
                Kelemahan &amp; Celah Kritis
              </h4>
            </div>
            <div className="text-sm leading-relaxed text-[#0F172A] break-words">
              <ReactMarkdown components={markdownComponents}>
                {report.weaknesses}
              </ReactMarkdown>
            </div>
          </section>
        )}

        {report.recommendations && (
          <section className="rounded-xl bg-[#EFF6FF]/75 border border-[#BFDBFE] p-4">
            <div className="flex items-center gap-2 mb-2 text-[#1D4ED8]">
              <Lightbulb className="w-4 h-4 shrink-0" />
              <h4 className="text-xs font-bold uppercase tracking-wider">
                Rekomendasi Perbaikan
              </h4>
            </div>
            <div className="text-sm leading-relaxed text-[#0F172A] break-words">
              <ReactMarkdown components={markdownComponents}>
                {report.recommendations}
              </ReactMarkdown>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

export default function HomePage() {
  // Auth state
  const [authSession, setAuthSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);

  // Navigation & layout state
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Sessions & messages state
  const [sessions, setSessions] = useState<DefenseSessionRow[]>([]);
  const [loadedUserId, setLoadedUserId] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<DefenseSessionRow | null>(null);
  const [messages, setMessages] = useState<DefenseMessageRow[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);

  // Setup simulation state
  const [mode, setMode] = useState<DefenseMode>('sidang');
  const [strictness, setStrictness] = useState<DefenseStrictness>('kritis');
  const [topic, setTopic] = useState('');
  const [uploadedDoc, setUploadedDoc] = useState<ParsedDocumentState | null>(
    null
  );
  const [docUploading, setDocUploading] = useState(false);
  const [scanPhase, setScanPhase] = useState<'reading' | 'extracting'>(
    'reading'
  );
  const [docError, setDocError] = useState<string | null>(null);
  const [startingSimulation, setStartingSimulation] = useState(false);

  // Active chat state
  const [answerInput, setAnswerInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [lastFailedAction, setLastFailedAction] =
    useState<FailedChatAction>(null);
  const [setupError, setSetupError] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const shouldTranscribeRef = useRef(true);

  useEffect(() => {
    let active = true;

    async function initAuth() {
      if (!isSupabaseConfigured) {
        if (active) {
          setAuthLoading(false);
        }
        return;
      }

      const { data } = await supabase.auth.getSession();
      if (active) {
        setAuthSession(data.session ?? null);
        setAuthLoading(false);
      }
    }

    initAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setAuthSession(nextSession);
      if (!nextSession) {
        setSessions([]);
        setLoadedUserId(null);
        setActiveSession(null);
        setMessages([]);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const sessionsLoading =
    Boolean(authSession?.user?.id) && loadedUserId !== authSession?.user?.id;

  useEffect(() => {
    const userId = authSession?.user?.id;
    if (!userId) {
      return;
    }

    let active = true;

    async function fetchUserSessions(currentUserId: string) {
      const { data, error } = await supabase
        .from('defense_sessions')
        .select('*')
        .eq('user_id', currentUserId)
        .order('created_at', { ascending: false });

      if (active) {
        if (!error && data) {
          setSessions(data as DefenseSessionRow[]);
        }
        setLoadedUserId(currentUserId);
      }
    }

    void fetchUserSessions(userId);

    return () => {
      active = false;
    };
  }, [authSession?.user?.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, aiLoading, evaluating]);

  useEffect(() => {
    if (!docUploading) {
      return;
    }

    const timer = setTimeout(() => {
      setScanPhase('extracting');
    }, 650);

    return () => {
      clearTimeout(timer);
      setScanPhase('reading');
    };
  }, [docUploading]);

  const averageLatencyMs = useMemo(() => {
    const latencies = messages
      .filter(
        (msg) => msg.role === 'assistant' && typeof msg.latency_ms === 'number'
      )
      .map((msg) => msg.latency_ms as number);

    if (latencies.length === 0) {
      return null;
    }

    const total = latencies.reduce((sum, value) => sum + value, 0);
    return Math.round(total / latencies.length);
  }, [messages]);

  async function getFreshAccessToken(): Promise<string> {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token ?? authSession?.access_token;
    if (!token) {
      throw new Error('Sesi login tidak ditemukan. Silakan masuk kembali.');
    }
    return token;
  }

  async function callDefenseApi(payload: {
    mode: DefenseMode;
    strictness: DefenseStrictness;
    topic: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    action: DefenseAction;
    documentName?: string | null;
    documentContext?: string | null;
  }): Promise<DefenseApiResponse> {
    const accessToken = await getFreshAccessToken();

    const response = await fetch('/api/defense', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    });

    const data = (await response.json()) as DefenseApiResponse;
    if (!response.ok) {
      throw new Error(data.error || 'Gagal mendapatkan respons dari penguji AI.');
    }

    return data;
  }

  async function handleAuthSubmit(event: React.FormEvent) {
    event.preventDefault();
    setAuthError(null);
    setAuthSuccess(null);

    if (!isSupabaseConfigured) {
      setAuthError(
        'Environment Supabase belum diisi di .env.local. Isi NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY terlebih dahulu.'
      );
      return;
    }

    const trimmedEmail = email.trim();
    const trimmedPassword = password.trim();

    if (!trimmedEmail || !trimmedPassword) {
      setAuthError('Email dan password wajib diisi dan tidak boleh kosong.');
      return;
    }

    if (authTab === 'register' && trimmedPassword.length < 6) {
      setAuthError('Password pendaftaran minimal 6 karakter.');
      return;
    }

    setAuthSubmitting(true);

    try {
      if (authTab === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password: trimmedPassword,
        });
        if (error) {
          setAuthError(error.message);
        } else {
          setPassword('');
        }
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password: trimmedPassword,
        });
        if (error) {
          setAuthError(error.message);
        } else if (data.session) {
          setAuthSuccess('Akun berhasil dibuat dan Anda telah masuk.');
          setPassword('');
        } else {
          setAuthSuccess(
            'Pendaftaran berhasil! Silakan periksa kotak masuk email Anda untuk verifikasi, lalu masuk.'
          );
          setAuthTab('login');
          setPassword('');
        }
      }
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Terjadi kesalahan saat autentikasi.'
      );
    } finally {
      setAuthSubmitting(false);
    }
  }

  function stopRecordingResources(discardAudio: boolean) {
    if (discardAudio) {
      shouldTranscribeRef.current = false;
    }
    if (recordingTimerRef.current) {
      clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    mediaRecorderRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (discardAudio) {
      setIsRecording(false);
      setRecordingSeconds(0);
    }
  }

  useEffect(() => {
    return () => {
      stopRecordingResources(true);
    };
  }, []);

  async function handleLogout() {
    stopRecordingResources(true);
    await supabase.auth.signOut();
    setActiveSession(null);
    setMessages([]);
    setSidebarOpen(false);
  }

  function handleNewSimulation() {
    stopRecordingResources(true);
    setActiveSession(null);
    setMessages([]);
    setRoomError(null);
    setLastFailedAction(null);
    setSetupError(null);
    setDocError(null);
    setAnswerInput('');
    setSidebarOpen(false);
  }

  async function handleDocumentUpload(
    event: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    setDocError(null);

    const maxBytes = 5 * 1024 * 1024;
    if (file.size > maxBytes) {
      setDocError('Ukuran file maksimal adalah 5MB.');
      event.target.value = '';
      return;
    }

    const lowerName = file.name.toLowerCase();
    if (
      !lowerName.endsWith('.pdf') &&
      !lowerName.endsWith('.docx') &&
      !lowerName.endsWith('.txt')
    ) {
      setDocError('Format file harus PDF (.pdf), Word (.docx), atau TXT (.txt).');
      event.target.value = '';
      return;
    }

    setDocUploading(true);

    try {
      const accessToken = await getFreshAccessToken();
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch('/api/parse-document', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: formData,
      });

      const data = (await response.json()) as Partial<ParsedDocumentState> & {
        error?: string;
      };

      if (!response.ok || !data.documentContext || !data.documentName) {
        throw new Error(
          data.error || 'Gagal memproses dan mengekstrak teks dokumen.'
        );
      }

      setUploadedDoc({
        documentName: data.documentName,
        documentContext: data.documentContext,
        charCount: data.charCount ?? data.documentContext.length,
        originalLength: data.originalLength ?? data.documentContext.length,
        truncated: Boolean(data.truncated),
      });
    } catch (err) {
      setUploadedDoc(null);
      setDocError(
        err instanceof Error ? err.message : 'Gagal membaca file dokumen.'
      );
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } finally {
      setDocUploading(false);
    }
  }

  function handleRemoveDocument() {
    setUploadedDoc(null);
    setDocError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  async function handleSelectSession(sessionItem: DefenseSessionRow) {
    stopRecordingResources(true);
    setActiveSession(sessionItem);
    setRoomError(null);
    setLastFailedAction(null);
    setSetupError(null);
    setAnswerInput('');
    setSidebarOpen(false);
    setMessagesLoading(true);

    const { data, error } = await supabase
      .from('defense_messages')
      .select('*')
      .eq('session_id', sessionItem.id)
      .order('created_at', { ascending: true });

    if (error) {
      setRoomError(`Gagal memuat pesan sesi: ${error.message}`);
      setMessages([]);
    } else {
      setMessages((data as DefenseMessageRow[]) ?? []);
    }

    setMessagesLoading(false);
  }

  async function handleDeleteSession(
    event: React.MouseEvent,
    sessionId: string
  ) {
    event.stopPropagation();
    if (deletingSessionId) {
      return;
    }

    setDeletingSessionId(sessionId);

    const { error } = await supabase
      .from('defense_sessions')
      .delete()
      .eq('id', sessionId);

    if (!error) {
      setSessions((prev) => prev.filter((item) => item.id !== sessionId));
      if (activeSession?.id === sessionId) {
        setActiveSession(null);
        setMessages([]);
      }
    }

    setDeletingSessionId(null);
  }

  async function handleStartSimulation(event: React.FormEvent) {
    event.preventDefault();
    setSetupError(null);

    const userId = authSession?.user?.id;
    if (!userId) {
      setSetupError('Anda harus login terlebih dahulu.');
      return;
    }

    const trimmedTopic = topic.trim();
    if (!trimmedTopic) {
      setSetupError(
        'Masukkan judul proposal/skripsi atau posisi kerja terlebih dahulu.'
      );
      return;
    }

    setStartingSimulation(true);
    let createdSessionId: string | null = null;

    try {
      const { data: newSession, error: insertSessionError } = await supabase
        .from('defense_sessions')
        .insert({
          user_id: userId,
          mode,
          strictness,
          topic: trimmedTopic,
          document_name: uploadedDoc?.documentName ?? null,
          document_context: uploadedDoc?.documentContext ?? null,
          status: 'ongoing',
        })
        .select('*')
        .single();

      if (insertSessionError || !newSession) {
        throw new Error(
          insertSessionError?.message || 'Gagal membuat sesi simulasi baru.'
        );
      }

      const sessionRow = newSession as DefenseSessionRow;
      createdSessionId = sessionRow.id;

      const apiResult = await callDefenseApi({
        mode,
        strictness,
        topic: trimmedTopic,
        messages: [],
        action: 'start',
        documentName: sessionRow.document_name,
        documentContext: sessionRow.document_context,
      });

      const { data: insertedMessage, error: insertMessageError } = await supabase
        .from('defense_messages')
        .insert({
          session_id: sessionRow.id,
          user_id: userId,
          role: 'assistant',
          content: apiResult.reply,
          latency_ms: apiResult.latencyMs,
        })
        .select('*')
        .single();

      if (insertMessageError || !insertedMessage) {
        throw new Error(
          insertMessageError?.message ||
            'Gagal menyimpan pertanyaan pertama penguji.'
        );
      }

      setSessions((prev) => [sessionRow, ...prev]);
      setActiveSession(sessionRow);
      setMessages([insertedMessage as DefenseMessageRow]);
      setTopic('');
      setUploadedDoc(null);
      setDocError(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setRoomError(null);
    } catch (err) {
      if (createdSessionId) {
        await supabase
          .from('defense_sessions')
          .delete()
          .eq('id', createdSessionId);
      }
      setSetupError(
        err instanceof Error ? err.message : 'Gagal memulai simulasi.'
      );
    } finally {
      setStartingSimulation(false);
    }
  }

  function isEndSessionIntent(rawText: string): boolean {
    const normalized = rawText
      .toLowerCase()
      .replace(/[.,!?;:"'()]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!normalized) {
      return false;
    }

    // Jika user secara eksplisit menyatakan masih ingin melanjutkan (tanpa kata negasi), jangan akhiri
    const explicitContinue =
      /\b(masih\s+(ingin\s+|mau\s+)?lanjut|lanjutkan|lanjut\s+saja|belum\s+(cukup|puas|selesai)|terus(kan)?)\b/i.test(
        normalized
      ) && !/\b(tidak|nggak|gak|ndak|tak|jangan)\s+(mau\s+|ingin\s+|usah\s+)?lanjut\b/i.test(normalized);

    if (explicitContinue) {
      return false;
    }

    // Frasa eksplisit untuk mengakhiri sesi
    const explicitEndPattern =
      /\b(akhiri\s*(sesi|simulasi|ujian)?|selesai\s*(saja|aja|sesi)|sudah\s+selesai|cukup\s+puas|sudah\s+puas|puas\s+cukup|tidak\s+(mau\s+|ingin\s+|usah\s+)?lanjut(kan)?|nggak\s+(usah\s+)?lanjut|gak\s+(usah\s+)?lanjut|stop\s*(sesi|simulasi)|tutup\s+sesi)\b/i;
    if (explicitEndPattern.test(normalized)) {
      return true;
    }

    // Kalimat singkat yang hanya menyatakan sudah cukup / cukup
    const shortEnoughPattern =
      /^(?:iya|ya|baik|oke|ok|terima kasih|makasih|pak|bu|dosen|hrd|saya|rasa|sudah|cukup|cukup sekian|cukup segini|sudah cukup|selesai|akhiri|stop|\s)+$/i;
    if (
      normalized.length <= 60 &&
      /\b(cukup|selesai|akhiri|stop)\b/i.test(normalized) &&
      shortEnoughPattern.test(normalized)
    ) {
      return true;
    }

    return false;
  }

  async function submitAnswer(
    answerText: string,
    userMessageAlreadySaved: boolean
  ) {
    if (
      !activeSession ||
      activeSession.status !== 'ongoing' ||
      aiLoading ||
      evaluating
    ) {
      return;
    }

    const userId = authSession?.user?.id;
    if (!userId) {
      setRoomError('Sesi login tidak valid.');
      return;
    }

    setRoomError(null);
    setLastFailedAction(null);
    setAiLoading(true);

    let userSaved = userMessageAlreadySaved;
    let updatedHistory = messages;

    try {
      if (!userSaved) {
        const { data: savedUserMessage, error: userMsgError } = await supabase
          .from('defense_messages')
          .insert({
            session_id: activeSession.id,
            user_id: userId,
            role: 'user',
            content: answerText,
            latency_ms: null,
          })
          .select('*')
          .single();

        if (userMsgError || !savedUserMessage) {
          throw new Error(
            userMsgError?.message || 'Gagal menyimpan jawaban Anda.'
          );
        }

        const typedUserMessage = savedUserMessage as DefenseMessageRow;
        userSaved = true;
        updatedHistory = [...messages, typedUserMessage];
        setMessages(updatedHistory);
      }

      const apiResult = await callDefenseApi({
        mode: activeSession.mode,
        strictness: activeSession.strictness,
        topic: activeSession.topic,
        messages: updatedHistory.map((item) => ({
          role: item.role,
          content: item.content,
        })),
        action: 'reply',
        documentName: activeSession.document_name,
        documentContext: activeSession.document_context,
      });

      const { data: savedAiMessage, error: aiMsgError } = await supabase
        .from('defense_messages')
        .insert({
          session_id: activeSession.id,
          user_id: userId,
          role: 'assistant',
          content: apiResult.reply,
          latency_ms: apiResult.latencyMs,
        })
        .select('*')
        .single();

      if (aiMsgError || !savedAiMessage) {
        throw new Error(
          aiMsgError?.message || 'Gagal menyimpan balasan penguji.'
        );
      }

      setMessages((prev) => [...prev, savedAiMessage as DefenseMessageRow]);
    } catch (err) {
      setLastFailedAction({
        type: 'reply',
        text: answerText,
        userMessageSaved: userSaved,
      });
      setRoomError(
        err instanceof Error ? err.message : 'Gagal memproses jawaban Anda.'
      );
    } finally {
      setAiLoading(false);
    }
  }

  async function runEvaluation(targetMessages: DefenseMessageRow[]) {
    if (!activeSession || activeSession.status !== 'ongoing') {
      return;
    }

    const userId = authSession?.user?.id;
    if (!userId) {
      setRoomError('Sesi login tidak valid.');
      return;
    }

    setRoomError(null);
    setLastFailedAction(null);
    setEvaluating(true);

    try {
      const apiResult = await callDefenseApi({
        mode: activeSession.mode,
        strictness: activeSession.strictness,
        topic: activeSession.topic,
        messages: targetMessages.map((item) => ({
          role: item.role,
          content: item.content,
        })),
        action: 'evaluate',
        documentName: activeSession.document_name,
        documentContext: activeSession.document_context,
      });

      const { data: savedEvalMessage, error: evalMsgError } = await supabase
        .from('defense_messages')
        .insert({
          session_id: activeSession.id,
          user_id: userId,
          role: 'assistant',
          content: apiResult.reply,
          latency_ms: apiResult.latencyMs,
        })
        .select('*')
        .single();

      if (evalMsgError || !savedEvalMessage) {
        throw new Error(
          evalMsgError?.message || 'Gagal menyimpan hasil evaluasi.'
        );
      }

      const { data: updatedSession, error: updateSessionError } = await supabase
        .from('defense_sessions')
        .update({
          status: 'completed',
          final_score: apiResult.finalScore,
        })
        .eq('id', activeSession.id)
        .select('*')
        .single();

      if (updateSessionError || !updatedSession) {
        throw new Error(
          updateSessionError?.message || 'Gagal memperbarui status sesi.'
        );
      }

      const completedSession = updatedSession as DefenseSessionRow;
      setMessages((prev) => [...prev, savedEvalMessage as DefenseMessageRow]);
      setActiveSession(completedSession);
      setSessions((prev) =>
        prev.map((item) =>
          item.id === completedSession.id ? completedSession : item
        )
      );
    } catch (err) {
      setLastFailedAction({ type: 'evaluate' });
      setRoomError(
        err instanceof Error
          ? err.message
          : 'Gagal mengakhiri dan menilai sesi.'
      );
    } finally {
      setEvaluating(false);
    }
  }

  async function handleSendMessage(rawText: string) {
    if (
      !activeSession ||
      activeSession.status !== 'ongoing' ||
      aiLoading ||
      evaluating
    ) {
      return;
    }

    const trimmedText = rawText.trim();
    if (!trimmedText) {
      return;
    }

    if (isEndSessionIntent(trimmedText)) {
      const userId = authSession?.user?.id;
      if (!userId) {
        setRoomError('Sesi login tidak valid.');
        return;
      }

      setRoomError(null);
      setLastFailedAction(null);
      setEvaluating(true);

      try {
        const { data: savedUserMessage, error: userMsgError } = await supabase
          .from('defense_messages')
          .insert({
            session_id: activeSession.id,
            user_id: userId,
            role: 'user',
            content: trimmedText,
            latency_ms: null,
          })
          .select('*')
          .single();

        if (userMsgError || !savedUserMessage) {
          throw new Error(
            userMsgError?.message || 'Gagal menyimpan pesan Anda.'
          );
        }

        const typedUserMessage = savedUserMessage as DefenseMessageRow;
        const updatedHistory = [...messages, typedUserMessage];
        setMessages(updatedHistory);
        await runEvaluation(updatedHistory);
      } catch (err) {
        setLastFailedAction({ type: 'evaluate' });
        setRoomError(
          err instanceof Error
            ? err.message
            : 'Gagal mengakhiri dan menilai sesi.'
        );
        setEvaluating(false);
      }
      return;
    }

    await submitAnswer(trimmedText, false);
  }

  async function handleSendAnswer(event: React.FormEvent) {
    event.preventDefault();
    if (
      !activeSession ||
      activeSession.status !== 'ongoing' ||
      aiLoading ||
      evaluating
    ) {
      return;
    }

    const trimmedAnswer = answerInput.trim();
    if (!trimmedAnswer) {
      return;
    }

    setAnswerInput('');
    await handleSendMessage(trimmedAnswer);
  }

  async function handleEvaluateSession() {
    if (
      !activeSession ||
      activeSession.status !== 'ongoing' ||
      evaluating ||
      aiLoading
    ) {
      return;
    }

    await runEvaluation(messages);
  }

  async function handleRetryLastAction() {
    if (!lastFailedAction || aiLoading || evaluating) {
      return;
    }

    if (lastFailedAction.type === 'evaluate') {
      await handleEvaluateSession();
      return;
    }

    await submitAnswer(
      lastFailedAction.text,
      lastFailedAction.userMessageSaved
    );
  }

  function formatRecordingDuration(totalSeconds: number): string {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  async function transcribeVoiceBlob(audioBlob: Blob) {
    setIsTranscribing(true);
    setRoomError(null);

    try {
      const accessToken = await getFreshAccessToken();
      const formData = new FormData();
      formData.append('file', audioBlob, 'voice-note.webm');

      const response = await fetch('/api/transcribe', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: formData,
      });

      const data = (await response.json()) as { text?: string; error?: string };
      const transcript = data.text?.trim() ?? '';

      if (!response.ok || !transcript) {
        throw new Error(
          data.error ||
            'Suara tidak terdengar jelas atau hasil transkripsi kosong. Silakan rekam ulang.'
        );
      }

      setIsTranscribing(false);
      await handleSendMessage(transcript);
    } catch (err) {
      setRoomError(
        err instanceof Error
          ? err.message
          : 'Terjadi kesalahan saat mentranskripsi suara.'
      );
    } finally {
      setIsTranscribing(false);
    }
  }

  async function handleStartRecording() {
    if (
      !activeSession ||
      activeSession.status !== 'ongoing' ||
      aiLoading ||
      evaluating ||
      isRecording ||
      isTranscribing
    ) {
      return;
    }

    setRoomError(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setRoomError(
        'Browser Anda belum mendukung perekaman suara (MediaRecorder API).'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : undefined;
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      shouldTranscribeRef.current = true;
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        if (recordingTimerRef.current) {
          clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((track) => track.stop());
          mediaStreamRef.current = null;
        }
        mediaRecorderRef.current = null;
        setIsRecording(false);
        setRecordingSeconds(0);

        if (!shouldTranscribeRef.current) {
          return;
        }

        const audioBlob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        audioChunksRef.current = [];

        if (audioBlob.size <= 0) {
          setRoomError('Rekaman suara kosong. Silakan rekam ulang.');
          return;
        }

        void transcribeVoiceBlob(audioBlob);
      };

      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      stopRecordingResources(true);
      const errName = err instanceof Error ? err.name : '';
      if (
        errName === 'NotAllowedError' ||
        errName === 'PermissionDeniedError'
      ) {
        setRoomError(
          'Izin mikrofon ditolak oleh browser. Aktifkan akses mikrofon pada pengaturan situs browser Anda, lalu coba lagi.'
        );
      } else if (
        errName === 'NotFoundError' ||
        errName === 'DevicesNotFoundError'
      ) {
        setRoomError(
          'Perangkat mikrofon tidak ditemukan. Pastikan mikrofon sudah terhubung ke perangkat Anda.'
        );
      } else if (
        errName === 'NotReadableError' ||
        errName === 'TrackStartError'
      ) {
        setRoomError(
          'Mikrofon sedang dipakai oleh aplikasi lain atau tidak dapat diakses.'
        );
      } else {
        setRoomError(
          'Gagal mengakses mikrofon. Pastikan izin audio browser telah diaktifkan.'
        );
      }
    }
  }

  function handleStopRecording() {
    if (!isRecording) {
      return;
    }
    shouldTranscribeRef.current = true;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      stopRecordingResources(false);
      setIsRecording(false);
    }
  }

  function handleAnswerKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (
        answerInput.trim() &&
        !aiLoading &&
        !evaluating &&
        !isRecording &&
        !isTranscribing
      ) {
        void handleSendAnswer(event as unknown as React.FormEvent);
      }
    }
  }

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex items-center justify-center relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(37,99,235,0.06),transparent_45%),radial-gradient(circle_at_bottom_right,rgba(79,70,229,0.05),transparent_40%)]" />
        <div className="flex flex-col items-center gap-3 text-[#475569] relative z-10">
          <Loader2 className="w-8 h-8 animate-spin text-[#2563EB]" />
          <p className="text-sm font-medium tracking-wide">
            Mempersiapkan Ruang Penguji...
          </p>
        </div>
      </div>
    );
  }

  // Kondisi 1: Belum Login
  if (!authSession) {
    return (
      <main className="min-h-screen bg-[#F8FAFC] text-[#0F172A] flex flex-col items-center justify-center px-4 py-10 relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(37,99,235,0.08),transparent_48%),radial-gradient(circle_at_bottom_right,rgba(79,70,229,0.07),transparent_42%)]" />

        <div className="w-full max-w-md relative z-10">
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-lg shadow-blue-600/25 mb-4">
              <ShieldCheck className="w-7 h-7" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
              Mock Defense Bot
            </h1>
            <p className="text-sm text-[#475569] mt-1.5">
              AI Penguji Sidang Proposal/Skripsi &amp; Wawancara Kerja
            </p>
          </div>

          {!isSupabaseConfigured && (
            <div className="mb-4 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs text-[#B45309] flex items-start gap-2.5 shadow-xs">
              <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
              <span>
                Konfigurasi Supabase di <code className="font-mono font-semibold">.env.local</code> belum diisi.
                Lengkapi URL dan Anon Key untuk mengaktifkan autentikasi.
              </span>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-2xl shadow-xl shadow-slate-200/70 p-6 sm:p-7">
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F1F5F9] rounded-xl border border-slate-200/80 mb-6">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  setAuthError(null);
                  setAuthSuccess(null);
                }}
                className={`py-2 text-sm rounded-lg transition-all ${
                  authTab === 'login'
                    ? 'bg-white text-[#2563EB] font-semibold shadow-sm border border-slate-200/80'
                    : 'text-[#64748B] hover:text-[#0F172A] font-medium'
                }`}
              >
                Masuk
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('register');
                  setAuthError(null);
                  setAuthSuccess(null);
                }}
                className={`py-2 text-sm rounded-lg transition-all ${
                  authTab === 'register'
                    ? 'bg-white text-[#2563EB] font-semibold shadow-sm border border-slate-200/80'
                    : 'text-[#64748B] hover:text-[#0F172A] font-medium'
                }`}
              >
                Daftar Akun
              </button>
            </div>

            {authError && (
              <div className="mb-4 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3.5 py-2.5 text-sm text-[#BE123C] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-[#E11D48] shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            {authSuccess && (
              <div className="mb-4 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-3.5 py-2.5 text-sm text-[#065F46] flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
                <span>{authSuccess}</span>
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#475569] mb-1.5"
                >
                  Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@kampus.ac.id"
                    autoComplete="email"
                    className="w-full rounded-xl bg-white border border-[#CBD5E1] pl-10 pr-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-4 focus:ring-blue-600/10 transition-all"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#475569] mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    autoComplete={
                      authTab === 'login' ? 'current-password' : 'new-password'
                    }
                    className="w-full rounded-xl bg-white border border-[#CBD5E1] pl-10 pr-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-4 focus:ring-blue-600/10 transition-all"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold text-sm transition-all flex items-center justify-center gap-2 shadow-md shadow-blue-600/20"
              >
                {authSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {authTab === 'login' ? 'Masuk ke Ruang Simulasi' : 'Buat Akun'}
              </button>
            </form>
          </div>
        </div>
      </main>
    );
  }

  // Kondisi 2: Sudah Login - Layout 2 Kolom Responsif
  return (
    <div className="h-screen bg-[#F8FAFC] text-[#0F172A] flex overflow-hidden relative">
      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/35 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar Kiri */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-72 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 shadow-sm lg:shadow-none ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center shadow-sm shadow-blue-600/20">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-[#0F172A] leading-tight">
                Mock Defense Bot
              </h1>
              <p className="text-[11px] text-[#64748B]">Ruang Ujian AI</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-slate-100 transition-colors"
            aria-label="Tutup menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={handleNewSimulation}
            className="w-full py-2.5 px-3.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 active:scale-95 text-white font-semibold text-sm transition-all flex items-center justify-center gap-2 shadow-sm shadow-blue-600/20 hover:shadow-md hover:shadow-blue-600/25"
          >
            <Plus className="w-4 h-4" />
            <span>Simulasi Baru</span>
          </button>
        </div>

        <div className="px-4 py-1.5 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
            Riwayat Sesi
          </span>
          <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-md bg-slate-100 text-[#475569]">
            {sessions.length}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-2">
          {sessionsLoading ? (
            <div className="py-8 flex items-center justify-center text-[#64748B] text-xs gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#2563EB]" />
              <span>Memuat riwayat...</span>
            </div>
          ) : sessions.length === 0 ? (
            <div className="py-8 px-3 text-center text-xs text-[#64748B] border border-dashed border-slate-200 rounded-xl mt-1 bg-[#F8FAFC]">
              Belum ada riwayat simulasi. Mulai sesi pertama Anda.
            </div>
          ) : (
            sessions.map((item) => {
              const isSelected = activeSession?.id === item.id;
              return (
                <div
                  key={item.id}
                  onClick={() => handleSelectSession(item)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void handleSelectSession(item);
                    }
                  }}
                  className={`group rounded-xl p-3 border cursor-pointer transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] ${
                    isSelected
                      ? 'bg-[#EFF6FF] border-blue-200 border-l-4 border-l-[#2563EB] shadow-xs'
                      : 'bg-white border-slate-200/90 hover:bg-slate-50 hover:border-blue-300 hover:shadow-xs'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p
                      className={`text-xs font-medium line-clamp-2 leading-relaxed ${
                        isSelected ? 'text-[#0F172A]' : 'text-[#1E293B]'
                      }`}
                    >
                      {item.topic}
                    </p>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteSession(e, item.id)}
                      disabled={deletingSessionId === item.id}
                      title="Hapus sesi"
                      aria-label={`Hapus sesi ${item.topic}`}
                      className="p-1 rounded-md text-slate-400 hover:text-[#E11D48] hover:bg-[#FFF1F2] transition-colors shrink-0"
                    >
                      {deletingSessionId === item.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                        item.mode === 'sidang'
                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                          : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                      }`}
                    >
                      {item.mode === 'sidang' ? 'Sidang' : 'HRD'}
                    </span>

                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                        item.strictness === 'killer'
                          ? 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]'
                          : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                      }`}
                    >
                      {item.strictness === 'killer' ? 'Killer' : 'Kritis'}
                    </span>

                    {item.status === 'completed' && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]">
                        {item.final_score !== null
                          ? `${item.final_score}/100`
                          : 'Selesai'}
                      </span>
                    )}

                    {item.document_name && (
                      <span
                        title={item.document_name}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-100 text-[#475569] border border-slate-200"
                      >
                        <FileText className="w-2.5 h-2.5 text-[#2563EB]" />
                        Dokumen
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Sidebar: User Info & Logout */}
        <div className="p-3.5 border-t border-slate-200 bg-[#F8FAFC]">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                Peserta Aktif
              </p>
              <p
                className="text-xs font-medium text-[#0F172A] truncate"
                title={authSession.user.email ?? ''}
              >
                {authSession.user.email}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Keluar"
              className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-[#FFF1F2] hover:text-[#BE123C] active:scale-95 border border-slate-200 hover:border-[#FECDD3] text-[#475569] text-xs font-medium transition-all flex items-center gap-1.5 shrink-0 shadow-2xs"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Area Utama */}
      <main className="flex-1 flex flex-col min-w-0 h-full bg-[#F8FAFC] relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(37,99,235,0.05),transparent_48%),radial-gradient(circle_at_bottom_left,rgba(79,70,229,0.04),transparent_45%)]" />

        {/* Top bar mobile */}
        <div className="lg:hidden relative z-10 px-4 py-3 border-b border-slate-200 bg-white flex items-center justify-between shadow-2xs">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="p-1.5 rounded-lg text-[#0F172A] hover:bg-slate-100 flex items-center gap-2 text-sm transition-colors"
          >
            <Menu className="w-5 h-5 text-[#2563EB]" />
            <span className="font-semibold">Mock Defense Bot</span>
          </button>
          {activeSession && (
            <button
              type="button"
              onClick={handleNewSimulation}
              className="text-xs px-3 py-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 text-white font-semibold shadow-xs"
            >
              + Baru
            </button>
          )}
        </div>

        {/* Halaman Setup Simulasi Baru */}
        {!activeSession ? (
          <div className="flex-1 overflow-y-auto px-4 py-8 sm:px-8 relative z-10">
            <div className="max-w-3xl mx-auto">
              <div className="mb-8">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#EFF6FF] border border-blue-200 text-[#2563EB] text-xs font-semibold mb-3 shadow-2xs">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Simulasi Ruang Ujian Akademik</span>
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold text-[#0F172A] tracking-tight">
                  Siapkan Sesi Uji Mental &amp; Argumen Anda
                </h2>
                <p className="text-sm text-[#475569] mt-1.5 leading-relaxed">
                  Pilih peran penguji, tentukan tingkat ketegasan, dan masukkan
                  topik sidang atau posisi kerja yang akan diuji.
                </p>
              </div>

              {setupError && (
                <div className="mb-6 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-3 text-sm text-[#BE123C] flex items-start gap-2.5 shadow-2xs">
                  <AlertTriangle className="w-4 h-4 text-[#E11D48] shrink-0 mt-0.5" />
                  <span>{setupError}</span>
                </div>
              )}

              <form onSubmit={handleStartSimulation} className="space-y-6">
                {/* Pilihan Mode */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[#475569] mb-3">
                    1. Pilih Mode Penguji
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <button
                      type="button"
                      onClick={() => setMode('sidang')}
                      className={`text-left p-4 rounded-2xl border transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.99] ${
                        mode === 'sidang'
                          ? 'bg-[#EFF6FF] border-[#2563EB] ring-1 ring-[#2563EB]/20 shadow-md shadow-blue-600/10'
                          : 'bg-white border-slate-200 hover:border-blue-300 shadow-xs hover:shadow-md'
                      }`}
                    >
                      <div className="flex items-center gap-3 mb-2">
                        <div
                          className={`p-2 rounded-xl transition-colors ${
                            mode === 'sidang'
                              ? 'bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-xs'
                              : 'bg-slate-100 text-[#475569]'
                          }`}
                        >
                          <GraduationCap className="w-5 h-5" />
                        </div>
                        <span className="font-semibold text-[#0F172A] text-sm">
                          Dosen Penguji Sidang
                        </span>
                      </div>
                      <p className="text-xs text-[#475569] leading-relaxed">
                        Menguji ketajaman rumusan masalah, urgensi riset,
                        metodologi, dan validitas data proposal atau skripsi.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMode('wawancara')}
                      className={`text-left p-4 rounded-2xl border transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.99] ${
                        mode === 'wawancara'
                          ? 'bg-[#EFF6FF] border-[#2563EB] ring-1 ring-[#2563EB]/20 shadow-md shadow-blue-600/10'
                          : 'bg-white border-slate-200 hover:border-blue-300 shadow-xs hover:shadow-md'
                      }`}
                    >
                      <div className="flex items-center gap-3 mb-2">
                        <div
                          className={`p-2 rounded-xl transition-colors ${
                            mode === 'wawancara'
                              ? 'bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-xs'
                              : 'bg-slate-100 text-[#475569]'
                          }`}
                        >
                          <Briefcase className="w-5 h-5" />
                        </div>
                        <span className="font-semibold text-[#0F172A] text-sm">
                          HRD Wawancara Kerja
                        </span>
                      </div>
                      <p className="text-xs text-[#475569] leading-relaxed">
                        Menguji studi kasus teknis, pengambilan keputusan, dan
                        pembuktian pengalaman dengan metode STAR.
                      </p>
                    </button>
                  </div>
                </div>

                {/* Pilihan Level Penguji */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[#475569] mb-3">
                    2. Pilih Level Ketegasan Penguji
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <button
                      type="button"
                      onClick={() => setStrictness('kritis')}
                      className={`text-left p-4 rounded-2xl border transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.99] ${
                        strictness === 'kritis'
                          ? 'bg-[#EFF6FF] border-[#2563EB] ring-1 ring-[#2563EB]/20 shadow-md shadow-blue-600/10'
                          : 'bg-white border-slate-200 hover:border-blue-300 shadow-xs hover:shadow-md'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 mb-1.5">
                        <div
                          className={`p-1.5 rounded-lg ${
                            strictness === 'kritis'
                              ? 'bg-gradient-to-br from-blue-600 to-indigo-600 text-white'
                              : 'bg-slate-100 text-[#475569]'
                          }`}
                        >
                          <Scale className="w-4 h-4" />
                        </div>
                        <span className="font-semibold text-sm text-[#0F172A]">
                          Kritis Standar
                        </span>
                      </div>
                      <p className="text-xs text-[#475569] leading-relaxed">
                        Objektif, skeptis, terstruktur, dan fokus mencari celah
                        argumen secara formal.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setStrictness('killer')}
                      className={`text-left p-4 rounded-2xl border transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.99] ${
                        strictness === 'killer'
                          ? 'bg-[#FFF1F2] border-[#E11D48] ring-1 ring-[#E11D48]/15 shadow-md shadow-rose-600/10'
                          : 'bg-white border-slate-200 hover:border-[#FECDD3] shadow-xs hover:shadow-md'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 mb-1.5">
                        <div
                          className={`p-1.5 rounded-lg ${
                            strictness === 'killer'
                              ? 'bg-[#E11D48] text-white'
                              : 'bg-slate-100 text-[#475569]'
                          }`}
                        >
                          <Flame className="w-4 h-4" />
                        </div>
                        <span className="font-semibold text-sm text-[#0F172A]">
                          Mode Killer
                        </span>
                      </div>
                      <p className="text-xs text-[#475569] leading-relaxed">
                        Singkat, menekan, tanpa basa-basi, dan langsung memotong
                        jawaban normatif yang bertele-tele.
                      </p>
                    </button>
                  </div>
                </div>

                {/* Input Topik */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <label
                      htmlFor="topic-input"
                      className="text-xs font-semibold uppercase tracking-wider text-[#475569]"
                    >
                      3. Judul Proposal / Skripsi atau Posisi Kerja
                    </label>
                    <span className="text-[11px] font-medium text-[#64748B]">
                      Contoh Cepat:
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2 mb-3">
                    {QUICK_EXAMPLES.map((example) => (
                      <button
                        key={example.label}
                        type="button"
                        onClick={() => {
                          setMode(example.mode);
                          setTopic(example.topic);
                          setSetupError(null);
                        }}
                        className="text-xs font-medium px-3 py-1.5 rounded-full bg-white hover:bg-[#EFF6FF] active:scale-95 border border-slate-200 hover:border-blue-300 text-[#475569] hover:text-[#2563EB] shadow-2xs transition-all"
                      >
                        {example.label}
                      </button>
                    ))}
                  </div>

                  <textarea
                    id="topic-input"
                    rows={4}
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder={
                      mode === 'sidang'
                        ? 'Contoh: Implementasi Machine Learning untuk Deteksi Anomali Transaksi pada Sistem Informasi Keuangan...'
                        : 'Contoh: Backend Engineer (Node.js & PostgreSQL) — Fokus Arsitektur API, Keamanan, dan Skalabilitas...'
                    }
                    className="w-full rounded-2xl bg-white border border-[#CBD5E1] px-4 py-3 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-4 focus:ring-blue-600/10 shadow-2xs transition-all resize-none"
                  />
                </div>

                {/* Upload Dokumen Pendukung (Opsional) */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <label
                      htmlFor="document-upload"
                      className="text-xs font-semibold uppercase tracking-wider text-[#475569]"
                    >
                      4. Unggah Dokumen Proposal / CV (Opsional)
                    </label>
                    <span className="text-[11px] text-[#64748B]">
                      PDF, DOCX, atau TXT • Maks. 5MB
                    </span>
                  </div>

                  <input
                    ref={fileInputRef}
                    id="document-upload"
                    type="file"
                    accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                    onChange={handleDocumentUpload}
                    disabled={docUploading || startingSimulation}
                    className="sr-only"
                  />

                  {!uploadedDoc ? (
                    <label
                      htmlFor="document-upload"
                      className={`group relative overflow-hidden flex flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-all duration-200 shadow-2xs ${
                        docUploading
                          ? 'border-[#2563EB] bg-[#EFF6FF] shadow-md shadow-blue-600/10 cursor-wait'
                          : 'border-slate-300 bg-white hover:border-[#2563EB] hover:bg-[#EFF6FF]/50 hover:shadow-sm cursor-pointer'
                      }`}
                    >
                      {docUploading ? (
                        <div className="flex flex-col items-center gap-3 w-full max-w-xs">
                          <div className="relative w-14 h-16 rounded-xl bg-white border border-blue-200 flex items-center justify-center overflow-hidden shadow-xs">
                            <FileText className="w-7 h-7 text-[#2563EB]" />
                            <div className="absolute inset-x-1 h-0.5 bg-gradient-to-r from-transparent via-blue-600 to-transparent shadow-[0_0_12px_rgba(37,99,235,0.75)] animate-scan-beam" />
                          </div>
                          <div className="space-y-1">
                            <p className="text-xs sm:text-sm font-semibold text-[#1D4ED8] transition-opacity duration-300">
                              {scanPhase === 'reading'
                                ? 'Membaca struktur file...'
                                : 'Mengekstrak isi dokumen...'}
                            </p>
                            <div className="flex items-center justify-center gap-2 text-[11px] text-[#64748B]">
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  scanPhase === 'reading'
                                    ? 'text-[#2563EB] font-semibold'
                                    : 'text-[#065F46] font-medium'
                                }`}
                              >
                                <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                                Struktur
                              </span>
                              <span className="text-slate-400">→</span>
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  scanPhase === 'extracting'
                                    ? 'text-[#2563EB] font-semibold'
                                    : 'text-slate-400'
                                }`}
                              >
                                <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                                Ekstraksi Teks
                              </span>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="p-2.5 rounded-xl bg-[#EFF6FF] text-[#2563EB] border border-blue-100 transition-transform duration-200 group-hover:scale-105">
                            <Upload className="w-5 h-5" />
                          </div>
                          <div>
                            <p className="text-xs sm:text-sm font-semibold text-[#0F172A]">
                              Klik untuk memilih file proposal skripsi atau CV
                            </p>
                            <p className="text-[11px] text-[#64748B] mt-0.5">
                              AI Penguji akan menggali pertanyaan spesifik dari
                              isi dokumen Anda (maks. 18.000 karakter)
                            </p>
                          </div>
                        </>
                      )}
                    </label>
                  ) : (
                    <div className="animate-chat-entry rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3.5 flex items-center justify-between gap-3 shadow-xs">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="p-2 rounded-xl bg-white border border-[#A7F3D0] text-[#059669] shrink-0 animate-check-pop">
                          <CheckCircle2 className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-xs sm:text-sm font-semibold text-[#065F46] truncate">
                              {uploadedDoc.documentName}
                            </p>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white text-[#065F46] border border-[#A7F3D0] animate-check-pop">
                              Siap Dianalisis
                            </span>
                          </div>
                          <p className="text-[11px] text-[#047857] mt-0.5">
                            {uploadedDoc.charCount.toLocaleString('id-ID')}{' '}
                            karakter •{' '}
                            {uploadedDoc.documentContext
                              .trim()
                              .split(/\s+/)
                              .filter(Boolean)
                              .length.toLocaleString('id-ID')}{' '}
                            kata berhasil diekstrak
                            {uploadedDoc.truncated
                              ? ` (dipotong dari ${uploadedDoc.originalLength.toLocaleString('id-ID')} karakter)`
                              : ''}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleRemoveDocument}
                        disabled={startingSimulation}
                        title="Hapus dokumen"
                        aria-label="Hapus dokumen"
                        className="p-1.5 rounded-lg text-[#065F46] hover:text-[#BE123C] hover:bg-[#FFF1F2] active:scale-95 transition-all shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {docError && (
                    <div className="mt-2.5 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3.5 py-2 text-xs text-[#BE123C] flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-[#E11D48] shrink-0 mt-0.5" />
                      <span>{docError}</span>
                    </div>
                  )}
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={startingSimulation || docUploading}
                    className="w-full sm:w-auto px-6 py-3 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold text-sm transition-all flex items-center justify-center gap-2 shadow-md shadow-blue-600/20 hover:shadow-lg hover:shadow-blue-600/25"
                  >
                    {startingSimulation ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Menghubungi Penguji AI...</span>
                      </>
                    ) : (
                      <>
                        <MessageSquare className="w-4 h-4" />
                        <span>Mulai Simulasi</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : (
          /* Ruang Simulasi Aktif */
          <div className="flex-1 flex flex-col min-h-0 relative z-10">
            {/* Header Ruang Simulasi */}
            <header className="sticky top-0 z-10 px-4 sm:px-6 py-4 border-b border-slate-200 bg-white/95 backdrop-blur flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-bold text-[#0F172A] truncate">
                  {activeSession.topic}
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-semibold border ${
                      activeSession.mode === 'sidang'
                        ? 'bg-[#EFF6FF] text-[#1D4ED8] border-blue-200'
                        : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                    }`}
                  >
                    {activeSession.mode === 'sidang' ? (
                      <GraduationCap className="w-3.5 h-3.5" />
                    ) : (
                      <Briefcase className="w-3.5 h-3.5" />
                    )}
                    {activeSession.mode === 'sidang'
                      ? 'Dosen Penguji Sidang'
                      : 'HRD Wawancara Kerja'}
                  </span>

                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-semibold border ${
                      activeSession.strictness === 'killer'
                        ? 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]'
                        : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                    }`}
                  >
                    {activeSession.strictness === 'killer' ? (
                      <Flame className="w-3.5 h-3.5 text-[#E11D48]" />
                    ) : (
                      <Scale className="w-3.5 h-3.5 text-[#B45309]" />
                    )}
                    {activeSession.strictness === 'killer'
                      ? 'Mode Killer'
                      : 'Kritis Standar'}
                  </span>

                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-200 text-[#475569] font-mono text-[11px]">
                    <Clock className="w-3.5 h-3.5 text-[#2563EB]" />
                    Rata-rata latency:{' '}
                    {averageLatencyMs !== null ? `${averageLatencyMs} ms` : '— ms'}
                  </span>

                  {activeSession.document_name && (
                    <span
                      title={`Dokumen Aktif: ${activeSession.document_name}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#ECFDF5] border border-[#A7F3D0] text-[#065F46] max-w-xs truncate"
                    >
                      <span className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse shrink-0" />
                      <span className="text-[11px] font-semibold shrink-0">
                        Dokumen Aktif:
                      </span>
                      <span className="truncate font-medium">
                        {activeSession.document_name}
                      </span>
                    </span>
                  )}
                </div>
              </div>

              {activeSession.status === 'ongoing' && (
                <button
                  type="button"
                  onClick={handleEvaluateSession}
                  disabled={evaluating || aiLoading}
                  className="px-4 py-2 rounded-xl bg-[#E11D48] hover:bg-[#BE123C] active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold transition-all flex items-center justify-center gap-2 shrink-0 shadow-sm shadow-rose-600/20"
                >
                  {evaluating ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Menilai Sesi...</span>
                    </>
                  ) : (
                    <>
                      <Award className="w-4 h-4" />
                      <span>Akhiri &amp; Nilai Sesi</span>
                    </>
                  )}
                </button>
              )}
            </header>

            {/* Banner jika sesi selesai */}
            {activeSession.status === 'completed' && (
              <div className="px-4 sm:px-6 py-3 bg-[#ECFDF5] border-b border-[#A7F3D0] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-[#065F46] text-sm font-semibold">
                  <CheckCircle2 className="w-5 h-5 text-[#059669] shrink-0" />
                  <span>
                    Simulasi Selesai — Skor Akhir:{' '}
                    {activeSession.final_score !== null
                      ? `${activeSession.final_score}/100`
                      : '-/100'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleNewSimulation}
                  className="text-xs px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 active:scale-95 text-white font-semibold transition-all shrink-0 shadow-xs"
                >
                  Simulasi Baru
                </button>
              </div>
            )}

            {/* Daftar Pesan */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 space-y-5">
              {messagesLoading ? (
                <div className="h-full flex items-center justify-center text-[#64748B] text-sm gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-[#2563EB]" />
                  <span>Memuat transkrip sesi...</span>
                </div>
              ) : (
                <>
                  {messages.map((msg, idx) => {
                    const isUser = msg.role === 'user';
                    const isFinalEvaluationMessage =
                      !isUser &&
                      activeSession.status === 'completed' &&
                      idx === messages.length - 1;
                    const parsedEvaluation = isFinalEvaluationMessage
                      ? parseEvaluationReport(msg.content)
                      : null;

                    return (
                      <div
                        key={msg.id}
                        className={`animate-chat-entry flex flex-col ${
                          isUser ? 'items-end' : 'items-start'
                        }`}
                      >
                        <div className="flex items-center gap-2 mb-1 px-1">
                          <span
                            className={`text-[11px] font-semibold uppercase tracking-wider ${
                              isUser ? 'text-[#2563EB]' : 'text-[#1D4ED8]'
                            }`}
                          >
                            {isUser
                              ? 'Anda'
                              : isFinalEvaluationMessage
                                ? 'Laporan Evaluasi Resmi'
                                : activeSession.mode === 'sidang'
                                  ? 'Dosen Penguji AI'
                                  : 'Interviewer AI'}
                          </span>
                        </div>

                        {parsedEvaluation ? (
                          <div className="w-full max-w-3xl">
                            <EvaluationReportCard
                              report={parsedEvaluation}
                              fallbackScore={activeSession.final_score}
                            />
                          </div>
                        ) : (
                          <div
                            className={`max-w-[90%] sm:max-w-[78%] rounded-2xl px-4 py-3.5 text-sm leading-relaxed shadow-xs ${
                              isUser
                                ? 'bg-[#EFF6FF] border border-[#BFDBFE] text-[#0F172A] rounded-tr-sm'
                                : 'bg-white border border-slate-200 text-[#1E293B] rounded-tl-sm'
                            }`}
                          >
                            {isUser ? (
                              <div className="whitespace-pre-wrap break-words text-[#0F172A]">
                                {msg.content}
                              </div>
                            ) : (
                              <div className="break-words">
                                <ReactMarkdown components={markdownComponents}>
                                  {msg.content}
                                </ReactMarkdown>
                              </div>
                            )}
                          </div>
                        )}

                        {!isUser && msg.latency_ms !== null && (
                          <span className="mt-1.5 px-1 text-[11px] font-mono text-[#64748B]">
                            Response time: {msg.latency_ms} ms
                          </span>
                        )}
                      </div>
                    );
                  })}

                  {(aiLoading || evaluating) && (
                    <div className="animate-chat-entry flex flex-col items-start">
                      <div
                        className={`relative overflow-hidden rounded-2xl rounded-tl-sm px-4 py-3 bg-white border text-[#1E293B] text-sm flex items-center gap-2.5 shadow-xs ${
                          activeSession.document_name ||
                          activeSession.document_context
                            ? 'border-blue-300 shadow-sm shadow-blue-600/10'
                            : 'border-slate-200'
                        }`}
                      >
                        {(activeSession.document_name ||
                          activeSession.document_context) && (
                          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-blue-500/10 to-transparent animate-shimmer-sweep" />
                        )}
                        <Loader2 className="w-4 h-4 animate-spin text-[#2563EB] relative z-10 shrink-0" />
                        <span className="relative z-10 font-medium text-[#334155]">
                          {evaluating
                            ? 'Penguji sedang menyusun laporan evaluasi dan skor akhir...'
                            : activeSession.document_name ||
                                activeSession.document_context
                              ? 'Penguji sedang mencocokkan jawaban dengan naskah dokumen...'
                              : 'Penguji sedang menganalisis jawaban...'}
                        </span>
                      </div>
                    </div>
                  )}

                  <div ref={messagesEndRef} />
                </>
              )}
            </div>

            {/* Error Banner di Ruang Simulasi */}
            {roomError && (
              <div className="mx-4 sm:mx-6 mb-3 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-4 py-2.5 text-xs sm:text-sm text-[#BE123C] flex flex-wrap items-center justify-between gap-2.5 shadow-2xs">
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <AlertTriangle className="w-4 h-4 text-[#E11D48] shrink-0 mt-0.5" />
                  <span>{roomError}</span>
                </div>
                {lastFailedAction && activeSession.status === 'ongoing' && (
                  <button
                    type="button"
                    onClick={handleRetryLastAction}
                    disabled={aiLoading || evaluating}
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-[#FFE4E6] active:scale-95 border border-[#FECDD3] text-[#BE123C] text-xs font-semibold transition-all flex items-center gap-1.5 shrink-0 disabled:opacity-50 disabled:cursor-not-allowed shadow-2xs"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Coba Kirim Ulang</span>
                  </button>
                )}
              </div>
            )}

            {/* Input Jawaban */}
            <form
              onSubmit={handleSendAnswer}
              className="p-4 sm:px-6 border-t border-slate-200 bg-white shadow-[0_-1px_3px_rgba(15,23,42,0.03)]"
            >
              <div className="max-w-4xl mx-auto space-y-2.5">
                {isRecording && (
                  <div className="animate-chat-entry rounded-xl border border-[#FECDD3] bg-[#FFF1F2] px-3.5 py-2 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="relative flex h-3 w-3 shrink-0">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#F43F5E] opacity-75" />
                        <span className="relative inline-flex rounded-full h-3 w-3 bg-[#E11D48]" />
                      </span>
                      <span className="text-xs sm:text-sm font-semibold text-[#BE123C] truncate">
                        Merekam jawaban suara...
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-white border border-[#FECDD3] text-xs font-mono font-semibold text-[#BE123C] shrink-0">
                        {formatRecordingDuration(recordingSeconds)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleStopRecording}
                      className="px-3 py-1.5 rounded-lg bg-[#E11D48] hover:bg-[#BE123C] active:scale-95 text-white text-xs font-semibold transition-all flex items-center gap-1.5 shrink-0 shadow-xs"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>Stop</span>
                    </button>
                  </div>
                )}

                {isTranscribing && (
                  <div className="animate-chat-entry rounded-xl border border-blue-200 bg-[#EFF6FF] px-3.5 py-2 flex items-center gap-2.5 text-xs sm:text-sm text-[#1D4ED8] font-medium">
                    <Loader2 className="w-4 h-4 animate-spin text-[#2563EB] shrink-0" />
                    <span>Mentranskripsi &amp; mengirim suara...</span>
                  </div>
                )}

                <div className="flex items-end gap-2.5">
                  <textarea
                    rows={2}
                    value={answerInput}
                    onChange={(e) => setAnswerInput(e.target.value)}
                    onKeyDown={handleAnswerKeyDown}
                    disabled={
                      activeSession.status === 'completed' ||
                      aiLoading ||
                      evaluating ||
                      isRecording ||
                      isTranscribing
                    }
                    placeholder={
                      activeSession.status === 'completed'
                        ? 'Sesi telah selesai. Input dinonaktifkan.'
                        : isRecording
                          ? 'Sedang merekam suara Anda... Tekan Stop setelah selesai berbicara.'
                          : isTranscribing
                            ? 'Mentranskripsi & mengirim suara...'
                            : 'Tulis atau rekam jawaban argumen Anda... (Enter untuk kirim, Shift+Enter baris baru)'
                    }
                    className="flex-1 rounded-xl bg-[#F8FAFC] focus:bg-white border border-[#CBD5E1] px-4 py-3 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-4 focus:ring-blue-600/10 disabled:opacity-60 disabled:bg-slate-100 disabled:cursor-not-allowed transition-all resize-none"
                  />

                  <button
                    type="button"
                    onClick={
                      isRecording ? handleStopRecording : handleStartRecording
                    }
                    disabled={
                      activeSession.status === 'completed' ||
                      aiLoading ||
                      evaluating ||
                      isTranscribing
                    }
                    title={
                      isRecording
                        ? 'Hentikan rekaman'
                        : 'Jawab dengan suara (Voice Note)'
                    }
                    aria-label={
                      isRecording
                        ? 'Hentikan rekaman suara'
                        : 'Rekam jawaban suara'
                    }
                    className={`px-3.5 py-3 rounded-xl font-semibold text-sm transition-all flex items-center gap-2 shrink-0 active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed ${
                      isRecording
                        ? 'bg-[#E11D48] hover:bg-[#BE123C] text-white animate-pulse shadow-md shadow-rose-600/25'
                        : 'bg-slate-100 hover:bg-[#EFF6FF] border border-slate-200 hover:border-blue-300 text-[#475569] hover:text-[#2563EB]'
                    }`}
                  >
                    {isRecording ? (
                      <>
                        <Square className="w-4 h-4 fill-current" />
                        <span className="hidden sm:inline">Stop</span>
                      </>
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                  </button>

                  <button
                    type="submit"
                    disabled={
                      activeSession.status === 'completed' ||
                      aiLoading ||
                      evaluating ||
                      isRecording ||
                      isTranscribing ||
                      !answerInput.trim()
                    }
                    className="px-4 py-3 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed text-white font-semibold text-sm transition-all flex items-center gap-2 shrink-0 shadow-sm shadow-blue-600/20"
                  >
                    <Send className="w-4 h-4" />
                    <span className="hidden sm:inline">Kirim</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
