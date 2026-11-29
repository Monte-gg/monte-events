import dns from 'dns';

export const DISPOSABLE_EMAIL_DOMAINS = new Set([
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

export const EMAIL_DOMAIN_TYPOS = {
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

const STRICT_EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export function validateEmailSyntax(raw) {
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
    return { valid: false, error: 'Enter a valid email address.', normalized };
  }

  const [localPart, domain] = normalized.split('@');
  if (!localPart || !domain || localPart.startsWith('.') || localPart.endsWith('.')) {
    return { valid: false, error: 'Enter a valid email address.', normalized };
  }
  const tld = domain.split('.').pop() || '';
  if (tld.length < 2 || !/^[a-z]{2,}$/.test(tld)) {
    return {
      valid: false,
      error: 'Email domain must end with a valid extension (e.g. .com, .co.ke).',
      normalized,
    };
  }
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    return {
      valid: false,
      error: 'Disposable or temporary email addresses are not allowed. Please use a real email.',
      normalized,
    };
  }
  if (EMAIL_DOMAIN_TYPOS[domain]) {
    const suggestion = `${localPart}@${EMAIL_DOMAIN_TYPOS[domain]}`;
    return {
      valid: false,
      error: `Did you mean ${suggestion}?`,
      suggestion,
      normalized,
    };
  }
  return { valid: true, normalized, domain };
}

export async function validateEmailWithMx(raw) {
  const syntax = validateEmailSyntax(raw);
  if (!syntax.valid) return syntax;

  try {
    const mxRecords = await Promise.race([
      dns.promises.resolveMx(syntax.domain),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('MX_TIMEOUT')), 4000)
      ),
    ]);
    if (!Array.isArray(mxRecords) || mxRecords.length === 0) {
      return {
        valid: false,
        error: 'This email domain cannot receive emails. Please use a valid email address.',
        normalized: syntax.normalized,
      };
    }
    return { valid: true, normalized: syntax.normalized, domain: syntax.domain };
  } catch (err) {
    const code = err && err.code;
    if (err && err.message === 'MX_TIMEOUT') {
      // Avoid false rejections on transient DNS timeouts
      return { valid: true, normalized: syntax.normalized, domain: syntax.domain };
    }
    if (
      code === 'ENOTFOUND' ||
      code === 'ENODATA' ||
      code === 'ESERVFAIL' ||
      code === 'EREFUSED' ||
      code === 'EBADNAME'
    ) {
      return {
        valid: false,
        error: 'This email domain cannot receive emails. Please use a valid email address.',
        normalized: syntax.normalized,
      };
    }
    return {
      valid: false,
      error: 'This email domain cannot receive emails. Please use a valid email address.',
      normalized: syntax.normalized,
    };
  }
}

const OBVIOUS_DUMMY_NUMBERS = new Set([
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

function detectKenyanNetwork(local10) {
  const p3 = local10.slice(0, 3);
  const p4 = local10.slice(0, 4);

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
  if (
    p3 === '073' ||
    p3 === '078' ||
    (p4 >= '0750' && p4 <= '0756') ||
    (p4 >= '0100' && p4 <= '0108')
  ) {
    return 'Airtel';
  }
  if (p3 === '077' || (p4 >= '0763' && p4 <= '0766')) {
    return 'Telkom / Equitel';
  }
  return null;
}

function isDummyOrSequentialPhone(local10) {
  if (OBVIOUS_DUMMY_NUMBERS.has(local10)) return true;
  const counts = {};
  for (const ch of local10) {
    counts[ch] = (counts[ch] || 0) + 1;
    if (counts[ch] >= 7) return true;
  }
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

export function validateKenyanPhone(raw, options = {}) {
  const { requireSafaricom = false, allowEmpty = false } = options;
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    if (allowEmpty) return { valid: true };
    return {
      valid: false,
      error: requireSafaricom
        ? 'Please enter a valid Safaricom M-PESA number.'
        : 'Please enter a valid Kenyan phone number (07XX or 01XX).',
    };
  }
  const stripped = trimmed.replace(/[\s\-()]/g, '');
  if (!/^\+?\d+$/.test(stripped)) {
    return { valid: false, error: 'Phone number must contain digits only.' };
  }
  const digits = stripped.startsWith('+') ? stripped.slice(1) : stripped;

  let local10 = '';
  if (digits.length === 10 && (digits.startsWith('07') || digits.startsWith('01'))) {
    local10 = digits;
  } else if (digits.length === 12 && (digits.startsWith('2547') || digits.startsWith('2541'))) {
    local10 = `0${digits.slice(3)}`;
  } else {
    return {
      valid: false,
      error: 'Enter a valid 10-digit Kenyan number (07XX / 01XX) or 12-digit +2547XX / +2541XX.',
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
  if (requireSafaricom && network !== 'Safaricom') {
    return {
      valid: false,
      network,
      error: 'Please enter a valid Safaricom M-PESA number.',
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

export const COMMON_WEAK_PASSWORDS = new Set([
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

const SPECIAL_CHAR_REGEX = /[!@#$%^&*()_+\-=[\]{}|;:'",.<>?/]/;

export function validateStrongPassword(password) {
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

  let error;
  if (!pw) error = 'Password is required.';
  else if (isCommonWeak) error = 'This password is too common. Please choose a more unique password.';
  else if (!rules.minLength) error = 'Password must be at least 8 characters long.';
  else if (!rules.hasUpper) error = 'Password must include at least 1 uppercase letter (A–Z).';
  else if (!rules.hasLower) error = 'Password must include at least 1 lowercase letter (a–z).';
  else if (!rules.hasNumber) error = 'Password must include at least 1 number (0–9).';
  else if (!rules.hasSpecial) error = 'Password must include at least 1 special character (!@#$%^&*…).';

  return { valid, isCommonWeak, rules, error };
}
