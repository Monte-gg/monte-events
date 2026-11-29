import React from 'react';
import { CheckCircle2, Circle, ShieldAlert } from 'lucide-react';
import { validateStrongPassword } from '../lib/validation';

interface PasswordStrengthChecklistProps {
  password: string;
  confirmPassword?: string;
  showConfirmCheck?: boolean;
}

export const PasswordStrengthChecklist: React.FC<PasswordStrengthChecklistProps> = ({
  password,
  confirmPassword,
  showConfirmCheck = false,
}) => {
  const result = validateStrongPassword(password);
  const confirmMatches =
    showConfirmCheck && Boolean(confirmPassword) && password === confirmPassword;

  const strengthLabel =
    result.strength === 'strong'
      ? 'Strong'
      : result.strength === 'fair'
      ? 'Fair'
      : 'Weak';

  const strengthTextColor =
    result.strength === 'strong'
      ? 'text-emerald-600 dark:text-emerald-400'
      : result.strength === 'fair'
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-red-500 dark:text-red-400';

  const activeBars =
    !password
      ? 0
      : result.strength === 'strong'
      ? 3
      : result.strength === 'fair'
      ? 2
      : 1;

  const barColor =
    result.strength === 'strong'
      ? 'bg-emerald-500'
      : result.strength === 'fair'
      ? 'bg-amber-500'
      : 'bg-red-500';

  const items = [
    { key: 'minLength', label: 'At least 8 characters', ok: result.rules.minLength },
    { key: 'hasUpper', label: '1 uppercase letter (A–Z)', ok: result.rules.hasUpper },
    { key: 'hasLower', label: '1 lowercase letter (a–z)', ok: result.rules.hasLower },
    { key: 'hasNumber', label: '1 number (0–9)', ok: result.rules.hasNumber },
    { key: 'hasSpecial', label: '1 special character (!@#$…)', ok: result.rules.hasSpecial },
  ];

  return (
    <div className="rounded-2xl border border-[#D6E6FF] dark:border-[#2B7FFF]/25 bg-[#F0F6FF]/70 dark:bg-[#0B1A3A]/70 p-3 space-y-2.5">
      {/* Strength Meter */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] font-bold">
          <span className="text-[#0A1E5C]/70 dark:text-white/70">Password Strength</span>
          {password && (
            <span className={`font-extrabold ${strengthTextColor}`}>{strengthLabel}</span>
          )}
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {[1, 2, 3].map((step) => (
            <div
              key={step}
              className={`h-1.5 rounded-full transition-colors ${
                step <= activeBars
                  ? barColor
                  : 'bg-[#D6E6FF] dark:bg-white/10'
              }`}
            />
          ))}
        </div>
      </div>

      {result.isCommonWeak && (
        <p className="flex items-center gap-1.5 text-[11px] font-bold text-red-600 dark:text-red-400">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          Common weak password blocked — choose a more unique password.
        </p>
      )}

      {/* 5-Rule Live Checklist */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
        {items.map((item) => (
          <div
            key={item.key}
            className={`flex items-center gap-1.5 text-[11px] font-semibold transition-colors ${
              item.ok
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-[#0A1E5C]/60 dark:text-white/55'
            }`}
          >
            {item.ok ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
            ) : (
              <Circle className="h-3.5 w-3.5 shrink-0 opacity-50" />
            )}
            <span>{item.label}</span>
          </div>
        ))}
        {showConfirmCheck && (
          <div
            className={`flex items-center gap-1.5 text-[11px] font-semibold transition-colors ${
              confirmMatches
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-[#0A1E5C]/60 dark:text-white/55'
            }`}
          >
            {confirmMatches ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
            ) : (
              <Circle className="h-3.5 w-3.5 shrink-0 opacity-50" />
            )}
            <span>Passwords match</span>
          </div>
        )}
      </div>
    </div>
  );
};
