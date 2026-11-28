const PROWLPAY_TRANSFERS_URL = 'https://api.prowlpay.co.ke/v1/transfers';

function getProwlpayApiKey() {
  return (process.env.PROWLPAY_API_KEY || '').trim();
}

export function isProwlpayConfigured() {
  return Boolean(getProwlpayApiKey());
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
