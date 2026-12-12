import { NextRequest, NextResponse } from 'next/server';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
const MAX_DOCUMENT_CHARS = 18000;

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

function getSupportedExtension(
  fileName: string,
  mimeType: string
): 'pdf' | 'docx' | 'txt' | null {
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith('.pdf') || mimeType === 'application/pdf') {
    return 'pdf';
  }
  if (
    lowerName.endsWith('.docx') ||
    mimeType ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (lowerName.endsWith('.txt') || mimeType === 'text/plain') {
    return 'txt';
  }
  return null;
}

function cleanDocumentText(input: string): string {
  return input
    .replace(/\r\n?/g, '\n')
    .replace(/[\t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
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
        { error: 'File dokumen tidak ditemukan pada request.' },
        { status: 400 }
      );
    }

    if (fileEntry.size <= 0) {
      return NextResponse.json(
        { error: 'File yang diunggah kosong.' },
        { status: 400 }
      );
    }

    if (fileEntry.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: 'Ukuran file maksimal adalah 5MB.' },
        { status: 400 }
      );
    }

    const extension = getSupportedExtension(fileEntry.name, fileEntry.type);
    if (!extension) {
      return NextResponse.json(
        {
          error:
            'Format file tidak didukung. Gunakan file PDF (.pdf), Word (.docx), atau teks (.txt).',
        },
        { status: 400 }
      );
    }

    const arrayBuffer = await fileEntry.arrayBuffer();
    let rawText = '';

    if (extension === 'txt') {
      rawText = new TextDecoder('utf-8').decode(arrayBuffer);
    } else if (extension === 'docx') {
      const result = await mammoth.extractRawText({
        buffer: Buffer.from(arrayBuffer),
      });
      rawText = result.value;
    } else {
      const { text } = await extractText(new Uint8Array(arrayBuffer), {
        mergePages: true,
      });
      rawText = text;
    }

    const cleanedText = cleanDocumentText(rawText);
    if (!cleanedText) {
      return NextResponse.json(
        {
          error:
            'Dokumen tidak mengandung teks yang dapat dibaca (misalnya PDF berupa gambar hasil scan).',
        },
        { status: 400 }
      );
    }

    const truncated = cleanedText.length > MAX_DOCUMENT_CHARS;
    const documentContext = cleanedText.slice(0, MAX_DOCUMENT_CHARS);

    return NextResponse.json({
      documentName: fileEntry.name,
      documentContext,
      charCount: documentContext.length,
      originalLength: cleanedText.length,
      truncated,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Gagal mengekstrak teks dari dokumen.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
