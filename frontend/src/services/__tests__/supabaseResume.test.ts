import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import type * as DocumentPicker from 'expo-document-picker';
import { getSupabaseClient } from '../../config/supabase';
import {
  DOCX_MIME_TYPE,
  MAX_RESUME_BYTES,
  PDF_MIME_TYPE,
  ResumeFileValidationError,
  ResumeProcessingQueueError,
  ResumeUploadCleanupError,
  listSupabaseResumes,
  uploadSupabaseResume,
  validateResumeFileMetadata,
} from '../supabaseResume';

jest.mock('expo-crypto', () => ({
  randomUUID: () => '10000000-0000-0000-0000-000000000401',
}));

jest.mock('expo-file-system', () => ({
  File: class {
    async bytes() {
      return new Uint8Array([1, 2, 3]);
    }
  },
}));

jest.mock('../../config/supabase', () => ({
  getSupabaseClient: jest.fn(),
}));

const mockGetSupabaseClient = getSupabaseClient as jest.MockedFunction<typeof getSupabaseClient>;
const operationOrder: string[] = [];
let uploadError: Error | null = null;
let queueError: Error | null = null;
let cleanupError: Error | null = null;
let listedRows: Record<string, unknown>[] | null = null;
let mockClient: ReturnType<typeof getSupabaseClient>;

function createResumeRow(input: Record<string, unknown> = {}) {
  return {
    id: '10000000-0000-0000-0000-000000000401',
    user_id: 'supabase-user-id',
    file_name: 'resume.pdf',
    mime_type: PDF_MIME_TYPE,
    size_bytes: 3,
    storage_path: 'supabase-user-id/resumes/10000000-0000-0000-0000-000000000401/resume.pdf',
    extraction_status: 'pending',
    extracted_profile: null,
    reviewed_profile: null,
    validation_message: null,
    extraction_error: null,
    is_active: false,
    created_at: '2026-12-21T00:00:00.000Z',
    updated_at: '2026-12-21T00:00:00.000Z',
    ...input,
  };
}

function makeAsset(
  name = 'resume.pdf',
  mimeType: string | undefined = PDF_MIME_TYPE,
): DocumentPicker.DocumentPickerAsset {
  return {
    name,
    mimeType,
    size: 3,
    uri: 'file:///cache/resume.pdf',
    lastModified: 1,
    file: {
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    } as File,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  operationOrder.length = 0;
  uploadError = null;
  queueError = null;
  cleanupError = null;
  listedRows = null;

  const query = {
    insert: jest.fn(() => {
      operationOrder.push('metadata');
      return query;
    }),
    select: jest.fn(() => query),
    single: jest.fn(async () => ({ data: createResumeRow(), error: null })),
    delete: jest.fn(() => query),
    eq: jest.fn(() => query),
    order: jest.fn(async () => ({ data: listedRows ?? [], error: null })),
  };
  const client = {
    auth: {
      getSession: jest.fn(async () => ({
        data: { session: { user: { id: 'supabase-user-id' } } },
        error: null,
      })),
    },
    from: jest.fn(() => query),
    storage: {
      from: jest.fn(() => ({
        upload: jest.fn(async () => {
          operationOrder.push('storage');
          return { error: uploadError };
        }),
        remove: jest.fn(async () => ({ error: cleanupError })),
      })),
    },
    rpc: jest.fn(async () => {
      operationOrder.push('enqueue');
      return { data: queueError ? null : '20000000-0000-0000-0000-000000000401', error: queueError };
    }),
  };
  mockClient = client as unknown as ReturnType<typeof getSupabaseClient>;
  mockGetSupabaseClient.mockReturnValue(mockClient);
});

describe('Supabase resume uploads', () => {
  test('accepts PDF and DOCX at the inclusive 10 MiB limit', () => {
    expect(() => validateResumeFileMetadata('resume.pdf', PDF_MIME_TYPE, MAX_RESUME_BYTES)).not.toThrow();
    expect(() => validateResumeFileMetadata('resume.docx', DOCX_MIME_TYPE, MAX_RESUME_BYTES)).not.toThrow();
  });

  test('rejects empty, oversized, and mismatched file metadata', () => {
    expect(() => validateResumeFileMetadata('resume.pdf', PDF_MIME_TYPE, 0))
      .toThrow(ResumeFileValidationError);
    expect(() => validateResumeFileMetadata('resume.pdf', PDF_MIME_TYPE, MAX_RESUME_BYTES + 1))
      .toThrow('10 MiB or smaller');
    expect(() => validateResumeFileMetadata('resume.pdf', DOCX_MIME_TYPE, 3))
      .toThrow('matching file type');
  });

  test('creates metadata before uploading and queues only after the private upload succeeds', async () => {
    const metadata = await uploadSupabaseResume('supabase-user-id', makeAsset());

    expect(operationOrder).toEqual(['metadata', 'storage', 'enqueue']);
    expect(metadata.storagePath).toBe(
      'supabase-user-id/resumes/10000000-0000-0000-0000-000000000401/resume.pdf',
    );
    expect(metadata.extractionStatus).toBe('pending');
  });

  test('preserves local-fallback provenance when loading processed resumes', async () => {
    listedRows = [createResumeRow({
      extraction_status: 'ready',
      extracted_profile: {
        fullName: '',
        headline: '',
        skills: ['Go'],
        education: [],
        experience: [],
        projects: [],
        certifications: [],
        extractionSource: 'local_fallback',
      },
    })];

    const resumes = await listSupabaseResumes('supabase-user-id');

    expect(resumes[0].extractedProfile?.extractionSource).toBe('local_fallback');
  });

  test('removes metadata if the private object upload fails and does not enqueue', async () => {
    uploadError = new Error('storage unavailable');

    await expect(uploadSupabaseResume('supabase-user-id', makeAsset()))
      .rejects.toThrow('Resume file upload failed');

    expect(mockClient.from).toHaveBeenCalledTimes(2);
    expect(operationOrder).toEqual(['metadata', 'storage']);
  });

  test('surfaces incomplete cleanup after a failed object upload', async () => {
    uploadError = new Error('storage unavailable');
    cleanupError = new Error('cleanup unavailable');

    const result = await uploadSupabaseResume('supabase-user-id', makeAsset())
      .then(() => null, (error: unknown) => error);

    expect(result).toBeInstanceOf(ResumeUploadCleanupError);
  });

  test('keeps uploaded metadata available for retry when enqueue fails', async () => {
    queueError = new Error('queue unavailable');

    const result = await uploadSupabaseResume('supabase-user-id', makeAsset())
      .then(() => null, (error: unknown) => error);

    expect(result).toBeInstanceOf(ResumeProcessingQueueError);
    expect(result).toMatchObject({
      metadata: { id: '10000000-0000-0000-0000-000000000401' },
    });

    expect(operationOrder).toEqual(['metadata', 'storage', 'enqueue']);
    expect(mockClient.from).toHaveBeenCalledTimes(1);
  });
});
