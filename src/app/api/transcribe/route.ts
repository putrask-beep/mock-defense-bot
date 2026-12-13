import { NextRequest, NextResponse } from 'next/server';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

const GROQ_TRANSCRIPTION_ENDPOINT =
  'https://api.groq.com/openai/v1/audio/transcriptions';
const GROQ_WHISPER_MODEL = 'whisper-large-v3-turbo';
const GROQ_WHISPER_PROMPT =
  'Transkripsi jawaban sidang skripsi mahasiswa Sistem Informasi dalam bahasa Indonesia yang rapi, termasuk istilah teknis seperti COBIT 2019, capability level, serverless, Next.js, Supabase, dan metodologi penelitian.';
const MAX_AUDIO_SIZE_BYTES = 25 * 1024 * 1024; // 25MB
const TRANSCRIBE_TIMEOUT_MS = 30000;

interface GroqTranscriptionResponse {
  text?: string;
  error?: {
    message?: string;
  };
}

function extractBearerToken(request: NextRequest): string | null {
  const authHeader = request.headers.get('authorization');
  if (!authHeader) {
    return null;
  }

  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return null;
  }

  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

export async function POST(request: NextRequest) {
  try {
    const token = extractBearerToken(request);
    if (!token) {
      return NextResponse.json(
        { error: 'Unauthorized: Bearer token tidak ditemukan.' },
        { status: 401 }
      );
    }

    if (!isSupabaseConfigured) {
      return NextResponse.json(
        { error: 'Konfigurasi Supabase di server belum lengkap.' },
        { status: 500 }
      );
    }

    const { data: authData, error: authError } =
      await supabase.auth.getUser(token);
    if (authError || !authData.user) {
      return NextResponse.json(
        { error: 'Unauthorized: Token tidak valid atau sudah kedaluwarsa.' },
        { status: 401 }
      );
    }

    const groqApiKey = process.env.GROQ_API_KEY?.trim() ?? '';
    if (!groqApiKey || groqApiKey === 'ISI_GROQ_API_KEY_DISINI') {
      return NextResponse.json(
        { error: 'GROQ_API_KEY belum dikonfigurasi di server.' },
        { status: 500 }
      );
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { error: 'Bad Request: Body harus berupa multipart/form-data.' },
        { status: 400 }
      );
    }

    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof File)) {
      return NextResponse.json(
        { error: 'File audio tidak ditemukan pada request.' },
        { status: 400 }
      );
    }

    if (fileEntry.size <= 0) {
      return NextResponse.json(
        { error: 'Rekaman suara kosong. Silakan coba rekam ulang.' },
        { status: 400 }
      );
    }

    if (fileEntry.size > MAX_AUDIO_SIZE_BYTES) {
      return NextResponse.json(
        { error: 'Ukuran file audio maksimal adalah 25MB.' },
        { status: 400 }
      );
    }

    const groqFormData = new FormData();
    groqFormData.append('file', fileEntry, fileEntry.name || 'voice-note.webm');
    groqFormData.append('model', GROQ_WHISPER_MODEL);
    groqFormData.append('language', 'id');
    groqFormData.append('temperature', '0');
    groqFormData.append('prompt', GROQ_WHISPER_PROMPT);

    const response = await fetch(GROQ_TRANSCRIPTION_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${groqApiKey}`,
      },
      body: groqFormData,
      signal: AbortSignal.timeout(TRANSCRIBE_TIMEOUT_MS),
    });

    const rawText = await response.text();
    let data: GroqTranscriptionResponse = {};
    try {
      data = JSON.parse(rawText) as GroqTranscriptionResponse;
    } catch {
      // Non-JSON error response
    }

    if (!response.ok) {
      if (response.status === 429) {
        return NextResponse.json(
          {
            error:
              'Batas kecepatan transkripsi AI tercapai, silakan tunggu beberapa detik lalu coba lagi.',
          },
          { status: 429 }
        );
      }

      return NextResponse.json(
        {
          error:
            data.error?.message ||
            `Groq Transcriptions API mengembalikan status ${response.status}.`,
        },
        { status: 502 }
      );
    }

    const transcribedText = data.text?.trim() ?? '';
    if (!transcribedText) {
      return NextResponse.json(
        {
          error:
            'Suara tidak terdengar jelas atau tidak ada kata yang terdeteksi. Silakan rekam ulang.',
        },
        { status: 400 }
      );
    }

    return NextResponse.json({ text: transcribedText });
  } catch (error) {
    const isTimeout =
      error instanceof Error &&
      (error.name === 'TimeoutError' || error.name === 'AbortError');
    const message = isTimeout
      ? 'Waktu transkripsi suara habis (timeout). Silakan rekam lebih singkat atau coba lagi.'
      : error instanceof Error
        ? error.message
        : 'Terjadi kesalahan saat mentranskripsi suara.';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
