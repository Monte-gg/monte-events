// Shared strict Email, Kenyan Phone Number, and Strong Password validators

export const DISPOSABLE_EMAIL_DOMAINS = new Set<string>([
  'mailinator.com',
  'tempmail.com',
  'temp-mail.org',
  'guerrillamail.com',
  'guerrillamail.net',
  'guerrillamail.org',
  'yopmail.com',
  'yopmail.fr',
  '10minutemail.com',
  '10minutemail.net',
  'trashmail.com',
  'trashmail.net',
  'sharklasers.com',
  'throwawaymail.com',
  'dispostable.com',
  'maildrop.cc',
  'getnada.com',
  'fakeinbox.com',
  'mintemail.com',
  'mytemp.email',
]);

export const EMAIL_DOMAIN_TYPOS: Record<string, string> = {
  'gmial.com': 'gmail.com',
  'gmal.com': 'gmail.com',
  'gamil.com': 'gmail.com',
  'gnail.com': 'gmail.com',
  'gmaill.com': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.cm': 'gmail.com',
  'gmail.om': 'gmail.com',
  'yaho.com': 'yahoo.com',
  'yahooo.com': 'yahoo.com',
  'yahoo.co': 'yahoo.com',
  'yahoo.con': 'yahoo.com',
  'yhoo.com': 'yahoo.com',
  'outlok.com': 'outlook.com',
  'outllok.com': 'outlook.com',
  'outlook.co': 'outlook.com',
  'hotmal.com': 'hotmail.com',
  'hotmial.com': 'hotmail.com',
  'hotmail.co': 'hotmail.com',
  'iclod.com': 'icloud.com',
  'icoud.com': 'icloud.com',
  'protonmal.com': 'protonmail.com',
};

export interface EmailValidationResult {
  valid: boolean;
  error?: string;
  suggestion?: string;
  normalized: string;
}

const STRICT_EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export function validateEmailStrict(raw: string): EmailValidationResult {
  const trimmed = String(raw || '').trim();
  const normalized = trimmed.toLowerCase();

  if (!trimmed) {
    return { valid: false, error: 'Email address is required.', normalized };
  }
  if (/\s/.test(trimmed)) {
    return { valid: false, error: 'Email address cannot contain spaces.', normalized };
  }
  if (trimmed.includes('..')) {
    return { valid: false, error: 'Email address cannot contain consecutive dots.', normalized };
  }
  if (!STRICT_EMAIL_REGEX.test(trimmed)) {
    return {
      valid: false,
      error: 'Enter a valid email address (e.g. name@gmail.com).',
      normalized,
    };
  }

  const parts = normalized.split('@');
  if (parts.length !== 2) {
    return { valid: false, error: 'Enter a valid email address.', normalized };
  }
  const [localPart, domain] = parts;
  if (!localPart || localPart.startsWith('.') || localPart.endsWith('.')) {
    return { valid: false, error: 'Enter a valid email address.', normalized };
  }
  const tld = domain.split('.').pop() || '';
  if (tld.length < 2 || !/^[a-z]{2,}$/.test(tld)) {
    return { valid: false, error: 'Email domain must end with a valid extension (e.g. .com, .co.ke).', normalized };
  }

  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    return {
      valid: false,
      error: 'Disposable or temporary email addresses are not allowed. Please use a real email.',
      normalized,
    };
  }

  const typoFix = EMAIL_DOMAIN_TYPOS[domain];
  if (typoFix) {
    return {
      valid: false,
      error: `Did you mean ${localPart}@${typoFix}?`,
      suggestion: `${localPart}@${typoFix}`,
      normalized,
    };
  }

  return { valid: true, normalized };
}

export type KenyanNetwork = 'Safaricom' | 'Airtel' | 'Telkom / Equitel';

export interface KenyanPhoneValidationResult {
  valid: boolean;
  error?: string;
  network?: KenyanNetwork;
  local?: string;    // 07XXXXXXXX or 01XXXXXXXX
  mpesa254?: string; // 2547XXXXXXXX or 2541XXXXXXXX
  e164?: string;     // +2547XXXXXXXX or +2541XXXXXXXX
}

const OBVIOUS_DUMMY_NUMBERS = new Set<string>([
  '0700000000',
  '0711111111',
  '0712345678',
  '0722222222',
  '0723456789',
  '0798765432',
  '0787654321',
  '0111111111',
  '0112345678',
]);

function detectKenyanNetwork(local10: string): KenyanNetwork | null {
  const p3 = local10.slice(0, 3);
  const p4 = local10.slice(0, 4);

  // Safaricom (M-PESA): 070, 071, 072, 0740-0743, 0745-0746, 0748, 0757-0759, 0768-0769, 079, 0110-0115
  if (p3 === '070' || p3 === '071' || p3 === '072' || p3 === '079') {
    return 'Safaricom';
  }
  if (
    (p4 >= '0740' && p4 <= '0743') ||
    p4 === '0745' ||
    p4 === '0746' ||
    p4 === '0748' ||
    (p4 >= '0757' && p4 <= '0759') ||
    p4 === '0768' ||
    p4 === '0769' ||
    (p4 >= '0110' && p4 <= '0115')
  ) {
    return 'Safaricom';
  }

  // Airtel: 073, 0750-0756, 078, 0100-0108
  if (
    p3 === '073' ||
    p3 === '078' ||
    (p4 >= '0750' && p4 <= '0756') ||
    (p4 >= '0100' && p4 <= '0108')
  ) {
    return 'Airtel';
  }

  // Telkom / Equitel: 077, 0763-0766
  if (p3 === '077' || (p4 >= '0763' && p4 <= '0766')) {
    return 'Telkom / Equitel';
  }

  return null;
}

function isDummyOrSequentialPhone(local10: string): boolean {
  if (OBVIOUS_DUMMY_NUMBERS.has(local10)) return true;

  // Reject if 7 or more digits in the 10-digit number are identical
  const counts: Record<string, number> = {};
  for (const ch of local10) {
    counts[ch] = (counts[ch] || 0) + 1;
    if (counts[ch] >= 7) return true;
  }

  // Reject if 7+ consecutive digits are strictly sequential (ascending or descending)
  let ascRun = 1;
  let descRun = 1;
  for (let i = 1; i < local10.length; i++) {
    const prev = local10.charCodeAt(i - 1);
    const curr = local10.charCodeAt(i);
    if (curr === prev + 1) {
      ascRun += 1;
      descRun = 1;
    } else if (curr === prev - 1) {
      descRun += 1;
      ascRun = 1;
    } else {
      ascRun = 1;
      descRun = 1;
    }
    if (ascRun >= 7 || descRun >= 7) return true;
  }

  return false;
}

export function validateKenyanPhone(
  raw: string,
  options?: { requireSafaricom?: boolean; allowEmpty?: boolean }
): KenyanPhoneValidationResult {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    if (options?.allowEmpty) return { valid: true };
    return {
      valid: false,
      error: options?.requireSafaricom
        ? 'Please enter a valid Safaricom M-PESA number (e.g. 0712 345 678).'
        : 'Please enter a valid Kenyan phone number (e.g. 0712 345 678).',
    };
  }

  // Strip spaces, hyphens, parentheses
  const stripped = trimmed.replace(/[\s\-()]/g, '');

  // Only optional leading + followed by digits allowed
  if (!/^\+?\d+$/.test(stripped)) {
    return {
      valid: false,
      error: 'Phone number must contain digits only (e.g. 0712345678 or +254712345678).',
    };
  }

  const digits = stripped.startsWith('+') ? stripped.slice(1) : stripped;

  let local10 = '';
  if (digits.length === 10 && (digits.startsWith('07') || digits.startsWith('01'))) {
    local10 = digits;
  } else if (
    digits.length === 12 &&
    (digits.startsWith('2547') || digits.startsWith('2541'))
  ) {
    local10 = `0${digits.slice(3)}`;
  } else {
    return {
      valid: false,
      error:
        'Enter a valid 10-digit Kenyan number (07XX / 01XX) or 12-digit +2547XX / +2541XX.',
    };
  }

  const network = detectKenyanNetwork(local10);
  if (!network) {
    return {
      valid: false,
      error: 'Unrecognized Kenyan mobile prefix. Use a valid Safaricom, Airtel, or Telkom number.',
    };
  }

  if (isDummyOrSequentialPhone(local10)) {
    return {
      valid: false,
      error: 'Please enter a real Kenyan phone number (dummy/sequential numbers are not allowed).',
    };
  }

  if (options?.requireSafaricom && network !== 'Safaricom') {
    return {
      valid: false,
      network,
      error: `Please enter a valid Safaricom M-PESA number (${network} numbers are not supported for M-PESA).`,
    };
  }

  const mpesa254 = `254${local10.slice(1)}`;
  return {
    valid: true,
    network,
    local: local10,
    mpesa254,
    e164: `+${mpesa254}`,
  };
}

export const COMMON_WEAK_PASSWORDS = new Set<string>([
  'password1!',
  'qwerty123!',
  'admin123!',
  'monte123!',
  'welcome1!',
  'passw0rd!',
  'abcdef1!',
  'letmein1!',
  'changeme1!',
  'kenya123!',
  'nairobi1!',
]);

export interface PasswordValidationResult {
  valid: boolean;
  strength: 'weak' | 'fair' | 'strong';
  score: number; // 0-5
  isCommonWeak: boolean;
  rules: {
    minLength: boolean;
    hasUpper: boolean;
    hasLower: boolean;
    hasNumber: boolean;
    hasSpecial: boolean;
  };
  error?: string;
}

const SPECIAL_CHAR_REGEX = /[!@#$%^&*()_+\-=[\]{}|;:'",.<>?/]/;

export function validateStrongPassword(password: string): PasswordValidationResult {
  const pw = String(password || '');
  const rules = {
    minLength: pw.length >= 8,
    hasUpper: /[A-Z]/.test(pw),
    hasLower: /[a-z]/.test(pw),
    hasNumber: /[0-9]/.test(pw),
    hasSpecial: SPECIAL_CHAR_REGEX.test(pw),
  };

  const isCommonWeak = COMMON_WEAK_PASSWORDS.has(pw.trim().toLowerCase());
  const passedCount = Object.values(rules).filter(Boolean).length;
  const valid = passedCount === 5 && !isCommonWeak;

  let strength: 'weak' | 'fair' | 'strong' = 'weak';
  if (valid && pw.length >= 10) {
    strength = 'strong';
  } else if (valid) {
    strength = 'strong';
  } else if (passedCount >= 3 && !isCommonWeak) {
    strength = 'fair';
  }

  let error: string | undefined;
  if (!pw) {
    error = 'Password is required.';
  } else if (isCommonWeak) {
    error = 'This password is too common. Please choose a more unique password.';
  } else if (!rules.minLength) {
    error = 'Password must be at least 8 characters long.';
  } else if (!rules.hasUpper) {
    error = 'Password must include at least 1 uppercase letter (A–Z).';
  } else if (!rules.hasLower) {
    error = 'Password must include at least 1 lowercase letter (a–z).';
  } else if (!rules.hasNumber) {
    error = 'Password must include at least 1 number (0–9).';
  } else if (!rules.hasSpecial) {
    error = 'Password must include at least 1 special character (!@#$%^&*…).';
  }

  return {
    valid,
    strength,
    score: isCommonWeak ? 1 : passedCount,
    isCommonWeak,
    rules,
    error,
  };
}
