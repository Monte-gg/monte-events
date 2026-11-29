const PROWLPAY_TRANSFERS_URL = 'https://api.prowlpay.co.ke/v1/transfers';
const PROWLPAY_B2C_TOPUP_URL = 'https://api.prowlpay.co.ke/v1/wallet/b2c/topup';
const PROWLPAY_CHANNELS_URL = 'https://api.prowlpay.co.ke/v1/payment-channels';
const PROWLPAY_STK_PUSH_URL = 'https://api.prowlpay.co.ke/v1/stk-push';

function getProwlpayApiKey() {
  return (process.env.PROWLPAY_API_KEY || '').trim();
}

export function isProwlpayConfigured() {
  return Boolean(getProwlpayApiKey());
}

/**
 * Normalize Kenyan M-PESA phone numbers (+2547..., 2547..., 07..., 01..., 7..., 1...)
 * to 2547XXXXXXXX / 2541XXXXXXXX format.
 */
export function normalizeKenyanPhone(rawPhone = '') {
  const cleaned = String(rawPhone).replace(/[\s\-()]/g, '');
  if (/^\+254(7|1)\d{8}$/.test(cleaned)) return cleaned.slice(1);
  if (/^254(7|1)\d{8}$/.test(cleaned)) return cleaned;
  if (/^0(7|1)\d{8}$/.test(cleaned)) return `254${cleaned.slice(1)}`;
  if (/^(7|1)\d{8}$/.test(cleaned)) return `254${cleaned}`;
  return null;
}

/**
 * Transparent customer service fee tiers (KES) for Room Wallet events
 * so B2C withdrawal fees are self-funded.
 */
export function calculateServiceFee(ticketAmount) {
  const amt = Math.round(Number(ticketAmount) || 0);
  if (amt <= 0) return 0;
  if (amt <= 100) return 5;
  if (amt <= 500) return 10;
  if (amt <= 1000) return 15;
  if (amt <= 5000) return 20;
  return 35;
}

/**
 * Trigger a ProwlPay B2C Wallet Top-Up STK Push so guest funds (or host KES 40 unlock fee)
 * land directly inside the ProwlPay B2C Wallet.
 */
export async function initiateProwlpayB2cTopup({ phone, amount }) {
  const apiKey = getProwlpayApiKey();
  if (!apiKey) {
    const err = new Error(
      'ProwlPay is not configured on the server yet (missing PROWLPAY_API_KEY).'
    );
    err.statusCode = 503;
    throw err;
  }

  const roundedAmount = Math.round(Number(amount));
  if (!Number.isFinite(roundedAmount) || roundedAmount < 1) {
    const err = new Error('Payment amount must be at least KES 1.');
    err.statusCode = 400;
    throw err;
  }

  const res = await fetch(PROWLPAY_B2C_TOPUP_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      phone: String(phone),
      amount: roundedAmount,
    }),
  });

  const rawText = await res.text().catch(() => '');
  let json = {};
  try {
    json = rawText ? JSON.parse(rawText) : {};
  } catch {
    json = {};
  }

  const data = json.data || json;
  const providerReference = String(
    data?.provider_reference ||
      json.provider_reference ||
      data?.reference ||
      data?.id ||
      json.id ||
      ''
  ).trim();

  if (!res.ok || json.success === false || !providerReference) {
    const errMsg =
      json.message ||
      json.error ||
      json.error_message ||
      data?.message ||
      data?.error ||
      (rawText ? rawText.slice(0, 220) : '') ||
      `ProwlPay STK Push failed (HTTP ${res.status})`;
    const err = new Error(String(errMsg));
    err.statusCode = res.status >= 400 ? res.status : 502;
    throw err;
  }

  return {
    providerReference,
    raw: json,
  };
}

/**
 * Poll ProwlPay B2C Wallet Top-Up STK Push status by provider_reference
 */
export async function getProwlpayB2cTopupStatus(providerReference) {
  const apiKey = getProwlpayApiKey();
  if (!apiKey) {
    const err = new Error('PROWLPAY_API_KEY is not configured on the server.');
    err.statusCode = 503;
    throw err;
  }

  const res = await fetch(
    `${PROWLPAY_B2C_TOPUP_URL}/status/${encodeURIComponent(String(providerReference))}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
    }
  );

  const rawText = await res.text().catch(() => '');
  let json = {};
  try {
    json = rawText ? JSON.parse(rawText) : {};
  } catch {
    json = {};
  }

  if (!res.ok) {
    const errMsg =
      json.message ||
      json.error ||
      (rawText ? rawText.slice(0, 200) : '') ||
      `ProwlPay status check failed (HTTP ${res.status})`;
    const err = new Error(String(errMsg));
    err.statusCode = res.status >= 400 ? res.status : 502;
    throw err;
  }

  const data = json.data || json;
  const resultCode = data?.result_code ?? data?.ResultCode ?? json.result_code;
  const resultDesc = String(
    data?.result_desc || data?.ResultDesc || data?.reason || data?.error_message || ''
  ).trim();
  let rawStatus = String(
    data?.status || json.status || data?.payment_status || 'PENDING'
  )
    .trim()
    .toUpperCase();
  if (
    rawStatus === 'PENDING' &&
    resultCode !== undefined &&
    resultCode !== null &&
    String(resultCode) !== '0' &&
    String(resultCode) !== ''
  ) {
    rawStatus = String(resultCode) === '1032' ? 'CANCELLED' : 'FAILED';
  }
  const mpesaReceipt = String(
    data?.mpesa_receipt ||
      data?.mpesa_receipt_number ||
      data?.receipt_number ||
      data?.MpesaReceiptNumber ||
      json.mpesa_receipt ||
      ''
  ).trim();

  return {
    status: rawStatus,
    mpesaReceipt: mpesaReceipt || null,
    reason: resultDesc || null,
    raw: json,
  };
}

/**
 * Register a Direct Host Payment Channel (TILL, PAYBILL, or BANK) on ProwlPay.
 * POST https://api.prowlpay.co.ke/v1/payment-channels
 */
export async function createProwlpayPaymentChannel({
  label,
  method,
  account,
  reference,
}) {
  const apiKey = getProwlpayApiKey();
  if (!apiKey) {
    const err = new Error('PROWLPAY_API_KEY is not configured on the server.');
    err.statusCode = 503;
    throw err;
  }

  const normalizedMethod = String(method || '').trim().toUpperCase();
  if (!['TILL', 'PAYBILL', 'BANK'].includes(normalizedMethod)) {
    const err = new Error('Channel method must be TILL, PAYBILL, or BANK.');
    err.statusCode = 400;
    throw err;
  }

  const payload = {
    label: String(label || 'Monte Host Channel').trim().slice(0, 80),
    method: normalizedMethod,
    account: String(account || '').trim(),
  };
  if (normalizedMethod === 'PAYBILL' && reference && String(reference).trim()) {
    payload.reference = String(reference).trim();
  }

  const res = await fetch(PROWLPAY_CHANNELS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const rawText = await res.text().catch(() => '');
  let json = {};
  try {
    json = rawText ? JSON.parse(rawText) : {};
  } catch {
    json = {};
  }

  const data = json.data || json;
  const channelId = String(
    data?.id || data?.channel_id || json.id || json.channel_id || ''
  ).trim();

  if (!res.ok || json.success === false || !channelId) {
    const errMsg =
      json.message ||
      json.error ||
      json.error_message ||
      data?.message ||
      data?.error ||
      (rawText ? rawText.slice(0, 220) : '') ||
      `ProwlPay payment channel registration failed (HTTP ${res.status})`;
    const err = new Error(String(errMsg));
    err.statusCode = res.status >= 400 ? res.status : 502;
    throw err;
  }

  return {
    id: channelId,
    raw: json,
  };
}

/**
 * Trigger a Direct Host M-PESA STK Push to a registered ProwlPay payment channel
 * (Till, Paybill, or Bank).
 * POST https://api.prowlpay.co.ke/v1/stk-push
 */
export async function initiateProwlpayDirectStk({
  phone,
  amount,
  reference,
  description,
  paymentChannelId,
}) {
  const apiKey = getProwlpayApiKey();
  if (!apiKey) {
    const err = new Error('PROWLPAY_API_KEY is not configured on the server.');
    err.statusCode = 503;
    throw err;
  }

  const roundedAmount = Math.round(Number(amount));
  if (!Number.isFinite(roundedAmount) || roundedAmount < 1) {
    const err = new Error('Payment amount must be at least KES 1.');
    err.statusCode = 400;
    throw err;
  }

  const res = await fetch(PROWLPAY_STK_PUSH_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      phone: String(phone),
      amount: roundedAmount,
      reference: String(reference || 'MONTE').replace(/[^a-zA-Z0-9]/g, '').slice(0, 12),
      description: String(description || 'Monte Event').trim().slice(0, 30),
      paymentChannelId: String(paymentChannelId),
    }),
  });

  const rawText = await res.text().catch(() => '');
  let json = {};
  try {
    json = rawText ? JSON.parse(rawText) : {};
  } catch {
    json = {};
  }

  const data = json.data || json;
  const stkId = String(
    data?.id ||
      data?.provider_reference ||
      data?.checkout_request_id ||
      json.id ||
      json.provider_reference ||
      ''
  ).trim();

  if (!res.ok || json.success === false || !stkId) {
    const rawErr = String(
      json.message ||
        json.error ||
        json.error_message ||
        data?.message ||
        data?.error ||
        (rawText ? rawText.slice(0, 220) : '') ||
        `ProwlPay Direct STK Push failed (HTTP ${res.status})`
    );
    const err = new Error(rawErr);
    err.statusCode = res.status >= 400 ? res.status : 502;
    err.httpStatus = res.status;
    throw err;
  }

  return {
    id: stkId,
    raw: json,
  };
}

/**
 * Poll Direct Host STK Push status by STK push ID.
 * GET https://api.prowlpay.co.ke/v1/stk-push/:id/status
 */
export async function getProwlpayDirectStkStatus(stkId) {
  const apiKey = getProwlpayApiKey();
  if (!apiKey) {
    const err = new Error('PROWLPAY_API_KEY is not configured on the server.');
    err.statusCode = 503;
    throw err;
  }

  const res = await fetch(
    `${PROWLPAY_STK_PUSH_URL}/${encodeURIComponent(String(stkId))}/status`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
    }
  );

  const rawText = await res.text().catch(() => '');
  let json = {};
  try {
    json = rawText ? JSON.parse(rawText) : {};
  } catch {
    json = {};
  }

  if (!res.ok) {
    const errMsg =
      json.message ||
      json.error ||
      (rawText ? rawText.slice(0, 200) : '') ||
      `ProwlPay Direct STK status check failed (HTTP ${res.status})`;
    const err = new Error(String(errMsg));
    err.statusCode = res.status >= 400 ? res.status : 502;
    throw err;
  }

  const data = json.data || json;
  const resultCode = data?.result_code ?? data?.ResultCode ?? json.result_code;
  const resultDesc = String(
    data?.result_desc || data?.ResultDesc || data?.reason || data?.error_message || ''
  ).trim();
  let rawStatus = String(
    data?.status || json.status || data?.payment_status || 'PENDING'
  )
    .trim()
    .toUpperCase();
  if (
    rawStatus === 'PENDING' &&
    resultCode !== undefined &&
    resultCode !== null &&
    String(resultCode) !== '0' &&
    String(resultCode) !== ''
  ) {
    rawStatus = String(resultCode) === '1032' ? 'CANCELLED' : 'FAILED';
  }
  const mpesaReceipt = String(
    data?.mpesa_receipt ||
      data?.mpesa_receipt_number ||
      data?.receipt_number ||
      data?.MpesaReceiptNumber ||
      json.mpesa_receipt ||
      ''
  ).trim();

  return {
    status: rawStatus,
    mpesaReceipt: mpesaReceipt || null,
    reason: resultDesc || null,
    raw: json,
  };
}

/**
 * Trigger a ProwlPay B2C M-PESA transfer straight to a host's M-PESA phone number.
 */
export async function initiateProwlpayTransfer({
  phone,
  amount,
  remarks,
  idempotencyKey,
}) {
  const apiKey = getProwlpayApiKey();
  if (!apiKey) {
    const err = new Error(
      'ProwlPay B2C payouts are not configured on the server yet (missing PROWLPAY_API_KEY).'
    );
    err.statusCode = 503;
    throw err;
  }

  const roundedAmount = Math.round(Number(amount));
  if (!Number.isFinite(roundedAmount) || roundedAmount < 1) {
    const err = new Error('Withdrawal amount must be at least KES 1.');
    err.statusCode = 400;
    throw err;
  }

  const res = await fetch(PROWLPAY_TRANSFERS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': String(idempotencyKey),
    },
    body: JSON.stringify({
      phone: String(phone),
      amount: roundedAmount,
      remarks: String(remarks || 'Monte Events payout').trim().slice(0, 100),
    }),
  });

  const rawText = await res.text().catch(() => '');
  let json = {};
  try {
    json = rawText ? JSON.parse(rawText) : {};
  } catch {
    json = {};
  }

  const data = json.data || json;
  if (!res.ok || json.success === false || !data?.id) {
    const errMsg =
      json.message ||
      json.error ||
      json.error_message ||
      data?.message ||
      data?.error ||
      (rawText ? rawText.slice(0, 220) : '') ||
      `ProwlPay transfer failed (HTTP ${res.status})`;
    const err = new Error(String(errMsg));
    err.statusCode = res.status >= 400 ? res.status : 502;
    throw err;
  }

  return {
    id: String(data.id),
    providerReference: data.provider_reference
      ? String(data.provider_reference)
      : null,
    fee: Number.isFinite(Number(data.fee)) ? Math.round(Number(data.fee)) : 0,
    status: String(data.status || 'PROCESSING').toUpperCase(),
    raw: json,
  };
}

/**
 * Poll ProwlPay B2C transfer status
 */
export async function getProwlpayTransferStatus(transferId) {
  const apiKey = getProwlpayApiKey();
  if (!apiKey) {
    const err = new Error('PROWLPAY_API_KEY is not configured on the server.');
    err.statusCode = 503;
    throw err;
  }

  const res = await fetch(
    `${PROWLPAY_TRANSFERS_URL}/${encodeURIComponent(String(transferId))}/status`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
    }
  );

  const rawText = await res.text().catch(() => '');
  let json = {};
  try {
    json = rawText ? JSON.parse(rawText) : {};
  } catch {
    json = {};
  }

  if (!res.ok) {
    const errMsg =
      json.message ||
      json.error ||
      (rawText ? rawText.slice(0, 200) : '') ||
      `ProwlPay status check failed (HTTP ${res.status})`;
    const err = new Error(String(errMsg));
    err.statusCode = res.status >= 400 ? res.status : 502;
    throw err;
  }

  const data = json.data || json;
  return {
    status: String(data.status || 'PROCESSING').toUpperCase(),
    providerReference: data.provider_reference
      ? String(data.provider_reference)
      : null,
    fee: Number.isFinite(Number(data.fee)) ? Math.round(Number(data.fee)) : undefined,
    notes: data.notes || data.error_message || data.reason || null,
    raw: json,
  };
}
