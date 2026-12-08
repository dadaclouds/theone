// Stores clinical note text in Binary resources, as the Medplum rules require (never base64 in
// Attachment.data). A draft reuses one Binary, overwritten on each autosave, so drafting does not
// leave orphaned files. Overwriting replaces the content (Binary updates are not versioned), so a
// signed note records a SHA-1 hash of its text in Attachment.hash and readers check it.
import type { MedplumClient } from '@medplum/core';
import type { Attachment, DocumentReference, Patient, Reference } from '@medplum/fhirtypes';
import { decodeBase64 } from './fhir';

export const NOTE_CONTENT_TYPE = 'text/markdown';

/**
 * Binary id from an attachment URL: either the stored form ("Binary/{id}") or the presigned
 * storage URL Medplum returns on read ("{storageBaseUrl}{id}/{versionId}?...").
 */
export function binaryIdFromUrl(url: string | undefined): string | undefined {
  if (!url) return undefined;
  const ref = /(?:^|\/)Binary\/([A-Za-z0-9\-.]{1,64})(?:\/|\?|$)/.exec(url);
  if (ref) return ref[1];
  const presigned = /\/([0-9a-f-]{36})\/[0-9a-f-]{36}(?:\?|$)/i.exec(url);
  return presigned?.[1];
}

/** Writes note text: creates a Binary, or updates the existing one behind `existing`. */
export async function storeNoteText(
  medplum: MedplumClient,
  markdown: string,
  patient: Reference<Patient>,
  existing?: Attachment
): Promise<Attachment> {
  const id = binaryIdFromUrl(existing?.url);
  if (id) {
    await medplum.put(medplum.fhirUrl('Binary', id), markdown, NOTE_CONTENT_TYPE, {
      headers: { 'X-Security-Context': patient.reference as string },
    });
    return { contentType: NOTE_CONTENT_TYPE, url: `Binary/${id}`, title: existing?.title ?? 'note.md', creation: new Date().toISOString() };
  }
  const attachment = await medplum.createAttachment({ data: markdown, contentType: NOTE_CONTENT_TYPE, filename: 'note.md', securityContext: patient });
  const binaryId = binaryIdFromUrl(attachment.url);
  return { ...attachment, url: binaryId ? `Binary/${binaryId}` : attachment.url, creation: new Date().toISOString() };
}

/** Reads note text from a DocumentReference (Binary-backed, or legacy inline data). */
export async function loadNoteText(medplum: MedplumClient, doc: DocumentReference | undefined): Promise<string> {
  const attachment = doc?.content?.[0]?.attachment;
  if (!attachment) return '';
  if (attachment.data) return decodeBase64(attachment.data); // notes saved before Binary storage
  if (!attachment.url) return '';
  const blob = await medplum.download(attachment.url, { cache: 'no-cache' });
  return blob.text();
}

/** FHIR Attachment.hash: base64 SHA-1 of the content bytes. */
export async function sha1Base64(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  let binary = '';
  new Uint8Array(digest).forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary);
}

/** True when the attachment has a hash and the loaded text no longer matches it. */
export async function isTampered(attachment: Attachment | undefined, text: string): Promise<boolean> {
  return !!attachment?.hash && attachment.hash !== (await sha1Base64(text));
}
