import type { DocumentReference } from '@medplum/fhirtypes';
import { encodeBase64 } from './fhir';
import { binaryIdFromUrl, isTampered, loadNoteText, sha1Base64, storeNoteText } from './noteStorage';

describe('note storage', () => {
  const id = '0c0cbf69-c3b3-4038-ad21-9bd81615ad73';
  test('Binary id from stored and presigned URLs', () => {
    expect(binaryIdFromUrl(`Binary/${id}`)).toBe(id);
    expect(binaryIdFromUrl(`http://localhost:8103/fhir/R4/Binary/${id}`)).toBe(id);
    expect(binaryIdFromUrl(`http://localhost:8103/storage/${id}/b738f874-570a-4a33-ab60-44d5aaaa1f45?Expires=1&Signature=x`)).toBe(id);
    expect(binaryIdFromUrl('https://example.com/file.pdf')).toBeUndefined();
    expect(binaryIdFromUrl(undefined)).toBeUndefined();
  });

  test('SHA-1 hash in FHIR Attachment.hash format', async () => {
    // FIPS 180 test vector: SHA-1("abc") = a9993e364706816aba3e25717850c26c9cd0d89d
    expect(await sha1Base64('abc')).toBe('qZk+NkcGgWq6PiVxeFDCbJzQ2J0=');
    expect(await isTampered({ hash: await sha1Base64('signed text') }, 'signed text')).toBe(false);
    expect(await isTampered({ hash: await sha1Base64('signed text') }, 'edited text')).toBe(true);
    expect(await isTampered({}, 'draft')).toBe(false);
  });

  test('reads legacy inline notes and Binary-backed notes', async () => {
    const legacy = { resourceType: 'DocumentReference', status: 'current', content: [{ attachment: { data: encodeBase64('old ✓') } }] } as DocumentReference;
    const fake = { download: async () => new Blob(['from binary']) };
    expect(await loadNoteText(fake as never, legacy)).toBe('old ✓');
    const stored = { ...legacy, content: [{ attachment: { url: `Binary/${id}` } }] } as DocumentReference;
    expect(await loadNoteText(fake as never, stored)).toBe('from binary');
    expect(await loadNoteText(fake as never, undefined)).toBe('');
  });

  test('updates the existing Binary in place, otherwise creates one', async () => {
    const calls: string[] = [];
    const fake = {
      fhirUrl: (...p: string[]) => p.join('/'),
      put: async (url: string, body: string, type: string) => void calls.push(`put ${url} ${type} ${body}`),
      createAttachment: async () => (calls.push('create'), { url: `http://h/storage/${id}/${id}?sig`, contentType: 'text/markdown' }),
    };
    const created = await storeNoteText(fake as never, 'v1', { reference: 'Patient/p' });
    expect(created.url).toBe(`Binary/${id}`);
    await storeNoteText(fake as never, 'v2', { reference: 'Patient/p' }, created);
    expect(calls).toEqual(['create', `put Binary/${id} text/markdown v2`]);
  });
});
