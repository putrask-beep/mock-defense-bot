import { NextRequest, NextResponse } from 'next/server';
import {
  isSupabaseConfigured,
  supabase,
  type DefenseAction,
  type DefenseChatMessage,
  type DefenseMode,
  type DefenseStrictness,
} from '@/lib/supabase';

const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'] as const;
const GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-3.8-flash',
] as const;

const MAX_WINDOW_MESSAGES = 6;
const MAX_OLD_MESSAGE_CHARS = 1200;
const MAX_LATEST_USER_MESSAGE_CHARS = 2500;
const MAX_CHAT_OUTPUT_TOKENS = 600;
const MAX_EVALUATE_OUTPUT_TOKENS = 1200;

interface DefenseRequestBody {
  mode: DefenseMode;
  strictness: DefenseStrictness;
  topic: string;
  messages: DefenseChatMessage[];
  action: DefenseAction;
  documentName: string | null;
  documentContext: string | null;
}

interface GroqMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface GroqApiResponse {
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  error?: {
    message?: string;
  };
}

interface GeminiPart {
  text?: string;
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
}

interface GeminiApiResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiPart[];
    };
  }>;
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

function isDefenseMode(value: unknown): value is DefenseMode {
  return value === 'sidang' || value === 'wawancara';
}

function isDefenseStrictness(value: unknown): value is DefenseStrictness {
  return value === 'kritis' || value === 'killer';
}

function isDefenseAction(value: unknown): value is DefenseAction {
  return value === 'start' || value === 'reply' || value === 'evaluate';
}

function sanitizeMessages(rawMessages: unknown): DefenseChatMessage[] | null {
  if (rawMessages === undefined || rawMessages === null) {
    return [];
  }

  if (!Array.isArray(rawMessages)) {
    return null;
  }

  const parsed: DefenseChatMessage[] = [];
  for (const item of rawMessages) {
    if (
      typeof item !== 'object' ||
      item === null ||
      !('role' in item) ||
      !('content' in item)
    ) {
      return null;
    }

    const role = (item as { role: unknown }).role;
    const content = (item as { content: unknown }).content;

    if (
      (role !== 'user' && role !== 'assistant') ||
      typeof content !== 'string'
    ) {
      return null;
    }

    const trimmedContent = content.trim();
    if (trimmedContent.length > 0) {
      parsed.push({ role, content: trimmedContent });
    }
  }

  return parsed;
}

function truncateMessageContent(content: string, maxChars: number): string {
  if (content.length <= maxChars) {
    return content;
  }
  return `${content.slice(0, maxChars - 3)}...`;
}

function applySlidingWindow(
  messages: DefenseChatMessage[]
): DefenseChatMessage[] {
  if (messages.length === 0) {
    return [];
  }

  const recent = messages.slice(-MAX_WINDOW_MESSAGES);
  let lastUserIndex = -1;
  for (let i = recent.length - 1; i >= 0; i--) {
    if (recent[i].role === 'user') {
      lastUserIndex = i;
      break;
    }
  }

  return recent.map((msg, index) => {
    const limit =
      index === lastUserIndex
        ? MAX_LATEST_USER_MESSAGE_CHARS
        : MAX_OLD_MESSAGE_CHARS;
    return {
      role: msg.role,
      content: truncateMessageContent(msg.content, limit),
    };
  });
}

function parseRequestBody(raw: unknown): DefenseRequestBody | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }

  const body = raw as Record<string, unknown>;
  const topic = typeof body.topic === 'string' ? body.topic.trim() : '';

  if (
    !isDefenseMode(body.mode) ||
    !isDefenseStrictness(body.strictness) ||
    !isDefenseAction(body.action) ||
    topic.length === 0
  ) {
    return null;
  }

  const messages = sanitizeMessages(body.messages);
  if (messages === null) {
    return null;
  }

  const rawDocName =
    typeof body.documentName === 'string' ? body.documentName.trim() : '';
  const rawDocContext =
    typeof body.documentContext === 'string' ? body.documentContext.trim() : '';

  return {
    mode: body.mode,
    strictness: body.strictness,
    topic,
    messages,
    action: body.action,
    documentName: rawDocName.length > 0 ? rawDocName : null,
    documentContext:
      rawDocContext.length > 0 ? rawDocContext.slice(0, 18000) : null,
  };
}

const MAX_CHAT_DOCUMENT_CHARS = 6000;
const MAX_EVALUATE_DOCUMENT_CHARS = 2500;

function buildSystemPrompt(
  mode: DefenseMode,
  strictness: DefenseStrictness,
  topic: string,
  action: DefenseAction,
  documentContext: string | null,
  documentName: string | null
): string {
  const personaInstruction =
    mode === 'sidang'
      ? `Anda adalah Dosen Penguji Sidang Proposal/Skripsi yang sangat kritis, skeptis, tidak mudah memuji, dan selalu mengejar celah metodologi penelitian, ketajaman rumusan masalah, urgensi ilmiah, batasan masalah, serta validitas dan reliabilitas data pada topik: "${topic}".`
      : `Anda adalah HRD / User Interviewer senior yang tajam, tidak basa-basi, dan menguji kedalaman studi kasus teknis, pengambilan keputusan, serta metode STAR (Situation, Task, Action, Result) secara konkret untuk posisi/topik kerja: "${topic}".`;

  const strictnessInstruction =
    strictness === 'killer'
      ? 'Mode penguji adalah KILLER: gunakan gaya bicara jauh lebih singkat, menekan, skeptis, dingin, dan langsung mengkritik keras jawaban yang normatif, klise, defensif, atau bertele-tele tanpa bukti konkret.'
      : 'Mode penguji adalah KRITIS: gunakan gaya bicara formal, tegas, objektif, skeptis, dan tidak mudah memuji meskipun jawaban terdengar rapi.';

  let actionInstruction = '';
  if (action === 'start') {
    actionInstruction =
      'Tugas Anda sekarang (START): Langsung buka sesi secara formal dalam tepat 1 kalimat, lalu langsung lontarkan Pertanyaan #1 yang tajam dan spesifik sesuai topik. Wajib hanya ada 1 pertanyaan saja, tanpa pengantar panjang dan tanpa basa-basi.';
  } else if (action === 'reply') {
    actionInstruction = `Tugas Anda sekarang (REPLY):
1. Evaluasi terlebih dahulu seluruh jawaban peserta dari awal percakapan terhadap konteks topik${documentContext ? ' serta isi dokumen yang dilampirkan (rumusan masalah, urgensi, metodologi, objek/data pada sidang atau klaim pengalaman/studi kasus pada wawancara)' : ' (rumusan masalah, urgensi, metodologi, objek/data pada sidang atau studi kasus teknis/STAR pada wawancara)'}.
2. DILARANG menanyakan "apakah Anda sudah cukup puas" atau menawarkan pengakhiran sesi di setiap balasan chat.
3. Jika Anda MASIH menemukan celah, kelemahan argumen, jawaban normatif, atau aspek inti penting yang belum terjawab/belum teruji (atau jika peserta baru saja menyatakan ingin melanjutkan sesi pendalaman), berikan tanggapan kritis singkat (1-2 kalimat) lalu langsung lontarkan tepat 1 pertanyaan lanjutan yang menukik TANPA menawarkan akhir sesi.
4. HANYA JIKA seluruh aspek inti pengujian sudah dijawab peserta secara komprehensif, mendalam, dan memadai sehingga tidak ada lagi celah utama yang tertinggal, barulah nyatakan secara singkat bahwa pengujian inti telah tercakup dengan baik, lalu tanyakan persis kalimat ini: "Apakah Anda sudah cukup puas dengan pengujian ini dan ingin mengakhiri sesi untuk melihat penilaian akhir, atau masih ingin melanjutkan sesi pendalaman?"
5. Jangan bersikap ramah berlebihan dan jangan pernah memberi lebih dari 1 pertanyaan sekaligus.`;
  } else {
    actionInstruction = `Tugas Anda sekarang (EVALUATE): Akhiri simulasi dan berikan laporan evaluasi objektif dan terstruktur dalam Bahasa Indonesia dengan format WAJIB persis seperti berikut (jangan ubah label header-nya):

**Skor Akhir:** [angka bulat 0-100]/100
**Ringkasan Performa:** [ringkasan objektif performa keseluruhan]
**Kekuatan Jawaban:** [poin kekuatan yang benar-benar terbukti dari jawaban]
**Kelemahan & Celah Kritis:** [kelemahan argumen, data, atau jawaban yang gagal dipertahankan]
**Rekomendasi Perbaikan:** [langkah perbaikan konkret dan terukur]`;
  }

  let documentInstruction: string | null = null;
  if (documentContext) {
    if (action === 'evaluate') {
      const evalDocExcerpt = documentContext.slice(
        0,
        MAX_EVALUATE_DOCUMENT_CHARS
      );
      documentInstruction = `Dokumen pendukung terlampir${documentName ? ` ("${documentName}")` : ''}. Gunakan ringkasan awal dokumen berikut sebatas sebagai konteks topik, dan fokuskan penilaian utama pada kualitas argumen, ketepatan jawaban, serta pembuktian yang diberikan peserta selama percakapan:\n\n=== RINGKASAN AWAL DOKUMEN ===\n${evalDocExcerpt}\n=== AKHIR RINGKASAN ===`;
    } else {
      const chatDocExcerpt = documentContext.slice(0, MAX_CHAT_DOCUMENT_CHARS);
      documentInstruction =
        mode === 'sidang'
          ? `Peserta telah mengunggah dokumen proposal/skripsi${documentName ? ` ("${documentName}")` : ''}. Gunakan isi dokumen berikut sebagai dasar utama untuk menggali pertanyaan yang tajam, spesifik, dan langsung menguji rumusan masalah, metodologi, objek penelitian, validitas data, serta celah argumen yang tertulis di dalamnya (kutip atau rujuk poin spesifik dari dokumen saat menguji):\n\n=== ISI DOKUMEN ===\n${chatDocExcerpt}\n=== AKHIR DOKUMEN ===`
          : `Kandidat telah mengunggah dokumen CV/portofolio/referensi${documentName ? ` ("${documentName}")` : ''}. Gunakan isi dokumen berikut sebagai dasar utama untuk menggali pertanyaan yang tajam, spesifik, dan memverifikasi langsung klaim proyek, pengalaman kerja, teknologi, metrik hasil, serta celah atau inkonsistensi yang tertulis di dalamnya:\n\n=== ISI DOKUMEN ===\n${chatDocExcerpt}\n=== AKHIR DOKUMEN ===`;
    }
  }

  return [
    'Gunakan Bahasa Indonesia yang baku, profesional, realistis, dan tegas.',
    personaInstruction,
    strictnessInstruction,
    ...(documentInstruction ? [documentInstruction] : []),
    actionInstruction,
  ].join('\n\n');
}

function buildGeminiContents(
  mode: DefenseMode,
  topic: string,
  action: DefenseAction,
  messages: DefenseChatMessage[]
): GeminiContent[] {
  const contents: GeminiContent[] = [];

  const pushMessage = (role: 'user' | 'model', text: string) => {
    const previous = contents[contents.length - 1];
    if (previous && previous.role === role) {
      previous.parts[0].text = `${previous.parts[0].text}\n\n${text}`;
      return;
    }
    contents.push({ role, parts: [{ text }] });
  };

  if (action === 'start' || messages.length === 0) {
    const startPrompt =
      mode === 'sidang'
        ? `Saya siap memulai simulasi sidang proposal/skripsi dengan topik: "${topic}". Silakan buka sesi dan berikan pertanyaan pertama.`
        : `Saya siap memulai simulasi wawancara kerja untuk posisi/topik: "${topic}". Silakan buka sesi dan berikan pertanyaan pertama.`;
    pushMessage('user', startPrompt);
    return contents;
  }

  if (messages[0].role === 'assistant') {
    const introContext =
      mode === 'sidang'
        ? `Mulai sesi sidang dengan topik: "${topic}".`
        : `Mulai sesi wawancara untuk topik: "${topic}".`;
    pushMessage('user', introContext);
  }

  for (const message of messages) {
    pushMessage(message.role === 'assistant' ? 'model' : 'user', message.content);
  }

  if (action === 'evaluate') {
    pushMessage(
      'user',
      'Sesi tanya jawab telah selesai. Berikan laporan evaluasi lengkap dan skor akhir sesuai format wajib.'
    );
  } else if (contents[contents.length - 1]?.role !== 'user') {
    pushMessage(
      'user',
      'Silakan berikan tanggapan dan 1 pertanyaan lanjutan yang menukik.'
    );
  }

  return contents;
}

function extractFinalScore(reply: string): number | null {
  const labeledMatch = reply.match(
    /Skor\s*Akhir\s*[:\-*]*(?:\*\*)?\s*(\d{1,3})\s*(?:\/\s*100)?/i
  );
  const fallbackMatch = labeledMatch ?? reply.match(/(\d{1,3})\s*\/\s*100/);

  if (!fallbackMatch) {
    return null;
  }

  const score = Number.parseInt(fallbackMatch[1], 10);
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    return null;
  }

  return score;
}

const MAX_RETRIES = 1;
const RETRY_DELAY_MS = 1000;
const REQUEST_TIMEOUT_MS = 15000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const RATE_LIMIT_FRIENDLY_MESSAGE =
  'Batas kecepatan AI tercapai, silakan tunggu beberapa detik lalu klik Coba Kirim Ulang';

function isHighDemandError(status: number | undefined, message: string): boolean {
  return status === 503 || /\b503\b|high\s*demand/i.test(message);
}

function isRateLimitError(status: number | undefined, message: string): boolean {
  return (
    status === 429 ||
    /\b429\b|rate\s*limit|tokens\s*per\s*minute|\bTPM\b/i.test(message)
  );
}

function buildGroqMessages(
  mode: DefenseMode,
  topic: string,
  action: DefenseAction,
  systemPrompt: string,
  messages: DefenseChatMessage[]
): GroqMessage[] {
  const result: GroqMessage[] = [{ role: 'system', content: systemPrompt }];

  if (action === 'start' || messages.length === 0) {
    const startPrompt =
      mode === 'sidang'
        ? `Saya siap memulai simulasi sidang proposal/skripsi dengan topik: "${topic}". Silakan buka sesi dan berikan pertanyaan pertama.`
        : `Saya siap memulai simulasi wawancara kerja untuk posisi/topik: "${topic}". Silakan buka sesi dan berikan pertanyaan pertama.`;
    result.push({ role: 'user', content: startPrompt });
    return result;
  }

  for (const message of messages) {
    result.push({ role: message.role, content: message.content });
  }

  if (action === 'evaluate') {
    result.push({
      role: 'user',
      content:
        'Sesi tanya jawab telah selesai. Berikan laporan evaluasi lengkap dan skor akhir sesuai format wajib.',
    });
  } else if (result[result.length - 1]?.role !== 'user') {
    result.push({
      role: 'user',
      content: 'Silakan berikan tanggapan dan 1 pertanyaan lanjutan yang menukik.',
    });
  }

  return result;
}

async function callGroq(
  apiKey: string,
  groqMessages: GroqMessage[],
  action: DefenseAction,
  startTime: number
): Promise<{ reply: string; latencyMs: number; modelUsed: string }> {
  let lastErrorMessage = 'Gagal menghubungi layanan Groq API.';
  let sawRateLimitError = false;

  for (let retry = 0; retry <= MAX_RETRIES; retry++) {
    let sawRetryableError = false;

    for (const model of GROQ_MODELS) {
      const attemptStart = Date.now();

      try {
        const response = await fetch(GROQ_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          body: JSON.stringify({
            model,
            messages: groqMessages,
            temperature: action === 'evaluate' ? 0.4 : 0.7,
            max_tokens:
              action === 'evaluate'
                ? MAX_EVALUATE_OUTPUT_TOKENS
                : MAX_CHAT_OUTPUT_TOKENS,
          }),
        });

        const rawText = await response.text();
        let data: GroqApiResponse = {};
        try {
          data = JSON.parse(rawText) as GroqApiResponse;
        } catch {
          // Non-JSON error response body
        }

        const attemptDurationMs = Date.now() - attemptStart;

        if (!response.ok) {
          const errorMessage =
            data.error?.message ||
            `Groq API (${model}) mengembalikan status ${response.status}.`;
          lastErrorMessage = errorMessage;

          console.log(
            `[Groq] attempt=${retry + 1} model=${model} status=${response.status} duration=${attemptDurationMs}ms error="${errorMessage}"`
          );

          if (isRateLimitError(response.status, errorMessage)) {
            sawRateLimitError = true;
          } else if (isHighDemandError(response.status, errorMessage)) {
            sawRetryableError = true;
          }
          continue;
        }

        const reply = data.choices?.[0]?.message?.content?.trim() ?? '';
        if (!reply) {
          lastErrorMessage = `Groq API (${model}) mengembalikan respons kosong.`;
          console.log(
            `[Groq] attempt=${retry + 1} model=${model} status=200_empty duration=${attemptDurationMs}ms`
          );
          continue;
        }

        console.log(
          `[Groq] attempt=${retry + 1} model=${model} status=200 duration=${attemptDurationMs}ms`
        );

        return {
          reply,
          latencyMs: Date.now() - startTime,
          modelUsed: model,
        };
      } catch (error) {
        const attemptDurationMs = Date.now() - attemptStart;
        const isTimeout =
          error instanceof Error &&
          (error.name === 'TimeoutError' || error.name === 'AbortError');
        const errorMessage = isTimeout
          ? `Request ke Groq (${model}) melebihi batas timeout ${REQUEST_TIMEOUT_MS}ms.`
          : error instanceof Error
            ? error.message
            : `Kesalahan jaringan saat memanggil Groq (${model}).`;
        lastErrorMessage = errorMessage;

        console.log(
          `[Groq] attempt=${retry + 1} model=${model} status=${isTimeout ? 'timeout' : 'exception'} duration=${attemptDurationMs}ms error="${errorMessage}"`
        );

        if (isRateLimitError(undefined, errorMessage)) {
          sawRateLimitError = true;
        } else if (isHighDemandError(undefined, errorMessage)) {
          sawRetryableError = true;
        }
      }
    }

    if (!sawRetryableError || retry >= MAX_RETRIES) {
      break;
    }

    await sleep(RETRY_DELAY_MS);
  }

  if (sawRateLimitError) {
    throw new Error(RATE_LIMIT_FRIENDLY_MESSAGE);
  }

  throw new Error(lastErrorMessage);
}

async function callGeminiWithFallback(
  apiKey: string,
  systemPrompt: string,
  contents: GeminiContent[],
  action: DefenseAction,
  startTime: number
): Promise<{ reply: string; latencyMs: number; modelUsed: string }> {
  let lastErrorMessage = 'Gagal menghubungi layanan Gemini API.';
  let sawRateLimitError = false;

  for (let retry = 0; retry <= MAX_RETRIES; retry++) {
    let sawRetryableError = false;

    for (const model of GEMINI_MODELS) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
      const attemptStart = Date.now();

      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: systemPrompt }],
            },
            contents,
            generationConfig: {
              temperature: action === 'evaluate' ? 0.4 : 0.7,
              maxOutputTokens:
                action === 'evaluate'
                  ? MAX_EVALUATE_OUTPUT_TOKENS
                  : MAX_CHAT_OUTPUT_TOKENS,
              thinkingConfig: {
                thinkingBudget: 0,
              },
            },
          }),
        });

        const rawText = await response.text();
        let data: GeminiApiResponse = {};
        try {
          data = JSON.parse(rawText) as GeminiApiResponse;
        } catch {
          // Non-JSON error response body (e.g. gateway 503)
        }

        const attemptDurationMs = Date.now() - attemptStart;

        if (!response.ok) {
          const errorMessage =
            data.error?.message ||
            `Gemini API (${model}) mengembalikan status ${response.status}.`;
          lastErrorMessage = errorMessage;

          console.log(
            `[Gemini] attempt=${retry + 1} model=${model} status=${response.status} duration=${attemptDurationMs}ms error="${errorMessage}"`
          );

          if (isRateLimitError(response.status, errorMessage)) {
            sawRateLimitError = true;
          } else if (isHighDemandError(response.status, errorMessage)) {
            sawRetryableError = true;
          }
          continue;
        }

        const reply = (data.candidates?.[0]?.content?.parts ?? [])
          .map((part) => part.text ?? '')
          .join('')
          .trim();

        if (!reply) {
          lastErrorMessage = `Gemini API (${model}) mengembalikan respons kosong.`;
          console.log(
            `[Gemini] attempt=${retry + 1} model=${model} status=200_empty duration=${attemptDurationMs}ms`
          );
          continue;
        }

        console.log(
          `[Gemini] attempt=${retry + 1} model=${model} status=200 duration=${attemptDurationMs}ms`
        );

        return {
          reply,
          latencyMs: Date.now() - startTime,
          modelUsed: model,
        };
      } catch (error) {
        const attemptDurationMs = Date.now() - attemptStart;
        const isTimeout =
          error instanceof Error &&
          (error.name === 'TimeoutError' || error.name === 'AbortError');
        const errorMessage = isTimeout
          ? `Request ke ${model} melebihi batas timeout ${REQUEST_TIMEOUT_MS}ms.`
          : error instanceof Error
            ? error.message
            : `Kesalahan jaringan saat memanggil ${model}.`;
        lastErrorMessage = errorMessage;

        console.log(
          `[Gemini] attempt=${retry + 1} model=${model} status=${isTimeout ? 'timeout' : 'exception'} duration=${attemptDurationMs}ms error="${errorMessage}"`
        );

        if (isHighDemandError(undefined, errorMessage)) {
          sawRetryableError = true;
        }
      }
    }

    if (!sawRetryableError || retry >= MAX_RETRIES) {
      break;
    }

    await sleep(RETRY_DELAY_MS);
  }

  if (sawRateLimitError) {
    throw new Error(RATE_LIMIT_FRIENDLY_MESSAGE);
  }

  throw new Error(lastErrorMessage);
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

    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData.user) {
      return NextResponse.json(
        { error: 'Unauthorized: Token tidak valid atau sudah kedaluwarsa.' },
        { status: 401 }
      );
    }

    const groqApiKey = process.env.GROQ_API_KEY?.trim() ?? '';
    const geminiApiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
    const hasGroqKey =
      groqApiKey.length > 0 && groqApiKey !== 'ISI_GROQ_API_KEY_DISINI';
    const hasGeminiKey =
      geminiApiKey.length > 0 &&
      geminiApiKey !== 'ISI_GEMINI_API_KEY_AIZA_DISINI';

    if (!hasGroqKey && !hasGeminiKey) {
      return NextResponse.json(
        {
          error:
            'GROQ_API_KEY atau GEMINI_API_KEY belum dikonfigurasi di server.',
        },
        { status: 500 }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Bad Request: Body JSON tidak valid.' },
        { status: 400 }
      );
    }

    const parsedBody = parseRequestBody(rawBody);
    if (!parsedBody) {
      return NextResponse.json(
        {
          error:
            'Bad Request: Pastikan mode (sidang|wawancara), strictness (kritis|killer), topic, messages, dan action (start|reply|evaluate) valid.',
        },
        { status: 400 }
      );
    }

    const {
      mode,
      strictness,
      topic,
      messages,
      action,
      documentContext,
      documentName,
    } = parsedBody;
    const windowedMessages = applySlidingWindow(messages);
    const systemPrompt = buildSystemPrompt(
      mode,
      strictness,
      topic,
      action,
      documentContext,
      documentName
    );
    const startTime = Date.now();

    let result: { reply: string; latencyMs: number; modelUsed: string };

    if (hasGroqKey) {
      try {
        const groqMessages = buildGroqMessages(
          mode,
          topic,
          action,
          systemPrompt,
          windowedMessages
        );
        result = await callGroq(groqApiKey, groqMessages, action, startTime);
      } catch (groqError) {
        if (!hasGeminiKey) {
          throw groqError;
        }
        console.warn(
          '[DefenseAPI] Groq gagal, beralih ke fallback terakhir Gemini:',
          groqError instanceof Error ? groqError.message : groqError
        );
        const contents = buildGeminiContents(
          mode,
          topic,
          action,
          windowedMessages
        );
        result = await callGeminiWithFallback(
          geminiApiKey,
          systemPrompt,
          contents,
          action,
          startTime
        );
      }
    } else {
      const contents = buildGeminiContents(
        mode,
        topic,
        action,
        windowedMessages
      );
      result = await callGeminiWithFallback(
        geminiApiKey,
        systemPrompt,
        contents,
        action,
        startTime
      );
    }

    const { reply, latencyMs, modelUsed } = result;

    const finalScore = action === 'evaluate' ? extractFinalScore(reply) : null;

    return NextResponse.json({
      reply,
      latencyMs,
      finalScore,
      modelUsed,
    });
  } catch (error) {
    const rawMessage =
      error instanceof Error
        ? error.message
        : 'Terjadi kesalahan internal pada server.';
    const isRateLimit =
      rawMessage === RATE_LIMIT_FRIENDLY_MESSAGE ||
      isRateLimitError(undefined, rawMessage);
    return NextResponse.json(
      { error: isRateLimit ? RATE_LIMIT_FRIENDLY_MESSAGE : rawMessage },
      { status: isRateLimit ? 429 : 502 }
    );
  }
}
