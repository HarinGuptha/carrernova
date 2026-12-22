import { randomUUID } from 'expo-crypto';
import { File as ExpoFile } from 'expo-file-system';
import type * as DocumentPicker from 'expo-document-picker';
import { Platform } from 'react-native';
import { getSupabaseClient } from '../config/supabase';
import type { ExtractedProfile, ResumeExtractionStatus, SupabaseResumeMetadata } from '../types/resume';

export const MAX_RESUME_BYTES = 10 * 1024 * 1024;
export const PDF_MIME_TYPE = 'application/pdf';
export const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const RESUME_BUCKET = 'resumes';

const resumeSelect = [
  'id',
  'user_id',
  'file_name',
  'mime_type',
  'size_bytes',
  'storage_path',
  'extraction_status',
  'extracted_profile',
  'reviewed_profile',
  'validation_message',
  'extraction_error',
  'is_active',
  'created_at',
  'updated_at',
].join(',');

type ResumeRow = {
  id: string;
  user_id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number | null;
  storage_path: string;
  extraction_status: ResumeExtractionStatus;
  extracted_profile: ExtractedProfile | null;
  reviewed_profile: ExtractedProfile | null;
  validation_message: string | null;
  extraction_error: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export class ResumeFileValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ResumeFileValidationError';
  }
}

export class ResumeUploadCleanupError extends Error {
  constructor(cause: unknown) {
    super('Resume upload failed and its file or metadata could not be fully cleaned up.', { cause });
    this.name = 'ResumeUploadCleanupError';
  }
}

export class ResumeProcessingQueueError extends Error {
  constructor(
    readonly metadata: SupabaseResumeMetadata,
    cause: unknown,
  ) {
    super('Resume uploaded, but processing could not be queued.', { cause });
    this.name = 'ResumeProcessingQueueError';
  }
}

export function validateResumeFileMetadata(fileName: string, mimeType: string, sizeBytes: number) {
  const normalizedName = fileName.trim().toLowerCase();
  const normalizedMimeType = mimeType.trim().toLowerCase();
  const extension = normalizedName.slice(normalizedName.lastIndexOf('.') + 1);
  const supportedType = (extension === 'pdf' && normalizedMimeType === PDF_MIME_TYPE)
    || (extension === 'docx' && normalizedMimeType === DOCX_MIME_TYPE);

  if (!fileName.trim() || !supportedType) {
    throw new ResumeFileValidationError('Choose a PDF or DOCX file with a matching file type.');
  }
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) {
    throw new ResumeFileValidationError('The selected resume is empty or has an invalid file size.');
  }
  if (sizeBytes > MAX_RESUME_BYTES) {
    throw new ResumeFileValidationError('Resume files must be 10 MiB or smaller.');
  }
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function readAsset(asset: DocumentPicker.DocumentPickerAsset): Promise<ArrayBuffer> {
  if (Platform.OS === 'web' && asset.file) {
    return asset.file.arrayBuffer();
  }
  if (Platform.OS === 'web') {
    const response = await fetch(asset.uri);
    if (!response.ok) {
      throw new Error('The selected resume could not be read from the browser.');
    }
    return response.arrayBuffer();
  }

  return toArrayBuffer(await new ExpoFile(asset.uri).bytes());
}

function storageFileName(fileName: string) {
  const safeName = fileName
    .normalize('NFKC')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 120);
  return safeName || 'resume';
}

function mapResumeRow(row: ResumeRow): SupabaseResumeMetadata {
  return {
    id: row.id,
    userId: row.user_id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    storagePath: row.storage_path,
    extractionStatus: row.extraction_status,
    extractedProfile: row.extracted_profile,
    reviewedProfile: row.reviewed_profile,
    validationMessage: row.validation_message,
    extractionError: row.extraction_error,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function isResumeExtractionStatus(value: unknown): value is ResumeExtractionStatus {
  return value === 'pending'
    || value === 'processing'
    || value === 'ready'
    || value === 'invalid'
    || value === 'failed';
}

function isSafeSize(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isSafeInteger(value));
}

function parseResumeRow(value: unknown): ResumeRow {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('The resume service returned invalid metadata.');
  }
  const row = value as Record<string, unknown>;
  const status = row.extraction_status;

  if (
    typeof row.id !== 'string'
    || typeof row.user_id !== 'string'
    || typeof row.file_name !== 'string'
    || typeof row.mime_type !== 'string'
    || !isSafeSize(row.size_bytes)
    || typeof row.storage_path !== 'string'
    || !isResumeExtractionStatus(status)
    || typeof row.is_active !== 'boolean'
    || typeof row.created_at !== 'string'
    || typeof row.updated_at !== 'string'
  ) {
    throw new Error('The resume service returned incomplete metadata.');
  }

  const asNullableString = (item: unknown) => typeof item === 'string' ? item : null;
  const asProfile = (item: unknown): ExtractedProfile | null => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return null;
    }
    const profile = item as Record<string, unknown>;
    const asStringList = (list: unknown) => Array.isArray(list)
      ? list.filter((entry): entry is string => typeof entry === 'string')
      : [];
    return {
      fullName: typeof profile.fullName === 'string' ? profile.fullName : '',
      headline: typeof profile.headline === 'string' ? profile.headline : '',
      skills: asStringList(profile.skills),
      education: asStringList(profile.education),
      experience: asStringList(profile.experience),
      projects: asStringList(profile.projects),
      certifications: asStringList(profile.certifications),
      extractionSource: profile.extractionSource === 'local_fallback'
        ? 'local_fallback'
        : undefined,
    };
  };

  return {
    id: row.id,
    user_id: row.user_id,
    file_name: row.file_name,
    mime_type: row.mime_type,
    size_bytes: row.size_bytes,
    storage_path: row.storage_path,
    extraction_status: status,
    extracted_profile: asProfile(row.extracted_profile),
    reviewed_profile: asProfile(row.reviewed_profile),
    validation_message: asNullableString(row.validation_message),
    extraction_error: asNullableString(row.extraction_error),
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function assertActiveUser(userId: string) {
  const { data, error } = await getSupabaseClient().auth.getSession();
  if (error) {
    throw error;
  }
  if (data.session?.user.id !== userId) {
    throw new Error('Your session changed. Sign in again before continuing.');
  }
}

export async function listSupabaseResumes(userId: string): Promise<SupabaseResumeMetadata[]> {
  await assertActiveUser(userId);
  const { data, error } = await getSupabaseClient()
    .from('resumes')
    .select(resumeSelect)
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    throw error;
  }
  if (!Array.isArray(data)) {
    throw new Error('The resume service returned an invalid resume list.');
  }
  return data.map((row: unknown) => mapResumeRow(parseResumeRow(row)));
}

export async function enqueueResumeProcessing(userId: string, resumeId: string): Promise<string> {
  await assertActiveUser(userId);
  const { data, error } = await getSupabaseClient().rpc('enqueue_resume_processing', {
    p_resume_id: resumeId,
  });

  if (error) {
    throw error;
  }
  if (typeof data !== 'string' || !data) {
    throw new Error('The resume processing request returned no job identifier.');
  }
  return data;
}

export async function uploadSupabaseResume(
  userId: string,
  asset: DocumentPicker.DocumentPickerAsset,
): Promise<SupabaseResumeMetadata> {
  await assertActiveUser(userId);
  const fileName = asset.name.trim();
  const mimeType = asset.mimeType?.trim().toLowerCase() ?? '';
  if (asset.size !== undefined) {
    validateResumeFileMetadata(fileName, mimeType, asset.size);
  } else {
    validateResumeFileMetadata(fileName, mimeType, 1);
  }
  const fileBytes = await readAsset(asset);
  validateResumeFileMetadata(fileName, mimeType, fileBytes.byteLength);

  const client = getSupabaseClient();
  const resumeId = randomUUID();
  const storagePath = `${userId}/resumes/${resumeId}/${storageFileName(fileName)}`;
  const { data: row, error: metadataError } = await client
    .from('resumes')
    .insert({
      id: resumeId,
      user_id: userId,
      file_name: fileName,
      mime_type: mimeType,
      size_bytes: fileBytes.byteLength,
      storage_path: storagePath,
    })
    .select(resumeSelect)
    .single();

  if (metadataError) {
    throw metadataError;
  }

  const metadata = mapResumeRow(parseResumeRow(row));
  try {
    const { error: uploadError } = await client.storage
      .from(RESUME_BUCKET)
      .upload(storagePath, fileBytes, {
        contentType: mimeType,
        upsert: false,
      });

    if (uploadError) {
      throw uploadError;
    }
  } catch (uploadError) {
    const { error: objectCleanupError } = await client.storage
      .from(RESUME_BUCKET)
      .remove([storagePath]);
    const { error: cleanupError } = await client
      .from('resumes')
      .delete()
      .eq('id', resumeId)
      .eq('user_id', userId);

    if (objectCleanupError || cleanupError) {
      throw new ResumeUploadCleanupError(uploadError);
    }
    throw new Error('Resume file upload failed. Please try again.', { cause: uploadError });
  }

  try {
    await enqueueResumeProcessing(userId, resumeId);
  } catch (queueError) {
    throw new ResumeProcessingQueueError(metadata, queueError);
  }

  return metadata;
}

export async function saveReviewedResumeProfile(
  userId: string,
  resumeId: string,
  reviewedProfile: ExtractedProfile,
) {
  await assertActiveUser(userId);
  const { error } = await getSupabaseClient().rpc('save_reviewed_resume_profile', {
    p_resume_id: resumeId,
    p_reviewed_profile: reviewedProfile,
  });
  if (error) {
    throw error;
  }
}
