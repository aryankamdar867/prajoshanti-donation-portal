import { beforeEach, describe, expect, it, vi } from 'vitest';

// A fake Supabase client that records the query-builder calls.
const calls = [];
const result = { data: [], error: null, count: 0 };
const builder = new Proxy(
  {},
  {
    get(_, prop) {
      if (prop === 'then') return (resolve) => resolve(result);
      return (...args) => {
        calls.push([prop, ...args]);
        return builder;
      };
    },
  },
);
const storageBucket = {
  createSignedUrl: vi.fn(async () => ({ data: { signedUrl: 'https://x/signed?token=t' }, error: null })),
  upload: vi.fn(async () => ({ data: {}, error: null })),
  remove: vi.fn(async () => ({ data: [], error: null })),
};
const fakeClient = {
  from: (table) => {
    calls.push(['from', table]);
    return builder;
  },
  rpc: vi.fn(async () => ({ data: { id: 'b1', beneficiary_code: 'PRA-2026-00001' }, error: null })),
  storage: { from: vi.fn(() => storageBucket) },
};

vi.mock('../../src/lib/supabase', () => ({ supabase: fakeClient, AADHAAR_BUCKET: 'aadhaar-images' }));
const auditMock = vi.fn();
vi.mock('../../src/services/auditService', () => ({ logAuditEvent: (...args) => auditMock(...args) }));

const service = await import('../../src/services/beneficiaryService');
const { markMasked } = await import('../../src/services/masking/registry');

beforeEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
  result.error = null;
});

describe('listBeneficiaries', () => {
  it('builds search, filters and pagination', async () => {
    await service.listBeneficiaries({
      search: 'Priya, (x)',
      disability: 'yes',
      husbandStatus: 'widowed',
      status: 'active',
      dateFrom: '2026-01-01',
      dateTo: '2026-12-31',
      page: 3,
      pageSize: 20,
    });
    expect(calls).toContainEqual(['from', 'beneficiaries']);
    expect(calls).toContainEqual(['or', 'beneficiary_code.ilike.*Priya x*,full_name.ilike.*Priya x*']);
    expect(calls).toContainEqual(['eq', 'has_disability', true]);
    expect(calls).toContainEqual(['eq', 'husband_status', 'widowed']);
    expect(calls).toContainEqual(['eq', 'registration_status', 'active']);
    expect(calls).toContainEqual(['gte', 'registration_date', '2026-01-01']);
    expect(calls).toContainEqual(['lte', 'registration_date', '2026-12-31']);
    expect(calls).toContainEqual(['range', 40, 59]);
  });

  it('never selects Aadhaar data for the table', async () => {
    await service.listBeneficiaries({});
    const select = calls.find(([name]) => name === 'select');
    expect(select[1]).not.toMatch(/aadhaar/);
    expect(calls.some(([name]) => name === 'or')).toBe(false);
  });
});

describe('registerBeneficiary', () => {
  it('sends normalised values and confirmed consent to the RPC', async () => {
    await service.registerBeneficiary(
      {
        full_name: '  Priya   Sharma ',
        date_of_birth: '1970-05-12',
        gender: 'female',
        address: ' Ward 2 ',
        aadhaar_number: '2345 6789 0124',
        mobile_number: '98765 43210',
        has_disability: 'no',
        disability_details: 'ignored',
        household_members_count: '4',
        husband_status: 'widowed',
        husband_name: '',
        remarks: '',
      },
      { submissionId: 's1', imagePath: 'beneficiaries/2026/s1.jpg', ocrAssisted: true, imageMasking: 'auto' },
    );
    const [fn, args] = fakeClient.rpc.mock.calls[0];
    expect(fn).toBe('register_beneficiary');
    expect(args).toMatchObject({
      p_full_name: 'Priya Sharma',
      p_aadhaar_number: '234567890124',
      p_mobile_number: '9876543210',
      p_has_disability: false,
      p_disability_details: null,
      p_household_members_count: 4,
      p_husband_name: null,
      p_consent_confirmed: true,
      p_ocr_assisted: true,
      p_image_masking: 'auto',
    });
  });

  it('maps the duplicate error to DuplicateBeneficiaryError', async () => {
    fakeClient.rpc.mockResolvedValueOnce({ data: null, error: { code: 'PJ001', message: 'This Aadhaar card is already registered.', details: 'PRA-2026-00004' } });
    const error = await service
      .registerBeneficiary(
        { full_name: 'A B', date_of_birth: '1970-01-01', gender: 'female', address: 'x', aadhaar_number: '1', mobile_number: '9', has_disability: 'no', household_members_count: '1', husband_status: 'married' },
        { submissionId: 's', imagePath: 'p', imageMasking: 'manual' },
      )
      .catch((e) => e);
    expect(error).toBeInstanceOf(service.DuplicateBeneficiaryError);
    expect(error.existingCode).toBe('PRA-2026-00004');
  });
});

describe('Aadhaar documents', () => {
  it('refuses to upload an image that has not been masked', async () => {
    await expect(service.uploadAadhaarImage('abc', new Blob(['unmasked']))).rejects.toThrow(/Upload blocked/);
    expect(storageBucket.upload).not.toHaveBeenCalled();
  });

  it('refuses to register without a masking method', async () => {
    await expect(service.registerBeneficiary({}, { submissionId: 's', imagePath: 'p' })).rejects.toThrow(/masking method/);
    await expect(service.registerBeneficiary({}, { submissionId: 's', imagePath: 'p', imageMasking: 'none' })).rejects.toThrow(/masking method/);
    expect(fakeClient.rpc).not.toHaveBeenCalled();
  });

  it('uploads a masked image to the private bucket at the submission path without public URLs', async () => {
    const path = await service.uploadAadhaarImage('abc', markMasked(new Blob(['x'])));
    expect(path).toMatch(/^beneficiaries\/\d{4}\/abc\.jpg$/);
    expect(fakeClient.storage.from).toHaveBeenCalledWith('aadhaar-images');
    expect(storageBucket.upload).toHaveBeenCalledWith(path, expect.any(Blob), expect.objectContaining({ contentType: 'image/jpeg' }));
  });

  it('uses a 60-second signed URL and audits each view', async () => {
    const { url, expiresAt } = await service.getAadhaarDocumentUrl({ path: 'beneficiaries/2026/a.jpg', beneficiaryId: 'b1', adminId: 'u1' });
    expect(storageBucket.createSignedUrl).toHaveBeenCalledWith('beneficiaries/2026/a.jpg', 60);
    expect(url).toContain('signed');
    expect(expiresAt).toBeGreaterThan(Date.now());
    expect(auditMock).toHaveBeenCalledWith(expect.objectContaining({ action: 'view_aadhaar_document', entityId: 'b1', adminId: 'u1' }));
  });

  it('newSubmissionId returns RFC 4122 v4 ids', () => {
    expect(service.newSubmissionId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
