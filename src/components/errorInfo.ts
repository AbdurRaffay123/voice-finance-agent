export interface ErrorInfo { code: string; message: string; hint: string }
/** Most specific first. What the user can do next, in plain words. */
const HINTS: readonly (readonly [RegExp, string])[] = [
  [/^DB_KEY_(MISSING|BAD|WRONG)/, 'Your data cannot be opened with the key on this phone. Restore your latest backup.'],
  [/^DB_NEWER/, 'Install the newest version of the app, then open it again.'],
  [/^DB_NOT_ENCRYPTED/, 'This copy of the app is not complete. Install it again.'],
  [/^(MIGRATION_|DB_WAL|DB_FK_OFF)/, 'Close the app fully and open it again. If it happens again, restore your latest backup.'],
  [/^(DB_INVALID|DB_CHECK|DB_NOT_NULL|AMOUNT_)/, 'Check the highlighted fields and save again. Nothing was saved.'],
  [/^DB_UNIQUE/, 'Something with this name or date already exists. Change it and save again.'],
  [/^(TX_ID_CONFLICT|.*_NOT_FOUND|.*_IN_USE)/, 'It was changed or used somewhere else. Go back, open it again and check.'],
  [/^DB_FOREIGN_KEY/, 'It is linked to something that was removed. Go back, open it again and check.'],
  [/^(RATE_|.*_RATE_)/, 'Open Settings, Exchange rates, and add the missing rate.'],
  [/^MIC_START/, 'Close other apps that may use the microphone, or end the call, then try again.'],
  [/^(AUDIO_(WRITE|KEY_STORE)|NO_SPACE|PHOTO_EMPTY)/, 'Free some space on this phone, then try again.'],
  [/^AUDIO_(KEY|DAMAGED|FORMAT|GONE)/, 'The sound cannot be brought back. Type the entries instead, or record again.'],
  [/^(WHISPER_LOAD|TRANSCRIBE_)/, 'Your recording is safe. Close other apps and try again, or type the entries instead.'],
  [/^REC_EMPTY/, 'Speak, then tap Done.'],
  [/^REC_/, 'Go back to Home and start a new recording. An unsaved one is listed there.'],
  [/^(REVIEW_|BATCH_)/, 'Go back to Home. If the recording is still unsaved, it is listed there.'],
  [/^BACKUP_PASSWORD_WRONG/, 'Type the password you chose when you made this backup. Capital letters count.'],
  [/^BACKUP_(KDF|TAG|VERIFY|PHOTO_CHANGED|ENDED|TOO_MANY)/, 'Nothing on this phone was changed. Try again.'],
  [/^BACKUP_/, 'Copy the file again from where you saved it, or use another backup. Nothing on this phone was changed.'],
  [/^SHARE_/, 'Create the file again, then choose where to save it.'],
  [/^LOCK_/, 'Check the screen lock in the phone settings, then try again.'],
  [/^MODEL_/, 'Choose another file, or keep using the built-in model.'],
  [/^(CAMERA_DENIED|REMINDER_DENIED)/, 'Allow it in the phone settings for VoiceLedger, then try again.'],
  [/^REMINDER_/, 'Nothing else was changed. Only the reminder could not be set. Try again from the loan.'],
  [/^(PHOTO_|RECEIPT_)/, 'Try again, or choose another photo.'],
  [/^ATTACH_/, 'Go back, open it again and check its photos.'],
  [/^ALLOC_/, 'Check the amount and the chosen loan. Nothing was saved.'],
  [/^(CATEGORY_|BUDGET_|PERSON_NAME_TAKEN|LEARNED_)/, 'Change what you entered and save again. Nothing was saved.'],
  [/^TX_(HAS_LINKS|BELOW_LINKED)/, 'Open the loan and remove the linked repayment first.'],
  [/^TX_IN_TRASH/, 'Restore it from Trash first.'],
  [/^ENTRY_/, 'Check the entry and save again. Nothing was saved.'],
  [/^SEARCH_/, 'Choose the filters again.'],
  [/^BASE_CURRENCY_MISSING/, 'Choose your main currency in Settings.'],
];
const DEFAULT_HINT = 'Try again. If it keeps happening, close the app, open it again, and note the code above.';

/** `[CODE] text` becomes its parts; any other error keeps its real message under UNEXPECTED. */
export function describeError(error: unknown): ErrorInfo {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unknown problem.';
  const m = /^\[([A-Z0-9_]+)\]\s*([\s\S]*)$/.exec(raw);
  const code = m?.[1] ?? 'UNEXPECTED', message = (m ? m[2]! : raw).trim() || 'No details were given.';
  return { code, message, hint: HINTS.find(([re]) => re.test(code))?.[1] ?? DEFAULT_HINT };
}
export const errorLine = (error: unknown): string => { const e = describeError(error); return `[${e.code}] ${e.message}`; };
