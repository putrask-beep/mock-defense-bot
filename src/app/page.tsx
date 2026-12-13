'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import ReactMarkdown, { type Components } from 'react-markdown';
import {
  AlertTriangle,
  Award,
  Briefcase,
  CheckCircle2,
  Clock,
  FileText,
  Flame,
  GraduationCap,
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
  ShieldAlert,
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
  p: ({ children }) => <p className="mb-2.5 last:mb-0 leading-relaxed">{children}</p>,
  strong: ({ children }) => (
    <strong className="font-semibold text-amber-300">{children}</strong>
  ),
  em: ({ children }) => <em className="italic text-slate-100">{children}</em>,
  ul: ({ children }) => (
    <ul className="list-disc pl-5 mb-2.5 space-y-1 last:mb-0">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="list-decimal pl-5 mb-2.5 space-y-1 last:mb-0">{children}</ol>
  ),
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  h1: ({ children }) => (
    <h1 className="text-base font-bold text-amber-300 mb-2 mt-1">{children}</h1>
  ),
  h2: ({ children }) => (
    <h2 className="text-sm font-bold text-amber-300 mb-1.5 mt-1">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="text-sm font-semibold text-amber-300 mb-1.5 mt-1">{children}</h3>
  ),
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-amber-500/50 pl-3 italic text-slate-300 my-2">
      {children}
    </blockquote>
  ),
  code: ({ children }) => (
    <code className="bg-slate-800 px-1.5 py-0.5 rounded text-amber-200 font-mono text-xs">
      {children}
    </code>
  ),
};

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
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 text-slate-400">
          <Loader2 className="w-8 h-8 animate-spin text-amber-500" />
          <p className="text-sm tracking-wide">Mempersiapkan Ruang Penguji...</p>
        </div>
      </div>
    );
  }

  // Kondisi 1: Belum Login
  if (!authSession) {
    return (
      <main className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center px-4 py-10 relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(245,158,11,0.08),transparent_45%),radial-gradient(circle_at_bottom_right,rgba(239,68,68,0.07),transparent_40%)]" />

        <div className="w-full max-w-md relative z-10">
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-slate-900 border border-amber-500/30 shadow-lg shadow-amber-500/10 mb-4">
              <ShieldAlert className="w-7 h-7 text-amber-500" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Mock Defense Bot
            </h1>
            <p className="text-sm text-slate-400 mt-1.5">
              AI Penguji Sidang Proposal/Skripsi &amp; Wawancara Kerja
            </p>
          </div>

          {!isSupabaseConfigured && (
            <div className="mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                Konfigurasi Supabase di <code>.env.local</code> belum diisi.
                Lengkapi URL dan Anon Key untuk mengaktifkan autentikasi.
              </span>
            </div>
          )}

          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl shadow-2xl p-6 backdrop-blur">
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-950 rounded-xl border border-slate-800 mb-6">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  setAuthError(null);
                  setAuthSuccess(null);
                }}
                className={`py-2 text-sm font-medium rounded-lg transition-colors ${
                  authTab === 'login'
                    ? 'bg-amber-500 text-slate-950 font-semibold shadow'
                    : 'text-slate-400 hover:text-slate-200'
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
                className={`py-2 text-sm font-medium rounded-lg transition-colors ${
                  authTab === 'register'
                    ? 'bg-amber-500 text-slate-950 font-semibold shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Daftar Akun
              </button>
            </div>

            {authError && (
              <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-300 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}

            {authSuccess && (
              <div className="mb-4 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-sm text-emerald-300 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{authSuccess}</span>
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5"
                >
                  Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@kampus.ac.id"
                    autoComplete="email"
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 pl-10 pr-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500 transition-colors"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium uppercase tracking-wider text-slate-400 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    autoComplete={
                      authTab === 'login' ? 'current-password' : 'new-password'
                    }
                    className="w-full rounded-xl bg-slate-950 border border-slate-800 pl-10 pr-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500 transition-colors"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed text-slate-950 font-semibold text-sm transition-all flex items-center justify-center gap-2 shadow-lg shadow-amber-500/15"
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
    <div className="h-screen bg-slate-950 text-slate-100 flex overflow-hidden">
      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/70 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar Kiri */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-72 bg-slate-900 border-r border-slate-800 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
              <ShieldAlert className="w-4 h-4 text-amber-500" />
            </div>
            <div>
              <h1 className="text-sm font-bold text-white leading-tight">
                Mock Defense Bot
              </h1>
              <p className="text-[11px] text-slate-400">Ruang Ujian AI</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            aria-label="Tutup menu"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={handleNewSimulation}
            className="w-full py-2.5 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-semibold text-sm transition-all flex items-center justify-center gap-2 shadow-md shadow-amber-500/10 hover:shadow-amber-500/25"
          >
            <Plus className="w-4 h-4" />
            <span>Simulasi Baru</span>
          </button>
        </div>

        <div className="px-4 py-1.5 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Riwayat Sesi
          </span>
          <span className="text-[11px] text-slate-500">{sessions.length}</span>
        </div>

        <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-1.5">
          {sessionsLoading ? (
            <div className="py-8 flex items-center justify-center text-slate-500 text-xs gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-amber-500" />
              <span>Memuat riwayat...</span>
            </div>
          ) : sessions.length === 0 ? (
            <div className="py-8 px-3 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-xl mt-1">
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
                  className={`group rounded-xl p-3 border cursor-pointer transition-all duration-200 hover:scale-[1.015] active:scale-[0.99] ${
                    isSelected
                      ? 'bg-slate-800/90 border-amber-500/60 shadow-md shadow-amber-500/10'
                      : 'bg-slate-950/40 border-slate-800/70 hover:bg-slate-800/60 hover:border-amber-500/40 hover:shadow-md hover:shadow-amber-500/5'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-medium text-slate-100 line-clamp-2 leading-relaxed">
                      {item.topic}
                    </p>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteSession(e, item.id)}
                      disabled={deletingSessionId === item.id}
                      title="Hapus sesi"
                      aria-label={`Hapus sesi ${item.topic}`}
                      className="p-1 rounded-md text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors shrink-0"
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
                      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium border ${
                        item.mode === 'sidang'
                          ? 'bg-amber-500/10 text-amber-300 border-amber-500/25'
                          : 'bg-sky-500/10 text-sky-300 border-sky-500/25'
                      }`}
                    >
                      {item.mode === 'sidang' ? 'Sidang' : 'Wawancara'}
                    </span>

                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium border ${
                        item.strictness === 'killer'
                          ? 'bg-red-500/15 text-red-300 border-red-500/30'
                          : 'bg-slate-800 text-slate-300 border-slate-700'
                      }`}
                    >
                      {item.strictness === 'killer' ? 'Killer' : 'Kritis'}
                    </span>

                    {item.status === 'completed' && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                        {item.final_score !== null
                          ? `${item.final_score}/100`
                          : 'Selesai'}
                      </span>
                    )}

                    {item.document_name && (
                      <span
                        title={item.document_name}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-slate-800/90 text-slate-300 border border-slate-700"
                      >
                        <FileText className="w-2.5 h-2.5 text-amber-400" />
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
        <div className="p-3.5 border-t border-slate-800 bg-slate-900/95">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-wider text-slate-500">
                Peserta Aktif
              </p>
              <p
                className="text-xs font-medium text-slate-200 truncate"
                title={authSession.user.email ?? ''}
              >
                {authSession.user.email}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Keluar"
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-red-500/15 hover:text-red-300 active:scale-95 border border-slate-700 hover:border-red-500/30 text-slate-300 text-xs font-medium transition-all flex items-center gap-1.5 shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Area Utama */}
      <main className="flex-1 flex flex-col min-w-0 h-full bg-slate-950">
        {/* Top bar mobile */}
        <div className="lg:hidden px-4 py-3 border-b border-slate-800 bg-slate-900/80 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 flex items-center gap-2 text-sm"
          >
            <Menu className="w-5 h-5 text-amber-500" />
            <span className="font-semibold">Mock Defense Bot</span>
          </button>
          {activeSession && (
            <button
              type="button"
              onClick={handleNewSimulation}
              className="text-xs px-2.5 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-semibold"
            >
              + Baru
            </button>
          )}
        </div>

        {/* Halaman Setup Simulasi Baru */}
        {!activeSession ? (
          <div className="flex-1 overflow-y-auto px-4 py-8 sm:px-8">
            <div className="max-w-3xl mx-auto">
              <div className="mb-8">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/25 text-amber-400 text-xs font-medium mb-3">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Simulasi Ruang Ujian</span>
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
                  Siapkan Sesi Uji Mental &amp; Argumen Anda
                </h2>
                <p className="text-sm text-slate-400 mt-1.5">
                  Pilih peran penguji, tentukan tingkat tekanan, dan masukkan
                  topik sidang atau posisi kerja yang akan diuji.
                </p>
              </div>

              {setupError && (
                <div className="mb-6 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{setupError}</span>
                </div>
              )}

              <form onSubmit={handleStartSimulation} className="space-y-6">
                {/* Pilihan Mode */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                    1. Pilih Mode Penguji
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <button
                      type="button"
                      onClick={() => setMode('sidang')}
                      className={`text-left p-4 rounded-2xl border transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] ${
                        mode === 'sidang'
                          ? 'bg-amber-500/10 border-amber-500 shadow-lg shadow-amber-500/15'
                          : 'bg-slate-900 border-slate-800 hover:border-amber-500/40 hover:shadow-lg hover:shadow-amber-500/5'
                      }`}
                    >
                      <div className="flex items-center gap-3 mb-2">
                        <div
                          className={`p-2 rounded-xl ${
                            mode === 'sidang'
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          <GraduationCap className="w-5 h-5" />
                        </div>
                        <span className="font-semibold text-white text-sm">
                          Dosen Penguji Sidang
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Menguji ketajaman rumusan masalah, urgensi riset,
                        metodologi, dan validitas data proposal atau skripsi.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMode('wawancara')}
                      className={`text-left p-4 rounded-2xl border transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] ${
                        mode === 'wawancara'
                          ? 'bg-amber-500/10 border-amber-500 shadow-lg shadow-amber-500/15'
                          : 'bg-slate-900 border-slate-800 hover:border-amber-500/40 hover:shadow-lg hover:shadow-amber-500/5'
                      }`}
                    >
                      <div className="flex items-center gap-3 mb-2">
                        <div
                          className={`p-2 rounded-xl ${
                            mode === 'wawancara'
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-slate-800 text-slate-300'
                          }`}
                        >
                          <Briefcase className="w-5 h-5" />
                        </div>
                        <span className="font-semibold text-white text-sm">
                          HRD Wawancara Kerja
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        Menguji studi kasus teknis, pengambilan keputusan, dan
                        pembuktian pengalaman dengan metode STAR.
                      </p>
                    </button>
                  </div>
                </div>

                {/* Pilihan Level Penguji */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                    2. Pilih Level Ketegasan Penguji
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <button
                      type="button"
                      onClick={() => setStrictness('kritis')}
                      className={`text-left p-4 rounded-2xl border transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] ${
                        strictness === 'kritis'
                          ? 'bg-amber-500/10 border-amber-500 shadow-lg shadow-amber-500/15'
                          : 'bg-slate-900 border-slate-800 hover:border-amber-500/40 hover:shadow-lg hover:shadow-amber-500/5'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 mb-1.5">
                        <Scale
                          className={`w-4 h-4 ${
                            strictness === 'kritis'
                              ? 'text-amber-400'
                              : 'text-slate-400'
                          }`}
                        />
                        <span className="font-semibold text-sm text-white">
                          Kritis Standar
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">
                        Objektif, skeptis, terstruktur, dan fokus mencari celah
                        argumen secara formal.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setStrictness('killer')}
                      className={`text-left p-4 rounded-2xl border transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] ${
                        strictness === 'killer'
                          ? 'bg-red-500/10 border-red-500 shadow-lg shadow-red-500/15'
                          : 'bg-slate-900 border-slate-800 hover:border-red-500/40 hover:shadow-lg hover:shadow-red-500/5'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 mb-1.5">
                        <Flame
                          className={`w-4 h-4 ${
                            strictness === 'killer'
                              ? 'text-red-400'
                              : 'text-slate-400'
                          }`}
                        />
                        <span className="font-semibold text-sm text-white">
                          Mode Killer
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">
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
                      className="text-xs font-semibold uppercase tracking-wider text-slate-400"
                    >
                      3. Judul Proposal / Skripsi atau Posisi Kerja
                    </label>
                    <span className="text-[11px] text-slate-500">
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
                        className="text-xs px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 active:scale-95 border border-slate-700 hover:border-amber-500/50 text-slate-300 hover:text-amber-300 transition-all"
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
                    className="w-full rounded-2xl bg-slate-900 border border-slate-800 px-4 py-3 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500 transition-colors resize-none"
                  />
                </div>

                {/* Upload Dokumen Pendukung (Opsional) */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <label
                      htmlFor="document-upload"
                      className="text-xs font-semibold uppercase tracking-wider text-slate-400"
                    >
                      4. Unggah Dokumen Proposal / CV (Opsional)
                    </label>
                    <span className="text-[11px] text-slate-500">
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
                      className={`relative overflow-hidden flex flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed px-4 py-6 text-center transition-all duration-200 ${
                        docUploading
                          ? 'border-amber-500/60 bg-slate-900/95 shadow-lg shadow-amber-500/10 cursor-wait'
                          : 'border-slate-700 bg-slate-900/70 hover:border-amber-500/60 hover:bg-slate-900 hover:shadow-md hover:shadow-amber-500/5 cursor-pointer'
                      }`}
                    >
                      {docUploading ? (
                        <div className="flex flex-col items-center gap-3 w-full max-w-xs">
                          <div className="relative w-14 h-16 rounded-xl bg-slate-950 border border-amber-500/40 flex items-center justify-center overflow-hidden shadow-inner">
                            <FileText className="w-7 h-7 text-amber-400/80" />
                            <div className="absolute inset-x-1 h-0.5 bg-gradient-to-r from-transparent via-amber-400 to-transparent shadow-[0_0_12px_rgba(245,158,11,0.95)] animate-scan-beam" />
                          </div>
                          <div className="space-y-1">
                            <p className="text-xs sm:text-sm font-semibold text-amber-300 transition-opacity duration-300">
                              {scanPhase === 'reading'
                                ? 'Membaca struktur file...'
                                : 'Mengekstrak isi dokumen...'}
                            </p>
                            <div className="flex items-center justify-center gap-2 text-[11px] text-slate-400">
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  scanPhase === 'reading'
                                    ? 'text-amber-300 font-medium'
                                    : 'text-emerald-400'
                                }`}
                              >
                                <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                                Struktur
                              </span>
                              <span className="text-slate-600">→</span>
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  scanPhase === 'extracting'
                                    ? 'text-amber-300 font-medium'
                                    : 'text-slate-500'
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
                          <div className="p-2.5 rounded-xl bg-slate-800 text-amber-400 transition-transform duration-200 group-hover:scale-105">
                            <Upload className="w-5 h-5" />
                          </div>
                          <div>
                            <p className="text-xs sm:text-sm font-medium text-slate-200">
                              Klik untuk memilih file proposal skripsi atau CV
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              AI Penguji akan menggali pertanyaan spesifik dari
                              isi dokumen Anda (maks. 18.000 karakter)
                            </p>
                          </div>
                        </>
                      )}
                    </label>
                  ) : (
                    <div className="animate-chat-entry rounded-2xl border border-emerald-500/45 bg-emerald-500/10 px-4 py-3.5 flex items-center justify-between gap-3 shadow-md shadow-emerald-500/10">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-300 shrink-0 animate-check-pop">
                          <CheckCircle2 className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-xs sm:text-sm font-semibold text-emerald-200 truncate">
                              {uploadedDoc.documentName}
                            </p>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 animate-check-pop">
                              Siap Dianalisis
                            </span>
                          </div>
                          <p className="text-[11px] text-emerald-300/85 mt-0.5">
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
                        className="p-1.5 rounded-lg text-slate-300 hover:text-red-300 hover:bg-red-500/15 active:scale-95 transition-all shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {docError && (
                    <div className="mt-2.5 rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs text-red-300 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                      <span>{docError}</span>
                    </div>
                  )}
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={startingSimulation || docUploading}
                    className="w-full sm:w-auto px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed text-slate-950 font-semibold text-sm transition-all flex items-center justify-center gap-2 shadow-lg shadow-amber-500/15 hover:shadow-amber-500/30"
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
          <div className="flex-1 flex flex-col min-h-0">
            {/* Header Ruang Simulasi */}
            <header className="px-4 sm:px-6 py-4 border-b border-slate-800 bg-slate-900/70 backdrop-blur flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-semibold text-white truncate">
                  {activeSession.topic}
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md font-medium border ${
                      activeSession.mode === 'sidang'
                        ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                        : 'bg-sky-500/10 text-sky-300 border-sky-500/30'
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
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md font-medium border ${
                      activeSession.strictness === 'killer'
                        ? 'bg-red-500/15 text-red-300 border-red-500/30'
                        : 'bg-slate-800 text-slate-300 border-slate-700'
                    }`}
                  >
                    {activeSession.strictness === 'killer' ? (
                      <Flame className="w-3.5 h-3.5 text-red-400" />
                    ) : (
                      <Scale className="w-3.5 h-3.5 text-amber-400" />
                    )}
                    {activeSession.strictness === 'killer'
                      ? 'Mode Killer'
                      : 'Kritis Standar'}
                  </span>

                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-slate-800/80 border border-slate-700 text-slate-300 font-mono">
                    <Clock className="w-3.5 h-3.5 text-amber-400" />
                    Rata-rata latency:{' '}
                    {averageLatencyMs !== null ? `${averageLatencyMs} ms` : '— ms'}
                  </span>

                  {activeSession.document_name && (
                    <span
                      title={`Dokumen Aktif: ${activeSession.document_name}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/35 text-emerald-300 max-w-xs truncate shadow-xs shadow-emerald-500/10"
                    >
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                      <span className="text-[11px] font-semibold shrink-0">
                        Dokumen Aktif:
                      </span>
                      <span className="truncate">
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
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold transition-all flex items-center justify-center gap-2 shrink-0 shadow-lg shadow-red-600/20 hover:shadow-red-500/30"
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
              <div className="px-4 sm:px-6 py-3 bg-emerald-500/10 border-b border-emerald-500/30 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-emerald-300 text-sm font-semibold">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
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
                  className="text-xs px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-semibold transition-all shrink-0"
                >
                  Simulasi Baru
                </button>
              </div>
            )}

            {/* Daftar Pesan */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 space-y-5">
              {messagesLoading ? (
                <div className="h-full flex items-center justify-center text-slate-400 text-sm gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-amber-500" />
                  <span>Memuat transkrip sesi...</span>
                </div>
              ) : (
                <>
                  {messages.map((msg) => {
                    const isUser = msg.role === 'user';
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
                              isUser ? 'text-slate-400' : 'text-amber-400'
                            }`}
                          >
                            {isUser
                              ? 'Anda'
                              : activeSession.mode === 'sidang'
                                ? 'Dosen Penguji AI'
                                : 'Interviewer AI'}
                          </span>
                        </div>

                        <div
                          className={`max-w-[90%] sm:max-w-[78%] rounded-2xl px-4 py-3.5 text-sm leading-relaxed ${
                            isUser
                              ? 'bg-amber-500/15 border border-amber-500/30 text-slate-100 rounded-tr-sm'
                              : 'bg-slate-900 border border-slate-800 text-slate-200 rounded-tl-sm shadow-md'
                          }`}
                        >
                          {isUser ? (
                            <div className="whitespace-pre-wrap break-words">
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

                        {!isUser && msg.latency_ms !== null && (
                          <span className="mt-1.5 px-1 text-[11px] font-mono text-slate-500">
                            Response time: {msg.latency_ms} ms
                          </span>
                        )}
                      </div>
                    );
                  })}

                  {(aiLoading || evaluating) && (
                    <div className="animate-chat-entry flex flex-col items-start">
                      <div
                        className={`relative overflow-hidden rounded-2xl rounded-tl-sm px-4 py-3 bg-slate-900 border text-amber-300 text-sm flex items-center gap-2.5 ${
                          activeSession.document_name ||
                          activeSession.document_context
                            ? 'border-amber-500/40 animate-pulse shadow-md shadow-amber-500/10'
                            : 'border-slate-800'
                        }`}
                      >
                        {(activeSession.document_name ||
                          activeSession.document_context) && (
                          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-amber-500/10 to-transparent animate-shimmer-sweep" />
                        )}
                        <Loader2 className="w-4 h-4 animate-spin text-amber-500 relative z-10 shrink-0" />
                        <span className="relative z-10">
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
              <div className="mx-4 sm:mx-6 mb-3 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs sm:text-sm text-red-300 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{roomError}</span>
                </div>
                {lastFailedAction && activeSession.status === 'ongoing' && (
                  <button
                    type="button"
                    onClick={handleRetryLastAction}
                    disabled={aiLoading || evaluating}
                    className="px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 active:scale-95 border border-red-400/40 text-red-100 text-xs font-semibold transition-all flex items-center gap-1.5 shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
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
              className="p-4 sm:px-6 border-t border-slate-800 bg-slate-900/80"
            >
              <div className="max-w-4xl mx-auto space-y-2.5">
                {isRecording && (
                  <div className="animate-chat-entry rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="relative flex h-3 w-3 shrink-0">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500" />
                      </span>
                      <span className="text-xs sm:text-sm font-medium text-red-200 truncate">
                        Merekam jawaban suara...
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-red-950/80 border border-red-500/30 text-xs font-mono text-red-200 shrink-0">
                        {formatRecordingDuration(recordingSeconds)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleStopRecording}
                      className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 active:scale-95 text-white text-xs font-semibold transition-all flex items-center gap-1.5 shrink-0 shadow-sm shadow-red-600/30"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      <span>Stop</span>
                    </button>
                  </div>
                )}

                {isTranscribing && (
                  <div className="animate-chat-entry rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 flex items-center gap-2.5 text-xs sm:text-sm text-amber-200">
                    <Loader2 className="w-4 h-4 animate-spin text-amber-400 shrink-0" />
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
                    className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-4 py-3 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-amber-500 disabled:opacity-50 disabled:cursor-not-allowed resize-none"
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
                    className={`px-3.5 py-3 rounded-xl font-semibold text-sm transition-all flex items-center gap-2 shrink-0 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed ${
                      isRecording
                        ? 'bg-red-600 hover:bg-red-500 text-white animate-pulse shadow-lg shadow-red-600/30'
                        : 'bg-slate-800 hover:bg-slate-700 border border-slate-700 hover:border-amber-500/50 text-slate-200 hover:text-amber-300'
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
                    className="px-4 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-semibold text-sm transition-all flex items-center gap-2 shrink-0 shadow-md shadow-amber-500/10"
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
