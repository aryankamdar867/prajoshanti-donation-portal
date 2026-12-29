import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAadhaar, breakChecksum } from '../helpers/aadhaar';

const NUMBER = makeAadhaar('45678901234');
const SPACED = NUMBER.replace(/(\d{4})(?=\d)/g, '$1 ');

vi.mock('../../src/utils/image', () => ({
  prepareDocumentImage: vi.fn(async (file) => new Blob([file], { type: 'image/jpeg' })),
  prepareImageForOcr: vi.fn(),
}));

vi.mock('../../src/services/masking', () => ({
  secureAadhaarImage: vi.fn(),
  applyManualMask: vi.fn(),
  isMaskedImage: vi.fn(() => true),
  REASON_MESSAGES: {},
}));

// The real editor needs <canvas>; jsdom has none. The stub "draws" one box.
vi.mock('../../src/components/beneficiaries/ManualMaskEditor', () => ({
  default: ({ title, children, problems = [], onApply, onCancel }) => (
    <div data-testid="mask-editor">
      <p>{title}</p>
      {children}
      {problems.map((p) => (
        <p key={p}>{p}</p>
      ))}
      <button type="button" onClick={() => onApply({ rects: [{ x0: 1, y0: 1, x1: 50, y1: 20 }], rotation: 0 })}>
        Apply mask and check
      </button>
      <button type="button" onClick={onCancel}>
        Cancel
      </button>
    </div>
  ),
}));

vi.mock('../../src/services/ocr', () => ({
  extractAadhaarDetails: vi.fn(),
  OCR_PROVIDER: 'mock',
}));

vi.mock('../../src/services/beneficiaryService', () => {
  class DuplicateBeneficiaryError extends Error {
    constructor(message, existingCode) {
      super(message);
      this.existingCode = existingCode;
    }
  }
  return {
    DuplicateBeneficiaryError,
    newSubmissionId: vi.fn(() => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
    uploadAadhaarImage: vi.fn(async (id) => `beneficiaries/2026/${id}.jpg`),
    registerBeneficiary: vi.fn(),
    removeUnreferencedImage: vi.fn(),
    checkAadhaarDuplicate: vi.fn(async () => ({ enabled: true, duplicate: false })),
    findPossibleDuplicates: vi.fn(async () => []),
  };
});

const { extractAadhaarDetails } = await import('../../src/services/ocr');
const masking = await import('../../src/services/masking');
const MASKED = new Blob(['masked-jpeg'], { type: 'image/jpeg' });
const maskedResult = (ocr = null) => ({ status: 'masked', method: 'auto', blob: MASKED, rotation: 0, qrCodesMasked: 0, lastFourVisible: true, ocr });
const service = await import('../../src/services/beneficiaryService');
const { default: RegisterBeneficiaryPage } = await import('../../src/pages/beneficiaries/RegisterBeneficiaryPage');

function renderPage() {
  return render(
    <MemoryRouter>
      <RegisterBeneficiaryPage />
    </MemoryRouter>,
  );
}

async function uploadPhoto(user) {
  const file = new File(['fake-jpeg'], 'card.jpg', { type: 'image/jpeg' });
  await user.upload(screen.getByTestId('aadhaar-upload'), file);
  await screen.findByAltText('Masked Aadhaar card');
}

async function fillHousehold(user) {
  await user.type(screen.getByLabelText(/Mobile number/), '9876543210');
  await user.type(screen.getByLabelText(/Number of people in the household/), '4');
  await user.click(screen.getByRole('radio', { name: 'No' }));
  await user.selectOptions(screen.getByLabelText(/Husband status/), 'widowed');
  await user.type(screen.getByLabelText(/Husband's name/), 'Ramesh Kumar');
}

async function acceptConsent(user) {
  for (const box of screen.getAllByRole('checkbox')) await user.click(box);
}

beforeEach(() => {
  vi.clearAllMocks();
  masking.secureAadhaarImage.mockResolvedValue(maskedResult());
  service.checkAadhaarDuplicate.mockResolvedValue({ enabled: true, duplicate: false });
  service.findPossibleDuplicates.mockResolvedValue([]);
  service.registerBeneficiary.mockImplementation(
    () => new Promise((resolve) => setTimeout(() => resolve({ id: 'b1', beneficiary_code: 'PRA-2026-00001', replayed: false, duplicate_check: 'hmac' }), 50)),
  );
});

describe('Beneficiary registration flow', () => {
  it('requires a document before continuing', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: /Enter details manually/ }));
    expect(await screen.findByText(/Capture or upload a photo/)).toBeInTheDocument();
    expect(screen.getByText('A. Aadhaar document')).toBeInTheDocument();
  });

  it('runs OCR, flags low confidence, allows correction, validates and registers exactly once', async () => {
    masking.secureAadhaarImage.mockResolvedValue(maskedResult({
      fields: { full_name: 'Priya Sharrna', date_of_birth: '1970-05-12', gender: 'female', address: '', aadhaar_number: SPACED },
      confidence: { full_name: 48 },
      lowConfidence: ['full_name'],
      warnings: ['No address was found. On most Aadhaar cards the address is printed on the back — enter it manually.'],
      overallConfidence: 62,
      foundAny: true,
    }));
    const user = userEvent.setup();
    renderPage();

    // A. capture → masked automatically before anything else
    await uploadPhoto(user);
    expect(screen.getByTestId('masking-status')).toHaveTextContent(/masked automatically/);
    await user.click(screen.getByRole('button', { name: /Read details from card/ }));

    // B. OCR results are editable and flagged
    expect(await screen.findByText(/Low OCR confidence \(62%\)/)).toBeInTheDocument();
    // The OCR read during masking (from the unmasked photo) is reused; no second OCR.
    expect(extractAadhaarDetails).not.toHaveBeenCalled();
    const name = screen.getByLabelText(/Full name/);
    expect(name).toHaveValue('Priya Sharrna');
    expect(screen.getByText(/Low OCR confidence — check this against the card/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Aadhaar number/)).toHaveValue(SPACED);

    await user.clear(name);
    await user.type(name, 'Priya Sharma');
    await user.click(screen.getByRole('button', { name: /Continue/ }));
    expect(await screen.findByText('Address is required')).toBeInTheDocument(); // OCR found no address
    await user.type(screen.getByLabelText(/^Address/), 'House 4, Ward 2, Rampur 800001');
    await user.click(screen.getByRole('button', { name: /Continue/ }));

    // C. household — validation then entry
    await user.click(await screen.findByRole('button', { name: /^Review$/ }));
    expect(await screen.findByText('Mobile number is required')).toBeInTheDocument();
    expect(screen.getByText('Select Yes or No')).toBeInTheDocument();
    await fillHousehold(user);
    await user.click(screen.getByRole('button', { name: /^Review$/ }));

    // D. review
    expect(await screen.findByText('No existing registration with this Aadhaar number.')).toBeInTheDocument();
    expect(screen.getByText(`XXXX XXXX ${NUMBER.slice(-4)}`)).toBeInTheDocument();
    expect(screen.queryByText(SPACED)).not.toBeInTheDocument();
    const registerButton = screen.getByRole('button', { name: /Register beneficiary/ });
    expect(registerButton).toBeDisabled(); // consent not given yet
    await acceptConsent(user);
    expect(registerButton).toBeEnabled();
    await user.click(registerButton);

    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: /Yes, register/ });
    fireEvent.click(confirm);
    fireEvent.click(confirm); // rapid double click
    fireEvent.click(confirm);

    expect(await screen.findByTestId('beneficiary-code')).toHaveTextContent('PRA-2026-00001');
    expect(service.uploadAadhaarImage).toHaveBeenCalledTimes(1);
    expect(service.registerBeneficiary).toHaveBeenCalledTimes(1);
    const [values, options] = service.registerBeneficiary.mock.calls[0];
    expect(values).toMatchObject({ full_name: 'Priya Sharma', date_of_birth: '1970-05-12', husband_status: 'widowed', mobile_number: '9876543210' });
    expect(options).toEqual({
      submissionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      imagePath: 'beneficiaries/2026/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg',
      ocrAssisted: true,
      imageMasking: 'auto',
    });
    // Only the masked image is ever uploaded.
    expect(service.uploadAadhaarImage.mock.calls[0][1]).toBe(MASKED);

    // Success screen offers both follow-up actions and no longer holds the number.
    expect(screen.getByRole('link', { name: /View profile/ })).toHaveAttribute('href', '/beneficiaries/b1');
    expect(screen.queryByDisplayValue(SPACED)).not.toBeInTheDocument();

    // Register another → fresh form with a new submission id.
    service.newSubmissionId.mockReturnValueOnce('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
    await user.click(screen.getByRole('button', { name: /Register another woman/ }));
    expect(screen.getByText('A. Aadhaar document')).toBeInTheDocument();
    expect(screen.queryByAltText('Captured Aadhaar card')).not.toBeInTheDocument();
  });

  it('falls back to manual entry when OCR fails, and validates the Aadhaar checksum', async () => {
    extractAadhaarDetails.mockRejectedValue(new Error('wasm failed'));
    const user = userEvent.setup();
    renderPage();
    await uploadPhoto(user);
    await user.click(screen.getByRole('button', { name: /Read details from card/ }));

    expect(await screen.findByText(/Text could not be read from the photo/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Full name/), 'Kamla Devi');
    fireEvent.change(screen.getByLabelText(/Date of birth/), { target: { value: '1955-01-01' } });
    await user.type(screen.getByLabelText(/^Address/), 'Village Road, Sitapur 261001');
    await user.type(screen.getByLabelText(/^Aadhaar number/), breakChecksum(NUMBER));
    await user.click(screen.getByRole('button', { name: /Continue/ }));
    expect(await screen.findByText(/fails the Aadhaar checksum/)).toBeInTheDocument();

    await user.clear(screen.getByLabelText(/^Aadhaar number/));
    await user.type(screen.getByLabelText(/^Aadhaar number/), NUMBER);
    await user.click(screen.getByRole('button', { name: /Continue/ }));
    expect(await screen.findByText('C. Household & other details')).toBeInTheDocument();
  });

  it('blocks registration when the server reports the Aadhaar number is already registered', async () => {
    service.checkAadhaarDuplicate.mockResolvedValue({ enabled: true, duplicate: true, beneficiary_id: 'x1', beneficiary_code: 'PRA-2026-00007' });
    const user = userEvent.setup();
    renderPage();
    await uploadPhoto(user);
    await user.click(screen.getByRole('button', { name: /Enter details manually/ }));
    await user.type(screen.getByLabelText(/Full name/), 'Kamla Devi');
    fireEvent.change(screen.getByLabelText(/Date of birth/), { target: { value: '1955-01-01' } });
    await user.type(screen.getByLabelText(/^Address/), 'Village Road, Sitapur 261001');
    await user.type(screen.getByLabelText(/^Aadhaar number/), NUMBER);
    await user.click(screen.getByRole('button', { name: /Continue/ }));
    await fillHousehold(user);
    await user.click(screen.getByRole('button', { name: /^Review$/ }));

    expect(await screen.findByText(/already registered as/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'PRA-2026-00007' })).toHaveAttribute('href', '/beneficiaries/x1');
    await acceptConsent(user);
    expect(screen.getByRole('button', { name: /Register beneficiary/ })).toBeDisabled();
    expect(service.registerBeneficiary).not.toHaveBeenCalled();
  });

  it('requires acknowledgement of a possible name + DOB duplicate', async () => {
    service.checkAadhaarDuplicate.mockResolvedValue({ enabled: false, duplicate: false });
    service.findPossibleDuplicates.mockResolvedValue([{ id: 'p1', beneficiary_code: 'PRA-2026-00003', full_name: 'Kamla Devi' }]);
    const user = userEvent.setup();
    renderPage();
    await uploadPhoto(user);
    await user.click(screen.getByRole('button', { name: /Enter details manually/ }));
    await user.type(screen.getByLabelText(/Full name/), 'Kamla Devi');
    fireEvent.change(screen.getByLabelText(/Date of birth/), { target: { value: '1955-01-01' } });
    await user.type(screen.getByLabelText(/^Address/), 'Village Road, Sitapur 261001');
    await user.type(screen.getByLabelText(/^Aadhaar number/), NUMBER);
    await user.click(screen.getByRole('button', { name: /Continue/ }));
    await fillHousehold(user);
    await user.click(screen.getByRole('button', { name: /^Review$/ }));

    expect(await screen.findByText(/same name and date of birth/)).toBeInTheDocument();
    expect(screen.getByText(/duplicate check is not enabled on the server/)).toBeInTheDocument();
    const consentBoxes = screen.getAllByRole('checkbox').filter((b) => !/different woman/.test(b.parentElement.textContent));
    for (const box of consentBoxes) await user.click(box);
    const registerButton = screen.getByRole('button', { name: /Register beneficiary/ });
    expect(registerButton).toBeDisabled();
    await user.click(screen.getByLabelText(/this is a different woman/));
    expect(registerButton).toBeEnabled();
  });

  it('removes the uploaded image and keeps the form when registration fails', async () => {
    service.registerBeneficiary.mockRejectedValue(new Error('Network down'));
    const user = userEvent.setup();
    renderPage();
    await uploadPhoto(user);
    await user.click(screen.getByRole('button', { name: /Enter details manually/ }));
    await user.type(screen.getByLabelText(/Full name/), 'Kamla Devi');
    fireEvent.change(screen.getByLabelText(/Date of birth/), { target: { value: '1955-01-01' } });
    await user.type(screen.getByLabelText(/^Address/), 'Village Road, Sitapur 261001');
    await user.type(screen.getByLabelText(/^Aadhaar number/), NUMBER);
    await user.click(screen.getByRole('button', { name: /Continue/ }));
    await fillHousehold(user);
    await user.click(screen.getByRole('button', { name: /^Review$/ }));
    await screen.findByText('No existing registration with this Aadhaar number.');
    await acceptConsent(user);
    await user.click(screen.getByRole('button', { name: /Register beneficiary/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Yes, register/ }));

    await waitFor(() => expect(service.removeUnreferencedImage).toHaveBeenCalledWith('beneficiaries/2026/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg'));
    expect(screen.getByText('D. Review & confirm')).toBeInTheDocument();
    // A retry reuses the same submission id, so the server can de-duplicate it.
    service.registerBeneficiary.mockResolvedValue({ id: 'b9', beneficiary_code: 'PRA-2026-00009', replayed: true });
    await user.click(screen.getByRole('button', { name: /Register beneficiary/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Yes, register/ }));
    expect(await screen.findByTestId('beneficiary-code')).toHaveTextContent('PRA-2026-00009');
    expect(service.registerBeneficiary.mock.calls.map((call) => call[1].submissionId)).toEqual([
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    ]);
  });
});

describe('Aadhaar image masking in the registration flow', () => {
  it('blocks the photo for manual masking, then registers with the manually masked image', async () => {
    const original = new Blob(['UNMASKED'], { type: 'image/jpeg' });
    const manualBlob = new Blob(['manually-masked'], { type: 'image/jpeg' });
    masking.secureAadhaarImage.mockResolvedValue({
      status: 'needs_manual', reason: 'not_found', message: 'The Aadhaar number could not be found on the photo.',
      rotation: 0, image: original, suggestions: [], digits: null, ocr: null,
    });
    masking.applyManualMask
      .mockResolvedValueOnce({ ok: false, problems: ['Some of the first eight digits are still readable.'] })
      .mockResolvedValueOnce({ ok: true, blob: manualBlob, lastFourVisible: true });
    const user = userEvent.setup();
    renderPage();

    await user.upload(screen.getByTestId('aadhaar-upload'), new File(['x'], 'card.jpg', { type: 'image/jpeg' }));
    expect(await screen.findByText('Manual masking required — upload blocked')).toBeInTheDocument();
    expect(screen.getByText(/could not be found on the photo/)).toBeInTheDocument();
    // Cannot move on while masking is pending.
    expect(screen.queryByRole('button', { name: /Read details from card/ })).not.toBeInTheDocument();

    // First attempt fails verification and stays in the editor.
    await user.click(screen.getByRole('button', { name: 'Apply mask and check' }));
    expect(await screen.findByText('Some of the first eight digits are still readable.')).toBeInTheDocument();

    // Second attempt passes; the admin must confirm before it is used.
    await user.click(screen.getByRole('button', { name: 'Apply mask and check' }));
    const useButton = await screen.findByRole('button', { name: 'Use this masked photo' });
    expect(useButton).toBeDisabled();
    await user.click(screen.getByLabelText(/first 8 digits of the Aadhaar number are completely hidden/));
    await user.click(useButton);
    expect(await screen.findByTestId('masking-status')).toHaveTextContent(/masked manually/);

    // Continue manually to registration.
    await user.click(screen.getByRole('button', { name: /Enter details manually/ }));
    await user.type(screen.getByLabelText(/Full name/), 'Kamla Devi');
    fireEvent.change(screen.getByLabelText(/Date of birth/), { target: { value: '1955-01-01' } });
    await user.type(screen.getByLabelText(/^Address/), 'Village Road, Sitapur 261001');
    await user.type(screen.getByLabelText(/^Aadhaar number/), NUMBER);
    await user.click(screen.getByRole('button', { name: /Continue/ }));
    await fillHousehold(user);
    await user.click(screen.getByRole('button', { name: /^Review$/ }));
    await screen.findByText('No existing registration with this Aadhaar number.');
    await acceptConsent(user);
    await user.click(screen.getByRole('button', { name: /Register beneficiary/ }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Yes, register/ }));
    await screen.findByTestId('beneficiary-code');

    const uploaded = service.uploadAadhaarImage.mock.calls.map((call) => call[1]);
    expect(uploaded).toEqual([manualBlob]);
    expect(uploaded).not.toContain(original);
    expect(service.registerBeneficiary.mock.calls[0][1].imageMasking).toBe('manual');
  });

  it('cancelling manual masking discards the photo', async () => {
    masking.secureAadhaarImage.mockResolvedValue({
      status: 'needs_manual', reason: 'low_confidence', message: 'Low confidence.', rotation: 0,
      image: new Blob(['UNMASKED']), suggestions: [{ x0: 1, y0: 1, x1: 2, y1: 2 }], digits: null, ocr: null,
    });
    const user = userEvent.setup();
    renderPage();
    await user.upload(screen.getByTestId('aadhaar-upload'), new File(['x'], 'card.jpg', { type: 'image/jpeg' }));
    await screen.findByTestId('mask-editor');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('mask-editor')).not.toBeInTheDocument();
    expect(screen.queryByAltText('Masked Aadhaar card')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Enter details manually/ }));
    expect(await screen.findByText(/Capture or upload a photo/)).toBeInTheDocument();
  });

  it('re-running OCR later reads the masked photo and does not expect the number', async () => {
    extractAadhaarDetails.mockResolvedValue({
      fields: { full_name: 'Meena Kumari', date_of_birth: '', gender: 'female', address: '', aadhaar_number: '' },
      confidence: {}, lowConfidence: [], warnings: [], overallConfidence: 90, foundAny: true,
    });
    const user = userEvent.setup();
    renderPage();
    await uploadPhoto(user); // masking returned no OCR data
    await user.click(screen.getByRole('button', { name: /Read details from card/ }));
    await screen.findByText('B. Personal details');
    expect(extractAadhaarDetails).toHaveBeenCalledWith(MASKED, expect.objectContaining({ numberMasked: true }));
  });
});
