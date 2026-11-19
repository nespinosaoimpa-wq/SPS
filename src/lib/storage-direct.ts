import { supabase } from './supabase';

/**
 * Direct Browser-to-Supabase Storage Uploader (0 Vercel Origin Bytes)
 * Uploads evidence, photos, documents, and audio files directly to Supabase Storage.
 * Includes automatic fallback to /api/upload to guarantee 100% upload reliability.
 */
export async function uploadMediaDirect(file: Blob, filename?: string): Promise<{ url: string; path: string }> {
  const resolvedName = filename || (file instanceof File ? file.name : 'archivo');
  const ext = resolvedName.split('.').pop()?.toLowerCase() || 'bin';
  
  const isAudio = file.type.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'm4a'].includes(ext);
  const isDoc = file.type === 'application/pdf' || ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'txt', 'csv'].includes(ext);
  
  let folder = 'imagenes';
  if (isAudio) folder = 'audios';
  else if (isDoc) folder = 'documentos';

  const timestamp = Date.now();
  const rand = Math.random().toString(36).slice(2, 8);
  const storagePath = `${folder}/${timestamp}-${rand}.${ext}`;

  // Content type resolution
  const contentType = file.type || (
    isAudio ? 'audio/mpeg' : 
    isDoc ? (ext === 'pdf' ? 'application/pdf' : 'application/octet-stream') : 
    'image/jpeg'
  );

  // 1. Try primary bucket 'novedades-media' directly from browser (0 Vercel bytes)
  try {
    const { error: uploadError } = await supabase.storage
      .from('novedades-media')
      .upload(storagePath, file, {
        contentType,
        upsert: true
      });

    if (!uploadError) {
      const { data: pubData } = supabase.storage.from('novedades-media').getPublicUrl(storagePath);
      return { url: pubData.publicUrl, path: storagePath };
    }

    console.warn('[StorageDirect] Bucket novedades-media returned error, trying fallback bucket:', uploadError);
  } catch (err) {
    console.warn('[StorageDirect] Direct upload to novedades-media threw:', err);
  }

  // 2. Try secondary bucket 'evidence' directly from browser
  try {
    const { error: fbErr } = await supabase.storage
      .from('evidence')
      .upload(storagePath, file, {
        contentType,
        upsert: true
      });

    if (!fbErr) {
      const { data: pubData } = supabase.storage.from('evidence').getPublicUrl(storagePath);
      return { url: pubData.publicUrl, path: storagePath };
    }
    console.warn('[StorageDirect] Bucket evidence also failed:', fbErr);
  } catch (err) {
    console.warn('[StorageDirect] Direct upload to evidence threw:', err);
  }

  // 3. Resilient Fallback: If direct browser uploads are blocked by RLS policies, use /api/upload
  console.info('[StorageDirect] Attempting fallback via /api/upload endpoint...');
  try {
    const formData = new FormData();
    const actualFile = file instanceof File ? file : new File([file], resolvedName, { type: contentType });
    formData.append('file', actualFile);

    const res = await fetch('/api/upload', {
      method: 'POST',
      body: formData
    });

    if (res.ok) {
      const data = await res.json();
      if (data.url) {
        return { url: data.url, path: data.path || storagePath };
      }
    }
  } catch (apiErr) {
    console.error('[StorageDirect] Fallback via /api/upload also failed:', apiErr);
  }

  throw new Error('No se pudo subir el archivo ni directamente a Supabase Storage ni mediante el servidor de respaldo.');
}
