// Turns raw OCR lines from the FRONT of an Aadhaar card into candidate field
// values. Provider-independent: any OCR engine that returns
// [{ text, confidence (0-100) }] lines can feed it.
//
// Every value is a suggestion. The UI must show it in an editable field and
// the administrator must confirm it.
import { verhoeffValid } from '../../utils/aadhaar';
import { isRealIsoDate, todayIst } from '../../utils/beneficiary';

export const LOW_CONFIDENCE_THRESHOLD = 70;

const NAME_STOP_WORDS =
  /\b(government|govt|india|unique|identification|authority|aadhaar|aadhar|enrolment|enrollment|dob|birth|year|male|female|transgender|father|husband|address|vid|issue|download|date|help|www|uidai|mera|meri|pehchan|gov)\b/i;
const RELATION_PREFIX = /\b[SDWC]\s*\/\s*O\b/i;

function cleanLine(text) {
  return String(text ?? '')
    .replace(/[|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleCase(text) {
  return text.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

function average(values) {
  const valid = values.filter((v) => typeof v === 'number' && !Number.isNaN(v));
  if (!valid.length) return null;
  return Math.round(valid.reduce((sum, v) => sum + v, 0) / valid.length);
}

/**
 * Confidence of the words that make up a value, rather than the whole line:
 * Aadhaar lines mix Devanagari (unreadable to the English model, so low
 * confidence) with the English value we actually use.
 */
function valueConfidence(line, wordTest) {
  const words = (line.words ?? []).filter((word) => wordTest(String(word.text ?? '')));
  if (!words.length) return line.confidence;
  return Math.round(Math.min(...words.map((word) => Number(word.confidence) || 0)));
}

/** Common OCR confusions inside digit groups. */
function fixDigitConfusions(text) {
  return text.replace(/[OoDQ]/g, '0').replace(/[Il|!]/g, '1').replace(/[Ss]/g, '5').replace(/B/g, '8').replace(/Z/g, '2');
}

function findAadhaarNumber(lines) {
  const candidates = [];
  lines.forEach((line, index) => {
    if (/\bVID\b/i.test(line.text)) return; // 16-digit Virtual ID, not the Aadhaar number
    const variants = [line.text];
    const digitCount = (line.text.match(/\d/g) || []).length;
    if (digitCount >= 8) variants.push(fixDigitConfusions(line.text));
    for (const variant of variants) {
      const pattern = /(?<!\d\s?)(\d{4})\s?(\d{4})\s?(\d{4})(?!\s?\d)/g;
      let match;
      while ((match = pattern.exec(variant)) !== null) {
        const digits = match[1] + match[2] + match[3];
        candidates.push({
          digits,
          index,
          confidence: valueConfidence(line, (word) => /\d{3,}/.test(fixDigitConfusions(word))),
          valid: /^[2-9]/.test(digits) && verhoeffValid(digits),
        });
      }
    }
  });
  if (!candidates.length) return null;
  return candidates.find((c) => c.valid) ?? candidates[0];
}

function findDateOfBirth(lines, today) {
  const datePattern = /(\d{2})\s?[/\-.]\s?(\d{2})\s?[/\-.]\s?(\d{4})/;
  const toIso = (m) => `${m[3]}-${m[2]}-${m[1]}`;

  const dateWords = (word) => /\d{2}/.test(word);

  // 1. A line explicitly labelled DOB.
  for (let i = 0; i < lines.length; i += 1) {
    const { text } = lines[i];
    if (/(D\s?[O0]\s?B|date\s+of\s+birth|birth)/i.test(text)) {
      const match = text.match(datePattern);
      if (match) {
        const iso = toIso(match);
        if (isRealIsoDate(iso) && iso <= today) return { value: iso, index: i, confidence: valueConfidence(lines[i], dateWords) };
        return { value: '', index: i, confidence: 0, invalid: true };
      }
    }
  }
  // 2. Older cards print only the year of birth.
  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].text.match(/(year\s+of\s+birth|YOB)\D{0,6}(\d{4})/i);
    if (match) return { value: '', yearOnly: match[2], index: i, confidence: lines[i].confidence };
  }
  // 3. Any unlabelled date not on an issue/download/print line.
  for (let i = 0; i < lines.length; i += 1) {
    const { text } = lines[i];
    if (/(issue|download|print|generat|valid)/i.test(text)) continue;
    const match = text.match(datePattern);
    if (match) {
      const iso = toIso(match);
      if (isRealIsoDate(iso) && iso <= today) {
        return { value: iso, index: i, confidence: Math.min(valueConfidence(lines[i], dateWords), 60), unlabelled: true };
      }
    }
  }
  return null;
}

function findGender(lines) {
  const genderWord = (word) => /(female|male|transgender)/i.test(word);
  for (let i = 0; i < lines.length; i += 1) {
    const { text } = lines[i];
    const confidence = () => valueConfidence(lines[i], genderWord);
    if (/\bfemale\b/i.test(text)) return { value: 'female', index: i, confidence: confidence() };
    if (/\btransgender\b/i.test(text)) return { value: 'other', index: i, confidence: confidence() };
    if (/\bmale\b/i.test(text)) return { value: 'male', index: i, confidence: confidence() };
  }
  return null;
}

function looksLikeName(text) {
  if (!text || NAME_STOP_WORDS.test(text) || RELATION_PREFIX.test(text)) return false;
  const stripped = text.replace(/^[^A-Za-z]+|[^A-Za-z.]+$/g, '');
  if (!/^[A-Za-z][A-Za-z .']+$/.test(stripped)) return false;
  const words = stripped.split(/\s+/).filter((w) => w.replace(/\./g, '').length > 0);
  if (words.length < 1 || words.length > 5) return false;
  const letters = stripped.replace(/[^A-Za-z]/g, '').length;
  return letters >= 3 && words.some((w) => w.length >= 3);
}

function findName(lines, anchorIndex, skip = new Set()) {
  const pick = (line) => {
    const stripped = line.text.replace(/^[^A-Za-z]+|[^A-Za-z.]+$/g, '').replace(/\s+/g, ' ');
    const value = stripped === stripped.toUpperCase() ? titleCase(stripped) : stripped;
    return { value, confidence: line.confidence };
  };
  const candidate = (i) => !skip.has(i) && looksLikeName(lines[i].text);
  // The English name is printed just above the DOB / gender line.
  if (anchorIndex != null) {
    for (let i = anchorIndex - 1; i >= Math.max(0, anchorIndex - 3); i -= 1) {
      if (candidate(i)) return pick(lines[i]);
    }
  }
  // Otherwise the first name-like line after the "Government of India" header.
  const header = lines.findIndex((l) => /government\s+of\s+india/i.test(l.text));
  for (let i = header + 1; i < lines.length; i += 1) {
    if (candidate(i)) return pick(lines[i]);
  }
  return null;
}

function findAddress(lines) {
  const start = lines.findIndex((l) => /\baddress\b/i.test(l.text));
  if (start === -1) return null;
  const parts = [];
  const confidences = [];
  const indexes = new Set([start]);
  const first = lines[start].text.replace(/^.*?\baddress\b\s*[:;.-]?\s*/i, '');
  if (first) {
    parts.push(first);
    confidences.push(lines[start].confidence);
  }
  for (let i = start + 1; i < lines.length && parts.length < 7; i += 1) {
    const { text, confidence } = lines[i];
    if (/(\d{4}\s?\d{4}\s?\d{4})|\bVID\b|uidai|help@|www\./i.test(text)) break;
    parts.push(text);
    confidences.push(confidence);
    indexes.add(i);
    if (/\b\d{6}\b/.test(text)) break; // PIN code ends the address
  }
  const value = parts.join(', ').replace(/,\s*,/g, ',').replace(/,\s*$/, '').trim();
  if (value.length < 5) return null;
  return { value, confidence: average(confidences), indexes };
}

/**
 * @param {{text: string, confidence: number}[]} rawLines
 * @param {{ today?: string, numberMasked?: boolean }} [options]  numberMasked: the
 *   image has already had its first eight digits hidden
 * @returns {{
 *   fields: {full_name: string, date_of_birth: string, gender: string, address: string, aadhaar_number: string},
 *   confidence: Record<string, number|null>,
 *   lowConfidence: string[],
 *   warnings: string[],
 *   foundAny: boolean,
 * }}
 */
export function parseAadhaarText(rawLines, { today = todayIst(), numberMasked = false } = {}) {
  const lines = (rawLines ?? [])
    .map((line) => ({ text: cleanLine(line.text), confidence: Number(line.confidence) || 0, words: line.words }))
    .filter((line) => line.text.length > 0);

  const warnings = [];
  const fields = { full_name: '', date_of_birth: '', gender: '', address: '', aadhaar_number: '' };
  const confidence = { full_name: null, date_of_birth: null, gender: null, address: null, aadhaar_number: null };
  const low = new Set();

  const dob = findDateOfBirth(lines, today);
  if (dob?.value) {
    fields.date_of_birth = dob.value;
    confidence.date_of_birth = dob.confidence;
    if (dob.unlabelled) warnings.push('The date of birth was found without a "DOB" label. Confirm it is not an issue date.');
  } else if (dob?.yearOnly) {
    warnings.push(`Only the year of birth (${dob.yearOnly}) is printed on this card. Enter the full date of birth manually.`);
  } else if (dob?.invalid) {
    warnings.push('The date of birth could not be read reliably. Enter it manually.');
  } else {
    warnings.push('Date of birth was not found. Enter it manually.');
  }

  const gender = findGender(lines);
  if (gender) {
    fields.gender = gender.value;
    confidence.gender = gender.confidence;
  } else {
    warnings.push('Gender was not found. Select it manually.');
  }

  const address = findAddress(lines);
  const anchor = dob?.index ?? gender?.index ?? null;
  const name = findName(lines, anchor, address?.indexes);
  if (name) {
    fields.full_name = name.value;
    confidence.full_name = name.confidence;
  } else {
    warnings.push('The name could not be read. Type it exactly as printed on the card.');
  }

  const number = findAadhaarNumber(lines);
  if (number) {
    fields.aadhaar_number = number.digits.replace(/(\d{4})(?=\d)/g, '$1 ');
    confidence.aadhaar_number = number.valid ? number.confidence : Math.min(number.confidence, 40);
    if (!number.valid) {
      warnings.push('The Aadhaar number read from the card fails the checksum. Check every digit against the card.');
      low.add('aadhaar_number');
    }
  } else {
    warnings.push(
      numberMasked
        ? 'The stored photo is masked, so the Aadhaar number cannot be read from it. Type it from the physical card.'
        : 'The Aadhaar number was not found. Type it from the card.',
    );
  }

  if (address) {
    fields.address = address.value;
    confidence.address = address.confidence;
  } else {
    warnings.push('No address was found. On most Aadhaar cards the address is printed on the back — enter it manually.');
  }

  for (const [key, value] of Object.entries(confidence)) {
    if (value !== null && value < LOW_CONFIDENCE_THRESHOLD) low.add(key);
  }

  return {
    fields,
    confidence,
    lowConfidence: [...low],
    warnings,
    foundAny: Object.values(fields).some(Boolean),
    // Average over the fields actually extracted (0 when nothing was found).
    fieldConfidence: average(Object.values(confidence)) ?? 0,
  };
}
